import { useState } from 'react';
import SelectPropio from './SelectPropio';
import FormModal from '../common/FormModal';
import DateInput from '../common/DateInput';
import { dinero } from '../ventas/dashboard/DashboardBits';
import { registrarCobro, type CobroForma, type FacturaDetalle } from '../../services/contabilidad.service';
import { FORMA_LABEL, hoyIso, mensajeDe } from '../../utils/facturacion';

/**
 * Registrar un cobro (abono) de una factura emitida. El monto arranca con el saldo y no puede pasarlo; se pueden
 * registrar varios abonos hasta saldar la factura. Se deshacen desde el detalle de la factura o desde Cobros.
 */
export default function RegistrarCobroModal({
  factura, onClose, onHecho,
}: {
  factura: { id: number; numero: string | null; clienteNombre: string; saldo: number };
  onClose: () => void;
  onHecho: (detalle: FacturaDetalle) => void;
}) {
  const [fecha, setFecha] = useState(hoyIso());
  const [monto, setMonto] = useState(String(factura.saldo));
  const [forma, setForma] = useState<CobroForma>('TRANSFERENCIA');
  const [banco, setBanco] = useState('');
  const [referencia, setReferencia] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  async function guardar() {
    setError('');
    const valor = Number(monto);
    if (!fecha) { setError('Indica el día del cobro.'); return; }
    if (fecha > hoyIso()) { setError('El día del cobro no puede ser futuro.'); return; }
    if (!(valor > 0)) { setError('El monto debe ser mayor que cero.'); return; }
    if (valor > factura.saldo + 0.005) { setError(`El monto no puede superar el saldo de ${dinero(factura.saldo)}.`); return; }
    setGuardando(true);
    try {
      const d = await registrarCobro(factura.id, {
        fecha, monto: Math.round(valor * 100) / 100, forma,
        banco: banco.trim() || undefined, referencia: referencia.trim() || undefined, observaciones: observaciones.trim() || undefined,
      });
      onHecho(d);
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo registrar el cobro. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal avisarAlDescartar
      title="Registrar cobro"
      descripcion={`Factura ${factura.numero ?? 'sin número'} de ${factura.clienteNombre.replace(/\.+$/, '')}. Saldo pendiente: ${dinero(factura.saldo)}.`}
      onClose={onClose}
      onSubmit={guardar}
      submitLabel="Registrar cobro"
      saving={guardando}
      error={error}
      tamano="sm"
    >
      <div className="form-row">
        <div className="form-group">
          <label>Fecha del cobro *</label>
          <DateInput value={fecha} onChange={setFecha} max={hoyIso()} required />
        </div>
        <div className="form-group">
          <label>Monto *</label>
          <input type="number" min={0} step="0.01" value={monto} onChange={(e) => setMonto(e.target.value)} />
        </div>
      </div>
      <div className="form-row">
        <div className="form-group">
          <label>Forma de pago *</label>
          <SelectPropio value={forma} onChange={(e) => setForma(e.target.value as CobroForma)}>
            {(Object.keys(FORMA_LABEL) as CobroForma[]).map((f) => <option key={f} value={f}>{FORMA_LABEL[f]}</option>)}
          </SelectPropio>
        </div>
        <div className="form-group">
          <label>Banco (opcional)</label>
          <input value={banco} onChange={(e) => setBanco(e.target.value)} maxLength={80} />
        </div>
      </div>
      <div className="form-group">
        <label>Referencia (opcional)</label>
        <input value={referencia} onChange={(e) => setReferencia(e.target.value)} maxLength={120} placeholder="Ej: Transferencia 4521" />
      </div>
      <div className="form-group">
        <label>Observaciones (opcional)</label>
        <textarea className="form-textarea" rows={2} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} maxLength={300} />
      </div>
    </FormModal>
  );
}
