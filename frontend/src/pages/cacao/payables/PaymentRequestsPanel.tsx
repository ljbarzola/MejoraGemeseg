import { useState, useEffect } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import {
  getPaymentRequests, authorizePaymentRequest, rejectPaymentRequest, cancelPaymentRequest, payPaymentRequest,
} from '../../../services/cacao.service';
import { getUser } from '../../../services/auth.service';
import { formatDateEc, apiErrorMessage, PAYMENT_METHOD_LABEL, hoyLocal } from '../utils';
import { useTablaCacao } from '../useTablaCacao';
import MotivoDialog from '../MotivoDialog';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import FormModal from '../../../components/common/FormModal';
import DateInput from '../../../components/common/DateInput';
import ErrorBanner from '../../../components/common/ErrorBanner';
import SoloAdminDialog from '../../../components/common/SoloAdminDialog';
import { fechaMinimaPago, textoFechaMinima } from './fechaMinimaPago';
import RowActionsMenu from '../../../components/common/RowActionsMenu';
import { Estado, Codigo, Rejilla, Campo, type Tono } from '../ui';
import '../../../components/common/select-flecha.css';

const ESTADO: Record<string, { label: string; tono: Tono; orden: number }> = {
  REQUESTED: { label: 'Por autorizar', tono: 'espera', orden: 0 },
  AUTHORIZED: { label: 'Autorizada', tono: 'info', orden: 1 },
  PAID: { label: 'Pagada', tono: 'ok', orden: 2 },
  REJECTED: { label: 'Rechazada', tono: 'alerta', orden: 3 },
  CANCELLED: { label: 'Cancelada', tono: 'neutro', orden: 4 },
};

const fmt = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fechaHora = (iso?: string | null) => (iso ? formatDateEc(iso) : '');

type Accion =
  | { tipo: 'autorizar' | 'pagar' | 'cancelar'; solicitud: any }
  | { tipo: 'rechazar'; solicitud: any };

/**
 * Solicitudes de pago a proveedores (solo cuando la empresa exige autorización): alguien pide el pago,
 * otra persona lo autoriza y el administrador lo paga. Cada paso queda con quién y cuándo.
 * `recargar` avisa a la pantalla de cuentas para que actualice saldos cuando algo se paga.
 */
