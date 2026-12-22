import { useCallback, useEffect, useState } from 'react';
import '../../../components/common/select-flecha.css';
import { useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import PageHeader from '../../../components/common/PageHeader';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import FormModal from '../../../components/common/FormModal';
import DateInput from '../../../components/common/DateInput';
import SoloAdminDialog from '../../../components/common/SoloAdminDialog';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import SelectorCacao from '../SelectorCacao';
import ErrorBanner from '../../../components/common/ErrorBanner';
import { getAnticiposResumen, getSuppliers, createSupplierAdvance, type ResumenAnticipo } from '../../../services/cacao.service';
import { usePerm } from '../../../contexts/PermissionsContext';
import { getUser } from '../../../services/auth.service';
import { useTablaCacao } from '../useTablaCacao';
import { apiErrorMessage, formatDateEc, formatMoney, PAYMENT_METHOD_LABEL } from '../utils';
import SupplierAdvancesModal from '../suppliers/SupplierAdvancesModal';
import { Codigo, Rejilla, Campo, useAvisoExito } from '../ui';
import '../cacao-pagos.css';

interface ProveedorLista { id: number; name: string; idNumber?: string | null }

function hoy() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const FORM_VACIO = () => ({ supplierId: '', date: hoy(), amount: '', method: 'TRANSFER', reference: '', note: '' });
const OPCIONES_METODO = ['TRANSFER', 'CASH', 'CHECK'].map((m) => ({ value: m, label: PAYMENT_METHOD_LABEL[m] || m }));

/**
 * Anticipos a proveedores (2026-12-18): antes solo se veían dentro de cada proveedor. Aquí está todo junto:
 * quién tiene saldo a favor, cuánto se le adelantó y cuánto ya se le descontó en liquidaciones. El detalle
 * de cada proveedor y el registro de un anticipo nuevo usan la misma ventana de siempre.
 */
export default function AnticiposPage() {
  const { canWrite } = usePerm();
  const [params, setParams] = useSearchParams();
  const [filas, setFilas] = useState<ResumenAnticipo[]>([]);
  const [proveedores, setProveedores] = useState<ProveedorLista[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const exito = useAvisoExito();
  // «Nuevo anticipo»: UNA sola ventana con proveedor, fecha, monto y forma de entrega.
  const [creando, setCreando] = useState(false);
  const [form, setForm] = useState(FORM_VACIO);
  const [errorForm, setErrorForm] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [soloAdmin, setSoloAdmin] = useState<string | null>(null);
  const [confirmarSalir, setConfirmarSalir] = useState(false);
  // Hay algo escrito en «Nuevo anticipo» que todavía no se guardó.
  const sucio = form.supplierId !== '' || form.amount.trim() !== '' || form.reference.trim() !== '' || form.note.trim() !== '';
  const cerrarNuevo = () => { if (sucio) setConfirmarSalir(true); else setCreando(false); };
  // Proveedor cuya ventana de anticipos está abierta.
  const [abierto, setAbierto] = useState<{ id: number; nombre: string } | null>(null);

  // Registrar y anular es del administrador (el servidor lo exige); quien solo ve, ve la ventana sin poder escribir.
  const puedeEditar = canWrite('CACAO_PAGOS') && getUser()?.role === 'ADMIN';

  const cargar = useCallback(() => {
    setError('');
    Promise.all([getAnticiposResumen(), getSuppliers()])
      .then(([r, p]) => { setFilas(r); setProveedores(Array.isArray(p) ? p : []); })
      .catch((err) => {
        console.error(err);
        setError(apiErrorMessage(err, 'No se pudieron cargar los anticipos. Revisa tu conexión e inténtalo de nuevo.'));
      })
      .finally(() => setCargando(false));
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  // Enlace desde un proveedor: /cacao/anticipos?proveedor=<id> abre su ventana directamente.
  useEffect(() => {
    const id = Number(params.get('proveedor'));
    if (!id || proveedores.length === 0) return;
    const p = proveedores.find((x) => x.id === id);
    if (p) setAbierto({ id: p.id, nombre: p.name });
    setParams({}, { replace: true });
  }, [params, proveedores, setParams]);

  const t = useTablaCacao<ResumenAnticipo>({
    clave: 'anticipos',
    filas,
    idFila: (f) => f.supplierId,
    ordenInicial: 'saldo',
    direccionInicial: 'desc',
    principal: { key: 'proveedor', ancho: 260, label: 'Proveedor', clase: 'tasks-table-title', filtro: { tipo: 'texto', getValue: (f) => f.nombre }, orden: (f) => f.nombre, celda: (f) => f.nombre },
    columnas: [
      { key: 'saldo', ancho: 130, label: 'Saldo', derecha: true, filtro: { tipo: 'numero', getValue: (f) => f.saldo, formato: (n: number) => formatMoney(n) }, orden: (f) => f.saldo, excel: { tipo: 'moneda', titulo: 'Saldo a favor ($)' }, celda: (f) => <strong className={f.saldo > 0 ? 'cc-pos' : 'cc-vacio'}>{formatMoney(f.saldo)}</strong> },
      { key: 'anticipado', ancho: 110, label: 'Anticipado', derecha: true, filtro: { tipo: 'numero', getValue: (f) => f.anticipado, formato: (n: number) => formatMoney(n) }, orden: (f) => f.anticipado, excel: { tipo: 'moneda', titulo: 'Anticipado ($)' }, celda: (f) => formatMoney(f.anticipado) },
      { key: 'descontado', ancho: 110, label: 'Descontado', derecha: true, filtro: { tipo: 'numero', getValue: (f) => f.descontado, formato: (n: number) => formatMoney(n) }, orden: (f) => f.descontado, excel: { tipo: 'moneda', titulo: 'Descontado en liquidaciones ($)' }, celda: (f) => formatMoney(f.descontado) },
      { key: 'ultima', ancho: 140, label: 'Último anticipo', filtro: { tipo: 'fecha', soloDia: true, getValue: (f) => f.ultimaFecha?.slice(0, 10) }, orden: (f) => f.ultimaFecha, excel: { tipo: 'fecha', titulo: 'Último anticipo' }, celda: (f) => (f.ultimaFecha ? formatDateEc(f.ultimaFecha) : '—') },
      { key: 'identificacion', ocultaPorDefecto: true, ancho: 120, label: 'Cédula/RUC', filtro: { tipo: 'texto', getValue: (f) => f.idNumber }, orden: (f) => f.idNumber, celda: (f) => <Codigo>{f.idNumber}</Codigo> },
      { key: 'movimientos', ocultaPorDefecto: true, ancho: 110, label: 'Registros', derecha: true, filtro: { tipo: 'numero', getValue: (f) => f.movimientos }, orden: (f) => f.movimientos, celda: (f) => f.movimientos },
    ],
    acciones: (f) => (
      <div className="tools-actions-cell">
        <button className="btn-sm-edit btn-sm-edit--texto" onClick={() => setAbierto({ id: f.supplierId, nombre: f.nombre })} title="Ver los movimientos de este proveedor, registrar o anular un anticipo" aria-label={`Movimientos de anticipos de ${f.nombre}`}>Movimientos</button>
      </div>
    ),
  });

  function abrirNuevo() {
    if (!puedeEditar) { setSoloAdmin('registre anticipos'); return; }
    setForm(FORM_VACIO());
    setErrorForm('');
    setCreando(true);
  }

  async function guardarAnticipo() {
    const p = proveedores.find((x) => String(x.id) === form.supplierId);
    if (!p) { setErrorForm('Elige el proveedor al que le vas a dar el anticipo.'); return; }
    const monto = Number(form.amount);
    if (!form.amount.trim() || !Number.isFinite(monto) || monto <= 0) { setErrorForm('El monto debe ser mayor a cero'); return; }
    if (Math.round(monto * 100) !== monto * 100) { setErrorForm('El monto admite como máximo 2 decimales'); return; }
    if (!form.date) { setErrorForm('Indica la fecha en que se entregó el anticipo'); return; }
    setGuardando(true);
    setErrorForm('');
    try {
      await createSupplierAdvance({
        supplierId: p.id, date: form.date, amount: monto, method: form.method,
        reference: form.reference.trim() || undefined, note: form.note.trim() || undefined,
      });
      setCreando(false);
      exito.mostrar(
        <>Anticipo de {formatMoney(monto)} registrado a {p.name}.</>,
        <button type="button" className="enlace-tabla" onClick={() => setAbierto({ id: p.id, nombre: p.name })}>Ver movimientos</button>,
      );
      cargar();
    } catch (err: any) {
      console.error(err);
      setErrorForm(apiErrorMessage(err, 'No se pudo registrar el anticipo. Revisa los datos e inténtalo de nuevo.'));
    } finally { setGuardando(false); }
  }

  const saldoDelElegido = filas.find((f) => String(f.supplierId) === form.supplierId)?.saldo ?? null;

  const totalSaldo = filas.reduce((s, f) => s + (f.saldo > 0 ? f.saldo : 0), 0);

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Cacao"
        title="Anticipos"
        description={filas.length > 0
          ? `Dinero adelantado a proveedores y lo que ya se les descontó. Saldo a favor de todos: ${formatMoney(totalSaldo)}.`
          : 'Dinero que le adelantas a un proveedor y se le descuenta cuando le liquidas.'}
        actions={<button className="auth-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={abrirNuevo}><Plus size={16} aria-hidden /> Nuevo anticipo</button>}
      />

      <div className="filter-bar filter-bar--cacao">
        <div className="filter-bar-fields">{t.buscador}</div>
        <div className="filter-bar-actions">
          {t.selectorColumnas}
          {t.botonExportar}
          <ClearFiltersButton onClear={t.limpiarBusqueda} disabled={!t.hayBusqueda} />
        </div>
      </div>

      <ErrorBanner mensaje={error} />

      {exito.aviso}

      <div className="admin-section">
      {cargando ? (
        <div className="loading-state">Cargando anticipos...</div>
      ) : filas.length === 0 && !error ? (
        <div className="empty-state">Todavía no le has dado anticipos a ningún proveedor. Pulsa «Nuevo anticipo» para registrar el primero.</div>
      ) : (
        t.tabla
      )}
      </div>

      {creando && (
        <FormModal
          title="Nuevo anticipo"
          tamano="md"
          className="cc-modal"
          descripcion="Dinero que le adelantas a un proveedor; se le descuenta cuando le liquides."
          submitLabel="Registrar anticipo"
          saving={guardando}
          error={errorForm}
          onClose={cerrarNuevo}
          onSubmit={guardarAnticipo}
        >
          <Rejilla>
            <Campo
              etiqueta="Proveedor" htmlFor="ant-proveedor" obligatorio ancho={12}
              ayuda={saldoDelElegido !== null ? `Saldo a favor actual de este proveedor: ${formatMoney(saldoDelElegido)}.` : undefined}
            >
              <SelectorCacao
                id="ant-proveedor"
                value={form.supplierId}
                options={proveedores.map((p) => ({ value: String(p.id), label: p.name, detalle: p.idNumber || 'Sin identificación' }))}
                onChange={(v) => setForm({ ...form, supplierId: String(v) })}
                placeholder="Busca por nombre o RUC / cédula"
                sinOpciones="No hay proveedores: créalos en Proveedores"
              />
            </Campo>
            <Campo etiqueta="Fecha" obligatorio ancho={4}>
              <DateInput value={form.date} onChange={(v) => setForm({ ...form, date: v })} />
            </Campo>
            <Campo etiqueta="Monto ($)" htmlFor="ant-nuevo-monto" obligatorio ancho={4}>
              <input id="ant-nuevo-monto" type="number" inputMode="decimal" step="0.01" min="0" placeholder="Ej.: 500.00" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
            </Campo>
            <Campo etiqueta="Cómo se entregó" ancho={4}>
              <SelectorCacao
                aria-label="Cómo se entregó"
                value={form.method}
                options={OPCIONES_METODO}
                onChange={(v) => setForm({ ...form, method: String(v) || 'TRANSFER' })}
              />
            </Campo>
            <Campo etiqueta="Referencia" htmlFor="ant-nuevo-ref" ancho={6}>
              <input id="ant-nuevo-ref" type="text" maxLength={120} autoComplete="off" placeholder="N.º de transferencia o cheque" value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} />
            </Campo>
            <Campo etiqueta="Nota" htmlFor="ant-nuevo-nota" ancho={6}>
              <input id="ant-nuevo-nota" type="text" maxLength={300} autoComplete="off" placeholder="Para qué fue el adelanto" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
            </Campo>
          </Rejilla>
        </FormModal>
      )}

      {abierto && (
        <SupplierAdvancesModal
          supplierId={abierto.id}
          supplierName={abierto.nombre}
          puedeEditar={puedeEditar}
          onClose={() => setAbierto(null)}
          onChange={cargar}
        />
      )}
      {confirmarSalir && (
        <ConfirmDialog
          title="¿Descartar cambios?"
          message="Escribiste un anticipo que todavía no se registró. Si cierras la ventana se pierde."
          confirmLabel="Descartar"
          cancelLabel="Seguir editando"
          danger
          onConfirm={() => { setConfirmarSalir(false); setCreando(false); }}
          onCancel={() => setConfirmarSalir(false)}
        />
      )}
      {soloAdmin && <SoloAdminDialog accion={soloAdmin} onClose={() => setSoloAdmin(null)} />}
    </div>
  );
}
