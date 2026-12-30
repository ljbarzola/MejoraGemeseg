import { RegistroFechasContext, useFechasInvalidas } from '../../../components/common/fechasInvalidas';
import { useEffect, useState } from 'react';
import {
  getSupplierAdvances, createSupplierAdvance, voidSupplierAdvance, type SupplierAdvances, type SupplierAdvance,
} from '../../../services/cacao.service';
import DateInput from '../../../components/common/DateInput';
import ErrorBanner from '../../../components/common/ErrorBanner';
import MotivoDialog from '../MotivoDialog';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import SoloAdminDialog from '../../../components/common/SoloAdminDialog';
import { apiErrorMessage, formatDateEc, formatMoney, PAYMENT_METHOD_LABEL } from '../utils';
import { Seccion, Rejilla, Campo, Estado, useAvisoExito } from '../ui';
import SelectorCacao from '../SelectorCacao';
import { useTablaCacao } from '../useTablaCacao';
// Métodos de pago que se pueden elegir al registrar un pago o cobro.
const METODOS_PAGO = [{ value: 'TRANSFER', label: 'Transferencia' }, { value: 'CASH', label: 'Efectivo' }, { value: 'CHECK', label: 'Cheque' }];

import '../../../components/common/select-flecha.css';
import '../cacao-pagos.css';

const codigoLiq = (id: number) => `LIQ-${String(id).padStart(4, '0')}`;

/** Estado de un anticipo vigente: «Descontado en LIQ-…» si ya se descontó entero; «Vigente» con lo descontado debajo si solo en parte. */
function estadoAnticipo(a: SupplierAdvance) {
  const en = a.descontadoEn ?? [];
  const codigos = en.map((x) => codigoLiq(x.id)).join(', ');
  if (en.length > 0 && (a.descontado ?? 0) >= a.amount - 0.004) {
    return <Estado tono="info">Descontado en {codigos}</Estado>;
  }
  if (en.length > 0) {
    return (
      <>
        <Estado tono="ok">Vigente</Estado>
        <span className="cp-celda-pie" style={{ textAlign: 'left', whiteSpace: 'normal' }}>{formatMoney(a.descontado ?? 0)} descontados en {codigos}</span>
      </>
    );
  }
  return <Estado tono="ok">Vigente</Estado>;
}

function hoy() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const FORM_VACIO = () => ({ date: hoy(), amount: '', method: 'TRANSFER', reference: '', note: '' });

/**
 * Anticipos de un proveedor: dinero que se le adelantó y se le descuenta cuando se le liquida. Aquí se
 * registra el adelanto y se ve su saldo (lo anticipado menos lo ya descontado en liquidaciones).
 * Registrar y anular es del administrador.
 */
