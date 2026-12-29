import { useState, useEffect } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { useIrAlPrimerError } from '../irAlPrimerError';
import { ListChecks, Wallet } from 'lucide-react';
import PageHeader from '../../../components/common/PageHeader';
import PageTabs, { type PageTab } from '../../../components/common/PageTabs';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import { getPayables, payPayable, voidPayment, getCacaoConfig, createPaymentRequest } from '../../../services/cacao.service';
import { getUser } from '../../../services/auth.service';
import { formatDateEc, formatMoney, estadoCuenta, apiErrorMessage, hoyLocal } from '../utils';
import FormModal from '../../../components/common/FormModal';
import DateInput from '../../../components/common/DateInput';
import PaymentsHistoryModal from '../PaymentsHistoryModal';
import PaymentRequestsPanel from './PaymentRequestsPanel';
import { fechaMinimaPago, textoFechaMinima } from './fechaMinimaPago';
import SoloAdminDialog from '../../../components/common/SoloAdminDialog';
import { useTablaCacao } from '../useTablaCacao';
import { Estado, Codigo, Rejilla, Campo, useAvisoExito } from '../ui';
import SelectorCacao from '../SelectorCacao';
// Métodos de pago que se pueden elegir al registrar un pago o cobro.
const METODOS_PAGO = [{ value: 'TRANSFER', label: 'Transferencia' }, { value: 'CASH', label: 'Efectivo' }, { value: 'CHECK', label: 'Cheque' }];

import '../../../components/common/select-flecha.css';
import '../cacao-pagos.css';

type Pestana = 'cuentas' | 'solicitudes';

const PESTANAS: PageTab<Pestana>[] = [
  { key: 'cuentas', label: 'Cuentas', icon: Wallet, title: 'Lo que debes a cada proveedor' },
  { key: 'solicitudes', label: 'Solicitudes de pago', icon: ListChecks, title: 'Pagos pedidos, por autorizar y autorizados' },
];

/** La pantalla espera a saber si la empresa exige autorización antes de armar sus columnas. */
export default function PayablesList() {
  const [exige, setExige] = useState<boolean | null>(null);
  useEffect(() => {
    getCacaoConfig().then((c) => setExige(!!c.pagosRequierenAutorizacion)).catch(() => setExige(false));
  }, []);
  if (exige === null) return <div className="page-container"><div className="loading-state">Cargando cuentas por pagar...</div></div>;
  return <PayablesView exigeAutorizacion={exige} />;
}

