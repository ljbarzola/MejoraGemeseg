import { useState } from 'react';
import FormModal from '../common/FormModal';
import { dinero } from '../ventas/dashboard/DashboardBits';
import { registrarCargoBanco, type MovimientoExtracto } from '../../services/contabilidad.service';
import { mensajeDe, textoDia } from '../../utils/facturacion';

/**
 * Un cargo del banco que no tiene factura (comisión, mantenimiento de cuenta, impuesto): se anota como gasto y queda
 * conciliado con este movimiento. No pide proveedor, número ni autorización: el banco se crea solo como proveedor interno.
 */
export default function CargoBancoModal({ mov, onClose, onHecho }: { mov: MovimientoExtracto; onClose: () => void; onHecho: () => void }) {
  const [descripcion, setDescripcion] = useState((mov.descripcion || '').trim().slice(0, 200) || 'Comisión bancaria');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  async function guardar() {
    setError('');
    setGuardando(true);
    try {
      await registrarCargoBanco(mov.id, descripcion.trim());
      onHecho();
    } catch (err) {
      console.error(err);
      setError(mensajeDe(err, 'No se pudo registrar el cargo del banco. Inténtalo de nuevo.'));
    } finally { setGuardando(false); }
  }

  return (
    <FormModal
      avisarAlDescartar
      title="Registrar cargo del banco"
      descripcion={`Salió del banco el ${textoDia(mov.fecha)} por ${dinero(Math.abs(mov.monto))}.`}
      onClose={onClose} onSubmit={guardar} submitLabel="Registrar y conciliar" saving={guardando} error={error}
      faltan={descripcion.trim() ? [] : [{ id: 'cb-desc', etiqueta: 'Descripción' }]}
    >
      <div className="form-group">
        <label htmlFor="cb-desc">¿Qué es este cargo? *</label>
        <input id="cb-desc" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={200} placeholder="Ej: Comisión por transferencia" />
      </div>
      <p className="gasto-ayuda">
        Se anota como gasto en «Comisiones y gastos bancarios», sin factura, y queda conciliado con este movimiento. Como no tiene comprobante, no va al ATS (el reporte de compras del SRI).
      </p>
    </FormModal>
  );
}