export default function SupplierAdvancesModal({
  supplierId, supplierName, puedeEditar, onClose, onChange,
}: {
  supplierId: number;
  supplierName: string;
  puedeEditar: boolean;
  onClose: () => void;
  /** Avisa a la lista que cambió el saldo. */
  onChange: () => void;
}) {
  const fechasMalas = useFechasInvalidas();
  const exito = useAvisoExito();
  const [data, setData] = useState<SupplierAdvances | null>(null);
  const [form, setForm] = useState(FORM_VACIO);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [anulando, setAnulando] = useState<SupplierAdvance | null>(null);
  const [soloAdmin, setSoloAdmin] = useState<string | null>(null);
  const [confirmarSalir, setConfirmarSalir] = useState(false);
  // Hay algo escrito en «Registrar un anticipo» que todavía no se guardó.
  const sucio = form.amount.trim() !== '' || form.reference.trim() !== '' || form.note.trim() !== '';
  const cerrar = () => { if (sucio) setConfirmarSalir(true); else onClose(); };

  useEffect(() => {
    getSupplierAdvances(supplierId)
      .then(setData)
      .catch((err) => setError(apiErrorMessage(err, 'No se pudieron cargar los anticipos.')));
  }, [supplierId]);

  async function registrar() {
    if (!puedeEditar) { setSoloAdmin('registre anticipos'); return; }
    const monto = Number(form.amount);
    if (!form.amount.trim() || !Number.isFinite(monto) || monto <= 0) { setError('El monto debe ser mayor a cero'); return; }
    if (Math.round(monto * 100) !== monto * 100) { setError('El monto admite como máximo 2 decimales'); return; }
    if (!form.date) { setError('Indica la fecha en que se entregó el anticipo'); return; }
    setSaving(true);
    setError('');
    try {
      await createSupplierAdvance({
        supplierId, date: form.date, amount: monto, method: form.method,
        reference: form.reference.trim() || undefined, note: form.note.trim() || undefined,
      });
      setForm(FORM_VACIO());
      setData(await getSupplierAdvances(supplierId));
      exito.mostrar(`Anticipo de ${formatMoney(monto)} registrado`);
      onChange();
    } catch (err: any) {
      console.error(err);
      setError(apiErrorMessage(err, 'No se pudo registrar el anticipo. Revisa los datos e inténtalo de nuevo.'));
    } finally { setSaving(false); }
  }

  // Movimientos con el botón «Columnas»: cada persona elige qué ve, en qué orden y de qué ancho.
  const anticipos = data?.anticipos ?? [];
  const t = useTablaCacao<SupplierAdvance>({
    recordar: false, // ventana: cada vez puede ser de otra cosa
    clave: 'proveedor-anticipos',
    filas: anticipos,
    idFila: (a) => a.id,
    anchoAcciones: 100,
    estiloFila: (a) => (a.voidedAt ? { color: '#a0aec0' } : undefined),
    principal: { key: 'fecha', ancho: 100, anchoExacto: true, label: 'Fecha', filtro: { tipo: 'fecha', soloDia: true, getValue: (a) => a.date?.slice(0, 10) }, orden: (a) => a.date, excel: { tipo: 'fecha' }, celda: (a) => formatDateEc(a.date) },
    columnas: [
      { key: 'monto', ancho: 110, anchoExacto: true, derecha: true, label: 'Monto', filtro: { tipo: 'numero', getValue: (a) => a.amount, formato: (n: number) => formatMoney(n) }, orden: (a) => a.amount, excel: { tipo: 'moneda', titulo: 'Monto ($)' }, celda: (a) => (a.voidedAt ? <s>{formatMoney(a.amount)}</s> : <strong>{formatMoney(a.amount)}</strong>) },
      { key: 'como', ancho: 120, anchoExacto: true, label: 'Cómo', filtro: { tipo: 'valores', getValues: (a) => PAYMENT_METHOD_LABEL[a.method] || a.method }, orden: (a) => PAYMENT_METHOD_LABEL[a.method] || a.method, celda: (a) => PAYMENT_METHOD_LABEL[a.method] || a.method },
      { key: 'referencia', ancho: 150, anchoExacto: true, label: 'Referencia', filtro: { tipo: 'texto', getValue: (a) => a.reference || a.note }, orden: (a) => a.reference || a.note, excel: { valor: (a) => a.reference || a.note || '' }, celda: (a) => <span className="truncate" title={a.note || undefined}>{a.reference || a.note || '—'}</span> },
      {
        key: 'estado', ancho: 200, anchoExacto: true, label: 'Estado',
        filtro: { tipo: 'valores', getValues: (a) => (a.voidedAt ? 'Anulado' : (a.descontado ?? 0) >= a.amount - 0.004 && (a.descontadoEn?.length ?? 0) > 0 ? 'Descontado' : 'Vigente') },
        orden: (a) => (a.voidedAt ? 'Anulado' : 'Vigente'),
        excel: { valor: (a) => (a.voidedAt ? `Anulado${a.voidReason ? `: ${a.voidReason}` : ''}` : (a.descontadoEn ?? []).length > 0 ? `Descontado en ${(a.descontadoEn ?? []).map((x) => codigoLiq(x.id)).join(', ')}` : 'Vigente') },
        celda: (a) => (a.voidedAt ? (
          <>
            <Estado tono="neutro">Anulado</Estado>
            <span className="cp-celda-pie" style={{ textAlign: 'left', whiteSpace: 'normal' }}>{a.voidReason ? `Motivo: ${a.voidReason}` : 'Sin motivo registrado'}</span>
          </>
        ) : estadoAnticipo(a)),
      },
    ],
    acciones: (a) => (
      !a.voidedAt && !((a.descontado ?? 0) >= a.amount - 0.004 && (a.descontadoEn?.length ?? 0) > 0) ? (
        <button type="button" className="btn-sm-edit btn-sm-edit--texto cp-anular"
          onClick={() => (puedeEditar ? setAnulando(a) : setSoloAdmin('anule anticipos'))} title="Anular este anticipo (solo si todavía no se descontó en una liquidación)">Anular</button>
      ) : null
    ),
  });

  async function anular(motivo: string) {
    const a = anulando;
    setAnulando(null);
    if (!a) return;
    setError('');
    try {
      setData(await voidSupplierAdvance(a.id, motivo));
      exito.mostrar('Anticipo anulado');
      onChange();
    } catch (err: any) {
      setError(apiErrorMessage(err, 'No se pudo anular el anticipo.'));
    }
  }

  return (
    <RegistroFechasContext.Provider value={fechasMalas.registrar}>
    <div className="modal-overlay" onClick={cerrar}>
      <div className="modal modal-ventas-lg cc-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Anticipos de {supplierName}</h3>
          <button type="button" className="modal-close" onClick={cerrar} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">
          <p className="cc-ayuda" style={{ fontSize: '0.82rem' }}>
            Dinero que le adelantaste. Al crear una liquidación de este proveedor se propone descontarlo de lo que se le debe pagar.
          </p>
          <ErrorBanner mensaje={error} />
          {exito.aviso}

          <div className="cp-saldo">
            <span>Saldo disponible</span>
            <strong>{data ? formatMoney(data.saldo) : '…'}</strong>
          </div>

          <Seccion titulo="Registrar un anticipo">
            <Rejilla>
              <Campo etiqueta="Fecha" obligatorio ancho={4}>
                <DateInput value={form.date} onChange={(v) => setForm({ ...form, date: v })} />
              </Campo>
              <Campo etiqueta="Monto ($)" htmlFor="ant-monto" obligatorio ancho={4}>
                <input id="ant-monto" type="number" inputMode="decimal" step="0.01" min="0" placeholder="Ej.: 500.00" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
              </Campo>
              <Campo etiqueta="Cómo se entregó" htmlFor="ant-metodo" ancho={4}>
                <SelectorCacao id="ant-metodo" value={form.method} options={METODOS_PAGO} onChange={(v) => setForm({ ...form, method: String(v) || 'TRANSFER' })} />
              </Campo>
              <Campo etiqueta="Referencia" htmlFor="ant-ref" ancho={6}>
                <input id="ant-ref" type="text" maxLength={120} autoComplete="off" placeholder="N.º de transferencia o cheque" value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} />
              </Campo>
              <Campo etiqueta="Nota" htmlFor="ant-nota" ancho={6}>
                <input id="ant-nota" type="text" maxLength={300} autoComplete="off" placeholder="Para qué fue el adelanto" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
              </Campo>
            </Rejilla>
            <div style={{ marginTop: 12 }}>
              <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined} type="button" className="auth-btn" onClick={registrar} disabled={fechasMalas.hay || saving}>{saving ? 'Guardando…' : 'Registrar anticipo'}</button>
            </div>
          </Seccion>

          <Seccion titulo="Movimientos">
          {!data ? (
            <div className="loading-state">Cargando anticipos...</div>
          ) : data.anticipos.length === 0 ? (
            <div className="empty-state">Este proveedor todavía no tiene anticipos.</div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>{t.selectorColumnas}</div>
              {t.tabla}
            </>
          )}
          </Seccion>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={cerrar}>Cerrar</button>
        </div>
      </div>

      {anulando && (
        <MotivoDialog
          tipo="PAGO"
          title="Anular anticipo"
          ejemplo="el monto se digitó mal"
          message={`Indica por qué se anula el anticipo de ${formatMoney(anulando.amount)}. Solo se puede si todavía no se descontó en una liquidación.`}
          confirmLabel="Anular anticipo"
          onCancel={() => setAnulando(null)}
          onConfirm={anular}
        />
      )}
      {confirmarSalir && (
        <ConfirmDialog
          title="¿Descartar cambios?"
          message="Escribiste un anticipo que todavía no se registró. Si cierras la ventana se pierde."
          confirmLabel="Descartar"
          cancelLabel="Seguir editando"
          danger
          onConfirm={() => { setConfirmarSalir(false); onClose(); }}
          onCancel={() => setConfirmarSalir(false)}
        />
      )}
      {soloAdmin && <SoloAdminDialog accion={soloAdmin} onClose={() => setSoloAdmin(null)} />}
    </div>
    </RegistroFechasContext.Provider>
  );
}