export default function PaymentRequestsPanel({ recargar, version }: { recargar: () => void; version: number }) {
  const [solicitudes, setSolicitudes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filtro, setFiltro] = useEstadoRecordado<string>('filtro', 'ABIERTAS');
  const [accion, setAccion] = useState<Accion | null>(null);
  const [soloAdmin, setSoloAdmin] = useState<string | null>(null);

  const usuario = getUser();
  const puedeDecidir = usuario?.role === 'ADMIN' || usuario?.role === 'MANAGER';
  const esAdmin = usuario?.role === 'ADMIN';

  const load = () => getPaymentRequests().then(setSolicitudes).finally(() => setLoading(false));
  useEffect(() => { load(); }, [version]);

  async function ejecutar(fn: () => Promise<unknown>, fallback: string) {
    setError('');
    try {
      await fn();
      await load();
      recargar();
    } catch (err: any) {
      setError(apiErrorMessage(err, fallback));
    }
  }

  const visibles = solicitudes.filter((s) => {
    if (filtro === 'TODAS') return true;
    if (filtro === 'ABIERTAS') return s.status === 'REQUESTED' || s.status === 'AUTHORIZED';
    return s.status === filtro;
  });

  const autorizar = (s: any) => {
    if (!puedeDecidir) { setSoloAdmin('autorice pagos'); return; }
    if (s.requestedBy === usuario?.id) { setError('El pago debe autorizarlo otra persona, no quien lo solicitó.'); return; }
    setAccion({ tipo: 'autorizar', solicitud: s });
  };
  const rechazar = (s: any) => {
    if (!puedeDecidir) { setSoloAdmin('rechace pagos'); return; }
    if (s.requestedBy === usuario?.id) { setError('La solicitud debe rechazarla otra persona; si quieres retirarla, cancélala.'); return; }
    setAccion({ tipo: 'rechazar', solicitud: s });
  };
  const pagar = (s: any) => {
    if (!esAdmin) { setSoloAdmin('registre el pago'); return; }
    setAccion({ tipo: 'pagar', solicitud: s });
  };
  const cancelar = (s: any) => {
    if (s.requestedBy !== usuario?.id && !esAdmin) { setSoloAdmin('cancele la solicitud'); return; }
    setAccion({ tipo: 'cancelar', solicitud: s });
  };

  const { tabla, selectorColumnas, buscador, botonExportar, limpiarBusqueda, hayBusqueda } = useTablaCacao<any>({
    clave: 'solicitudes-de-pago',
    filas: visibles,
    idFila: (s) => s.id,
    ordenInicial: 'fecha',
    direccionInicial: 'desc',
    principal: { key: 'proveedor', ancho: 200, label: 'Proveedor', orden: (s) => s.payable?.supplier?.name, celda: (s) => s.payable?.supplier?.name || '—' },
    columnas: [
      { key: 'fecha', excel: { tipo: 'fecha' }, ancho: 110, label: 'Solicitada', orden: (s) => new Date(s.createdAt).getTime(), celda: (s) => formatDateEc(s.createdAt) },
      {
        key: 'liquidacion', ancho: 120, label: 'Liquidación', ocultaPorDefecto: true,
        excel: { valor: (s) => (s.payable?.settlement?.id ? `LIQ-${String(s.payable.settlement.id).padStart(4, '0')}` : '') },
        orden: (s) => s.payable?.settlement?.id,
        celda: (s) => (s.payable?.settlement?.id ? <Codigo>{`LIQ-${String(s.payable.settlement.id).padStart(4, '0')}`}</Codigo> : '—'),
      },
      { key: 'cuenta', ancho: 130, label: 'N.º de pago', ocultaPorDefecto: true, excel: { valor: (s) => (s.payable?.id ? `#${s.payable.id}` : '') }, orden: (s) => s.payable?.id, celda: (s) => (s.payable?.id ? <Codigo>{`#${s.payable.id}`}</Codigo> : '—') },
      { key: 'monto', excel: { tipo: 'moneda', titulo: 'Monto ($)' }, derecha: true, label: 'Monto', orden: (s) => s.amount, celda: (s) => <strong>{fmt(s.amount)}</strong> },
      { key: 'metodo', ancho: 130, label: 'Método', excel: { valor: (s) => PAYMENT_METHOD_LABEL[s.method] || s.method }, orden: (s) => s.method, celda: (s) => PAYMENT_METHOD_LABEL[s.method] || s.method },
      { key: 'referencia', ancho: 130, label: 'Referencia', ocultaPorDefecto: true, orden: (s) => s.reference, celda: (s) => s.reference || '—' },
      { key: 'solicito', ancho: 170, label: 'Solicitó', orden: (s) => s.requestedByName, celda: (s) => s.requestedByName || '—' },
      {
        key: 'decidio', ancho: 190, label: 'Autorizó o rechazó',
        excel: { valor: (s) => (s.decidedByName ? `${s.decidedByName} (${fechaHora(s.decidedAt)})` : '') },
        orden: (s) => s.decidedByName,
        celda: (s) => (s.decidedByName
          ? <span title={s.decisionReason || undefined}>{s.decidedByName} <span className="cc-sub">{fechaHora(s.decidedAt)}</span></span>
          : '—'),
      },
      {
        key: 'pago', ancho: 190, label: 'Pagó',
        excel: { valor: (s) => (s.paidByName ? `${s.paidByName} (${fechaHora(s.paidAt)})` : '') },
        orden: (s) => s.paidByName,
        celda: (s) => (s.paidByName ? <span>{s.paidByName} <span className="cc-sub">{fechaHora(s.paidAt)}</span></span> : '—'),
      },
      {
        key: 'estado', ancho: 140, label: 'Estado',
        excel: { valor: (s) => ESTADO[s.status]?.label || s.status },
        orden: (s) => ESTADO[s.status]?.orden,
        celda: (s) => {
          const e = ESTADO[s.status] || ESTADO.REQUESTED;
          return <Estado tono={e.tono} title={s.decisionReason || undefined}>{e.label}</Estado>;
        },
      },
    ],
    // El siguiente paso va a la vista; lo demás, detrás de «⋯».
    acciones: (s) => {
      if (s.status === 'REQUESTED') {
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button className="btn-sm-edit btn-sm-edit--texto" onClick={() => autorizar(s)}>Autorizar</button>
            <RowActionsMenu actions={[
              { label: 'Rechazar', danger: true, hint: 'No se paga; queda el motivo', onClick: () => rechazar(s) },
              { label: 'Cancelar solicitud', onClick: () => cancelar(s) },
            ]} />
          </div>
        );
      }
      if (s.status === 'AUTHORIZED') {
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {esAdmin && <button className="btn-sm-edit btn-sm-edit--texto" onClick={() => pagar(s)}>Pagar</button>}
            <RowActionsMenu actions={[{ label: 'Cancelar solicitud', danger: true, hint: 'Se pierde la autorización', onClick: () => cancelar(s) }]} />
          </div>
        );
      }
      return null;
    },
  });

  return (
    <>
      <div className="filter-bar filter-bar--cacao">
        <div className="filter-bar-fields">
          {buscador}
          <select className="filter-select select-flecha" value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Estado de la solicitud">
            <option value="ABIERTAS">Por autorizar y autorizadas</option>
            <option value="TODAS">Todas</option>
            {Object.entries(ESTADO).map(([k, e]) => <option key={k} value={k}>{e.label}</option>)}
          </select>
        </div>
        <div className="filter-bar-actions">
          {selectorColumnas}
          {botonExportar}
          <ClearFiltersButton onClear={() => { limpiarBusqueda(); setFiltro('ABIERTAS'); }} disabled={!hayBusqueda && filtro === 'ABIERTAS'} />
        </div>
      </div>

      <ErrorBanner mensaje={error} />

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando solicitudes de pago...</div>
        ) : visibles.length === 0 ? (
          <div className="empty-state">
            {solicitudes.length === 0
              ? 'Todavía no hay solicitudes de pago. Se crean con «Solicitar pago» en una cuenta por pagar.'
              : 'No hay solicitudes con ese estado.'}
          </div>
        ) : (
          tabla
        )}
      </div>

      {accion?.tipo === 'autorizar' && (
        <ConfirmDialog
          title="Autorizar pago"
          message={`¿Autorizar el pago de ${fmt(accion.solicitud.amount)} a ${accion.solicitud.payable?.supplier?.name || 'el proveedor'}? Después, el administrador lo registra como pagado.`}
          confirmLabel="Sí, autorizar"
          onCancel={() => setAccion(null)}
          onConfirm={() => { const s = accion.solicitud; setAccion(null); ejecutar(() => authorizePaymentRequest(s.id), 'No se pudo autorizar el pago.'); }}
        />
      )}
      {accion?.tipo === 'pagar' && (
        <PagarSolicitudModal
          solicitud={accion.solicitud}
          onClose={() => setAccion(null)}
          onPagada={() => { setAccion(null); setError(''); load().then(recargar); }}
        />
      )}
      {accion?.tipo === 'cancelar' && (
        <ConfirmDialog
          title="Cancelar solicitud"
          message={`¿Cancelar la solicitud de ${fmt(accion.solicitud.amount)} a ${accion.solicitud.payable?.supplier?.name || 'el proveedor'}? ${accion.solicitud.status === 'AUTHORIZED' ? 'Se pierde la autorización y ' : ''}El saldo vuelve a quedar libre para pedirlo de nuevo.`}
          confirmLabel="Sí, cancelar"
          danger
          onCancel={() => setAccion(null)}
          onConfirm={() => { const s = accion.solicitud; setAccion(null); ejecutar(() => cancelPaymentRequest(s.id), 'No se pudo cancelar la solicitud.'); }}
        />
      )}
      {accion?.tipo === 'rechazar' && (
        <MotivoDialog
          tipo="PAGO"
          title="Rechazar solicitud de pago"
          message={`Indica por qué no se autoriza el pago de ${fmt(accion.solicitud.amount)} a ${accion.solicitud.payable?.supplier?.name || 'el proveedor'}. Quien lo pidió verá el motivo.`}
          confirmLabel="Rechazar solicitud"
          onCancel={() => setAccion(null)}
          onConfirm={(reason) => { const s = accion.solicitud; setAccion(null); ejecutar(() => rejectPaymentRequest(s.id, reason), 'No se pudo rechazar la solicitud.'); }}
        />
      )}
      {soloAdmin && <SoloAdminDialog accion={soloAdmin} onClose={() => setSoloAdmin(null)} />}
    </>
  );
}

