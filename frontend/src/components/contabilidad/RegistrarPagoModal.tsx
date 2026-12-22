import { useState } from 'react';
import FormModal from '../common/FormModal';
import DateInput from '../common/DateInput';
import { dinero } from '../ventas/dashboard/DashboardBits';
import { editarPagoRegistrado, registrarPagos, type Pago } from '../../services/contabilidad.service';
import { plural } from '../../utils/facturacion';
import CampoEmpresa from './CampoEmpresa';

const hoyIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function mensajeDe(err: any): string {
  const m = err?.response?.data?.message;
  return typeof m === 'string' ? m : Array.isArray(m) ? m.join(' ') : 'No se pudo guardar el pago. Inténtalo de nuevo.';
}

/**
 * Registrar que ya se pagó (2026-11-16): marca como PAGADOS los pagos de la lista (los que se ven, o uno solo desde su
 * fila) con el día en que se pagó y una referencia opcional (nº de transferencia, cheque…). Lo registrado guarda lo que
 * valía en ese momento y se puede corregir o deshacer. Con `editar` solo cambia el día y la referencia de un pago ya registrado.
 */
export default function RegistrarPagoModal({
  pagos,
  editar,
  onClose,
  onHecho,
}: {
  /** Pagos que se van a registrar (solo los pendientes). */
  pagos?: Pago[];
  /** Un pago ya registrado cuyo día y referencia se corrigen. */
  editar?: Pago;
  onClose: () => void;
  onHecho: () => void;
}) {
  const [fecha, setFecha] = useState(editar?.pagadoEn ?? hoyIso());
  const [referencia, setReferencia] = useState(editar?.referencia ?? '');
  // La empresa que paga es obligatoria (se propone sola según el filtro de arriba; siempre se puede cambiar).
  const [emisorId, setEmisorId] = useState<number | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const lista = pagos ?? [];
  const total = lista.reduce((s, p) => s + p.total, 0);
  const personas = new Set(lista.map((p) => p.cedula || p.persona)).size;
  const viajes = new Set(lista.map((p) => p.numeroGuia)).size;

  async function guardar() {
    setError('');
    if (!fecha) { setError('Indica el día en que se pagó.'); return; }
    if (fecha > hoyIso()) { setError('El día del pago no puede ser futuro.'); return; }
    if (!editar && !emisorId) { setError('Elige la empresa que paga.'); return; }
    setGuardando(true);
    try {
      if (editar?.pagoId) {
        await editarPagoRegistrado(editar.pagoId, { fecha, referencia: referencia.trim() });
      } else {
        await registrarPagos({
          items: lista.map((p) => ({ custodiaId: p.custodiaId, rol: p.rol })),
          fecha,
          referencia: referencia.trim() || undefined,
          emisorId: emisorId as number,
        });
      }
      onHecho();
    } catch (e) {
      setError(mensajeDe(e));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal avisarAlDescartar
      title={editar ? 'Corregir pago registrado' : 'Registrar pago'}
      descripcion={editar
        ? `Cambia el día o la referencia del pago de ${editar.persona} (${editar.numeroGuia}). El monto no cambia: para eso, deshaz el pago.`
        : 'Marca como pagado lo que ves en la lista. Queda guardado con lo que valía hoy y se puede corregir o deshacer.'}
      onClose={onClose}
      onSubmit={guardar}
      submitLabel={editar ? 'Guardar cambios' : lista.length === 1 ? 'Registrar pago' : `Registrar ${lista.length} pagos`}
      saving={guardando}
      error={error}
      ancho={520}
    >
      {editar ? (
        <p style={{ margin: 0, fontSize: '0.85rem', color: '#4a5568' }}>
          Empresa: <strong>{editar.emisorNombre || '—'}</strong> (no se cambia: para eso, deshaz el pago y regístralo de nuevo).
        </p>
      ) : (
        <CampoEmpresa valor={emisorId} onChange={setEmisorId} etiqueta="Empresa que paga"
          ayuda={lista.length === 1 ? 'Este pago queda a nombre de esta empresa.' : 'Todos los pagos de esta lista quedan a nombre de esta empresa.'} />
      )}
      {!editar && lista.length === 1 && (
        <p style={{ margin: 0, fontSize: '0.9rem' }}>
          Se le paga a <strong>{lista[0].persona}</strong>{lista[0].cedula ? ` · C.I. ${lista[0].cedula}` : ''} por el viaje <strong>{lista[0].numeroGuia}</strong>.
        </p>
      )}
      {!editar && (
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', padding: '10px 14px', background: '#f0fff4', border: '1px solid #c6f6d5', borderRadius: 10, fontSize: '0.85rem', color: '#22543d' }}>
          <span><strong>{lista.length}</strong> {plural(lista.length, 'pago')}</span>
          <span><strong>{personas}</strong> {plural(personas, 'persona')}</span>
          <span><strong>{viajes}</strong> {plural(viajes, 'viaje')}</span>
          <span style={{ marginLeft: 'auto' }}>Total: <strong>{dinero(total)}</strong></span>
        </div>
      )}
      <div className="form-row">
        <div className="form-group">
          <label>Día en que se pagó *</label>
          <DateInput value={fecha} onChange={setFecha} max={hoyIso()} required />
        </div>
        <div className="form-group">
          <label>Referencia (opcional)</label>
          <input value={referencia} onChange={(e) => setReferencia(e.target.value)} maxLength={120} placeholder="Ej: Transferencia 4521" />
        </div>
      </div>
    </FormModal>
  );
}