function PayablesView({ exigeAutorizacion }: { exigeAutorizacion: boolean }) {
  useIrAlPrimerError(); // al intentar guardar con errores, la vista va al primer campo con error
  const exito = useAvisoExito();
  const [payables, setPayables] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [historyId, setHistoryId] = useState<number | null>(null);
  const [payForm, setPayForm] = useState({ amount: '', method: 'TRANSFER', reference: '', date: hoyLocal() });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const rol = getUser()?.role;
  const canVoid = rol === 'ADMIN';
  // Mismas reglas que el servidor: pedir un pago, administrador o gerente; registrarlo directo, solo el administrador.
  const puedeRegistrar = rol === 'ADMIN';
  const puedeSolicitar = rol === 'ADMIN' || rol === 'MANAGER';
  // Si la empresa exige autorización, «Pagar» pasa a ser «Solicitar pago» y aparece la pestaña de solicitudes.
  const [pestana, setPestana] = useEstadoRecordado<Pestana>('pestana', 'cuentas');
  const [versionSolicitudes, setVersionSolicitudes] = useState(0);
  const [soloAdmin, setSoloAdmin] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    return getPayables().then(setPayables).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const editing = payables.find((p) => p.id === editingId);
  // El pago no puede ser anterior a la liquidación de la cuenta.
  const fechaMin = editing ? fechaMinimaPago(editing) : null;
  const fechaAntes = !!fechaMin && !!payForm.date && payForm.date < fechaMin.iso;
  const remainingOf = (p: any) => Math.round((p.totalAmount - p.paidAmount) * 100) / 100;
  // Con autorización, lo ya pedido o autorizado (y aún sin pagar) no se puede volver a pedir.
  const comprometidoDe = (p: any) => Math.round((p.requests || []).reduce((t: number, r: any) => t + r.amount, 0) * 100) / 100;
  const disponibleDe = (p: any) => Math.max(0, Math.round((remainingOf(p) - (exigeAutorizacion ? comprometidoDe(p) : 0)) * 100) / 100);

  function startPay(p: any) {
    // Pedir un pago lo hacen el administrador y el gerente; el resto recibe la explicación.
    if (exigeAutorizacion && rol !== 'ADMIN' && rol !== 'MANAGER') { setSoloAdmin('solicite el pago'); return; }
    // Sin autorización previa, pagar es solo del administrador (a los demás ni se les muestra el botón).
    if (!exigeAutorizacion && rol !== 'ADMIN') { setSoloAdmin('registre el pago'); return; }
    setError('');
    setEditingId(p.id);
    setFechaInvalida(false);
    setPayForm({ amount: disponibleDe(p).toFixed(2), method: 'TRANSFER', reference: '', date: hoyLocal() });
  }

  async function handlePay() {
    if (!editing) return;
    const amount = Number(payForm.amount);
    if (!payForm.amount || !(amount > 0)) { setError('El monto debe ser mayor a cero'); return; }
    if (!exigeAutorizacion) {
      if (fechaInvalida || !payForm.date) { setError('Indica la fecha en que pagaste (día/mes/año).'); return; }
      if (payForm.date > hoyLocal()) { setError('La fecha de pago no puede ser futura.'); return; }
      if (fechaMin && payForm.date < fechaMin.iso) { setError(`La fecha de pago ${textoFechaMinima(fechaMin).replace('No puede', 'no puede')}.`); return; }
    }
    if (amount > disponibleDe(editing) + 0.005) {
      setError(exigeAutorizacion
        ? `El monto no puede superar lo que falta por pagar sin solicitud (${fmt(disponibleDe(editing))})`
        : `El monto no puede superar el saldo pendiente (${fmt(remainingOf(editing))})`);
      return;
    }
    setSaving(true);
    setError('');
    try {
      const datos = { amount, method: payForm.method, reference: payForm.reference.trim() || undefined };
      if (exigeAutorizacion) {
        await createPaymentRequest(editing.id, datos);
        exito.mostrar('Solicitud de pago enviada');
        setVersionSolicitudes((v) => v + 1);
        setPestana('solicitudes');
      } else {
        await payPayable(editing.id, { ...datos, date: payForm.date });
        exito.mostrar('Pago registrado');
      }
      setEditingId(null);
      load();
    } catch (err: any) {
      setError(apiErrorMessage(err, exigeAutorizacion
        ? 'No se pudo solicitar el pago. Revisa los datos e inténtalo de nuevo.'
        : 'No se pudo registrar el pago. Revisa los datos e inténtalo de nuevo.'));
    } finally { setSaving(false); }
  }

  const fmt = formatMoney;
  const history = payables.find((p) => p.id === historyId);

  const { tabla, selectorColumnas, buscador, botonExportar, limpiarBusqueda, hayBusqueda } = useTablaCacao<any>({
    clave: 'cuentas-por-pagar',
    filas: payables,
    idFila: (p) => p.id,
    ordenInicial: 'vence',
    principal: { key: 'proveedor', filtro: { tipo: 'valores', vacio: 'Sin proveedor', getValues: (p) => (p.supplier?.name ? { valor: String(p.supplier.id ?? p.supplier.name), etiqueta: p.supplier.name } : null) }, ancho: 200, label: 'Proveedor', orden: (p) => p.supplier?.name, celda: (p) => p.supplier?.name || '—' },
    columnas: [
      {
        key: 'liquidacion', filtro: { tipo: 'texto', getValue: (p) => (p.settlement?.id ? `LIQ-${String(p.settlement.id).padStart(4, '0')}` : '') }, excel: { valor: (p) => (p.settlement?.id ? `LIQ-${String(p.settlement.id).padStart(4, '0')}` : '') }, ancho: 120,
        label: 'Liquidación',
        orden: (p) => p.settlement?.id,
        celda: (p) => (p.settlement?.id ? <Codigo>{`LIQ-${String(p.settlement.id).padStart(4, '0')}`}</Codigo> : '—'),
      },
      { key: 'cuenta', ocultaPorDefecto: true, filtro: { tipo: 'texto', getValue: (p) => `#${p.id}` }, excel: { valor: (p) => `#${p.id}` }, ancho: 130, label: 'N.º de pago', orden: (p) => p.id, celda: (p) => <Codigo>{`#${p.id}`}</Codigo> },
      { key: 'total', filtro: { tipo: 'numero', formato: (n) => fmt(n), getValue: (p) => p.totalAmount }, excel: { tipo: 'moneda', titulo: 'A pagar, descontado el anticipo ($)' }, derecha: true, ancho: 120, label: 'A pagar', orden: (p) => p.totalAmount, celda: (p) => <span title="Valor de la liquidación menos el anticipo descontado">{fmt(p.totalAmount)}</span> },
      { key: 'pagado', ocultaPorDefecto: true, filtro: { tipo: 'numero', formato: (n) => fmt(n), getValue: (p) => p.paidAmount }, excel: { tipo: 'moneda', titulo: 'Pagado ($)' }, derecha: true, ancho: 130, label: 'Pagado', orden: (p) => p.paidAmount, celda: (p) => fmt(p.paidAmount) },
      {
        key: 'saldo', filtro: { tipo: 'numero', formato: (n) => fmt(n), getValue: (p) => (p.status === 'CANCELLED' ? null : remainingOf(p)) }, excel: { tipo: 'moneda', titulo: 'Saldo ($)' }, derecha: true, ancho: 130,
        label: 'Saldo',
        orden: (p) => (p.status === 'CANCELLED' ? null : remainingOf(p)),
        celda: (p) => (p.status === 'CANCELLED' ? <span className="cc-vacio">—</span> : <strong className={remainingOf(p) > 0 ? 'cc-neg' : 'cc-pos'}>{fmt(remainingOf(p))}</strong>),
      },
      { key: 'vence', filtro: { tipo: 'fecha', soloDia: true, getValue: (p) => p.dueDate }, excel: { tipo: 'fecha', titulo: 'Fecha de vencimiento' }, ancho: 120, label: 'Vence', orden: (p) => new Date(p.dueDate).getTime(), celda: (p) => formatDateEc(p.dueDate) },
      {
        key: 'estado', filtro: { tipo: 'valores', getValues: (p) => ({ valor: p.status, etiqueta: estadoCuenta(p.status).label }) }, ancho: 140,
        label: 'Estado',
        orden: (p) => estadoCuenta(p.status).label,
        celda: (p) => {
          const estado = estadoCuenta(p.status);
          return <Estado tono={estado.tono}>{estado.label}</Estado>;
        },
      },
      {
        key: 'tramite', filtro: { tipo: 'numero', formato: (n) => fmt(n), getValue: (p) => comprometidoDe(p) }, excel: { tipo: 'moneda', titulo: 'En trámite ($)', valor: (p) => comprometidoDe(p) }, ancho: 130, label: 'En trámite', derecha: true,
        ocultaPorDefecto: !exigeAutorizacion,
        orden: (p) => comprometidoDe(p),
        celda: (p) => (comprometidoDe(p) > 0
          ? <span title="Pedido o autorizado, todavía sin pagar">{fmt(comprometidoDe(p))}</span>
          : <span className="cc-vacio">—</span>),
      },
    ],
    // «Historial» y «Pagar» tienen cada uno su sitio fijo; «Pagar» (el siguiente paso) siempre queda pegado al borde derecho.
    anchoAcciones: 224,
    acciones: (p) => {
      const puedePagar = (p.status === 'PENDING' || p.status === 'PARTIAL') && p.settlement?.status === 'APPROVED'
        && (exigeAutorizacion ? disponibleDe(p) > 0 && puedeSolicitar : puedeRegistrar);
      return (
        <div className="cc-acciones-fijas">
          {p.payments?.length > 0
            ? <button className="btn-sm-edit btn-sm-edit--texto" onClick={() => { setError(''); setHistoryId(p.id); }} title="Historial de pagos de esta cuenta" aria-label="Historial de pagos">Historial</button>
            : <span aria-hidden />}
          {puedePagar
            ? <button className="btn-sm-edit btn-sm-edit--texto" title={exigeAutorizacion ? 'Solicitar el pago' : 'Registrar un pago de esta cuenta'} onClick={() => startPay(p)}>{exigeAutorizacion ? 'Solicitar' : 'Pagar'}</button>
            : <span aria-hidden />}
        </div>
      );
    },
  });

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Cacao"
        title="Cuentas por pagar"
        description={exigeAutorizacion
          ? 'Lo que debes a tus proveedores. Cada cuenta nace al aprobar una liquidación; para pagarla se solicita el pago, otra persona lo autoriza y el administrador lo registra.'
          : 'Lo que debes a tus proveedores. Cada cuenta nace cuando se aprueba una liquidación; «A pagar» es el valor del cacao menos el anticipo descontado.' + (puedeRegistrar ? '' : ' Los pagos los registra el administrador.')}
      />

      {exigeAutorizacion && (
        <PageTabs tabs={PESTANAS} value={pestana} onChange={setPestana} label="Cuentas por pagar y solicitudes de pago" />
      )}

      {exito.aviso}

      {exigeAutorizacion && pestana === 'solicitudes' ? (
        <PaymentRequestsPanel version={versionSolicitudes} recargar={load} />
      ) : (
        <>
          <div className="filter-bar filter-bar--cacao">
            <div className="filter-bar-fields">{buscador}</div>
            <div className="filter-bar-actions">
              {selectorColumnas}
              {botonExportar}
              <ClearFiltersButton onClear={limpiarBusqueda} disabled={!hayBusqueda} />
            </div>
          </div>

          <div className="admin-section">
            {loading ? (
              <div className="loading-state">Cargando cuentas por pagar...</div>
            ) : payables.length === 0 ? (
              <div className="empty-state">No hay cuentas por pagar. Se generan cuando se aprueba una liquidación.</div>
            ) : (
              tabla
            )}
          </div>
        </>
      )}

      {editing && (
        <FormModal
          title={exigeAutorizacion ? 'Solicitar pago' : 'Pagar'}
          descripcion={exigeAutorizacion
            ? 'Tu empresa exige autorización: el pago no se registra todavía. Otra persona debe autorizarlo y luego el administrador lo paga.'
            : 'Anota lo que le pagaste al proveedor; el saldo de la cuenta baja de inmediato.'}
          tamano="sm"
          className="cc-modal"
          submitLabel={exigeAutorizacion ? 'Solicitar pago' : 'Registrar pago'}
          saving={saving}
          error={error}
          onClose={() => setEditingId(null)}
          onSubmit={handlePay}
        >
          <div className="cp-cuenta-resumen">
            <strong>{editing.supplier?.name}</strong>
            <span>Pago pendiente{editing.dueDate ? <> · vence el <strong className="cp-cuenta-cifra">{formatDateEc(editing.dueDate)}</strong></> : null}</span>
            <span>Saldo pendiente <strong className="cp-cuenta-cifra">{fmt(remainingOf(editing))}</strong></span>
            {(editing.settlement?.advanceApplied ?? 0) > 0 && (
              <span title="El anticipo se descontó al aprobar la liquidación: el saldo pendiente ya es lo que queda por pagar">
                Anticipo ya descontado en la liquidación: <strong className="cp-cuenta-cifra">{fmt(editing.settlement.advanceApplied)}</strong>
              </span>
            )}
            {exigeAutorizacion && comprometidoDe(editing) > 0 && (
              <>
                <span>En trámite <strong className="cp-cuenta-cifra">{fmt(comprometidoDe(editing))}</strong></span>
                <span>Se puede pedir <strong className="cp-cuenta-cifra">{fmt(disponibleDe(editing))}</strong></span>
              </>
            )}
          </div>
          <Rejilla>
            <Campo etiqueta="Monto ($)" htmlFor="pago-monto" obligatorio ancho={6}>
              <input id="pago-monto" type="number" inputMode="decimal" step="0.01" min="0" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} />
            </Campo>
            {!exigeAutorizacion && (
              <Campo etiqueta="Fecha de pago" htmlFor="pago-fecha" obligatorio ancho={6} error={fechaAntes && fechaMin ? textoFechaMinima(fechaMin) : undefined} ayuda={fechaMin ? textoFechaMinima(fechaMin) : undefined}>
                <DateInput id="pago-fecha" value={payForm.date} min={fechaMin?.iso} max={hoyLocal()} onChange={(v) => setPayForm({ ...payForm, date: v })} onInvalidoChange={setFechaInvalida} />
              </Campo>
            )}
            <Campo etiqueta="Método de pago" htmlFor="pago-metodo" ancho={6}>
              <SelectorCacao id="pago-metodo" value={payForm.method} options={METODOS_PAGO} onChange={(v) => setPayForm({ ...payForm, method: String(v) || 'TRANSFER' })} />
            </Campo>
            <Campo etiqueta="Referencia" htmlFor="pago-ref" ancho={exigeAutorizacion ? 12 : 6}>
              <input id="pago-ref" type="text" maxLength={120} autoComplete="off" value={payForm.reference} onChange={(e) => setPayForm({ ...payForm, reference: e.target.value })} placeholder="Nro. de comprobante o de transferencia" />
            </Campo>
          </Rejilla>
        </FormModal>
      )}

      {soloAdmin && <SoloAdminDialog accion={soloAdmin} onClose={() => setSoloAdmin(null)} />}

      {history && (
        <PaymentsHistoryModal
          title={`Historial de pagos de ${history.supplier?.name || 'la cuenta'}`}
          noun="pago"
          payments={history.payments || []}
          canVoid={canVoid}
          nota={(history.settlement?.advanceApplied ?? 0) > 0 ? (
            <>Anticipo descontado en la liquidación <strong>LIQ-{String(history.settlement.id).padStart(4, '0')}</strong>: <strong>{formatMoney(history.settlement.advanceApplied)}</strong>. Esta cuenta es por lo que quedó después del anticipo ({formatMoney(history.totalAmount)}); no hay que volver a descontarlo.</>
          ) : undefined}
          onVoid={async (paymentId, reason) => { await voidPayment(paymentId, reason); await load(); }}
          onClose={() => setHistoryId(null)}
        />
      )}
    </div>
  );
}