/** «Registrar pago» de una solicitud autorizada: resume lo autorizado y pide la fecha en que se pagó (hoy por defecto). */
function PagarSolicitudModal({ solicitud, onClose, onPagada }: { solicitud: any; onClose: () => void; onPagada: () => void }) {
  const [fecha, setFecha] = useState(hoyLocal());
  const fechaMin = fechaMinimaPago(solicitud.payable);
  const fechaAntes = !!fechaMin && !!fecha && fecha < fechaMin.iso;
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function guardar() {
    if (fechaInvalida || !fecha) { setError('Indica la fecha en que pagaste (día/mes/año).'); return; }
    if (fecha > hoyLocal()) { setError('La fecha de pago no puede ser futura.'); return; }
    if (fechaMin && fecha < fechaMin.iso) { setError(`La fecha de pago ${textoFechaMinima(fechaMin).replace('No puede', 'no puede')}.`); return; }
    setSaving(true);
    setError('');
    try {
      await payPaymentRequest(solicitud.id, fecha);
      onPagada();
    } catch (err: any) {
      setError(apiErrorMessage(err, 'No se pudo registrar el pago. Revisa los datos e inténtalo de nuevo.'));
    } finally { setSaving(false); }
  }

  return (
    <FormModal
      title="Registrar pago"
      descripcion="Anota el pago que ya autorizaron; el saldo de la cuenta baja de inmediato."
      submitLabel="Registrar pago"
      tamano="sm"
      className="cc-modal"
      saving={saving}
      error={error}
      onClose={onClose}
      onSubmit={guardar}
    >
      <div className="cp-cuenta-resumen">
        <strong>{solicitud.payable?.supplier?.name || 'El proveedor'}</strong>
        <span>Monto autorizado <strong className="cp-cuenta-cifra">{fmt(solicitud.amount)}</strong></span>
        <span>{PAYMENT_METHOD_LABEL[solicitud.method] || solicitud.method}{solicitud.reference ? ` · ${solicitud.reference}` : ''}</span>
      </div>
      <Rejilla>
        <Campo etiqueta="Fecha de pago" htmlFor="sol-pago-fecha" obligatorio ancho={6} error={fechaAntes && fechaMin ? textoFechaMinima(fechaMin) : undefined} ayuda={fechaMin ? textoFechaMinima(fechaMin) : undefined}>
          <DateInput id="sol-pago-fecha" value={fecha} min={fechaMin?.iso} max={hoyLocal()} onChange={setFecha} onInvalidoChange={setFechaInvalida} />
        </Campo>
      </Rejilla>
    </FormModal>
  );
}
