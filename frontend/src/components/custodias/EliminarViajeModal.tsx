import { useEffect, useState } from 'react';
import FormModal, { type FaltaFormulario } from '../common/FormModal';
import { deleteCustodia, getInfoAnulacion, type InfoAnulacionViaje } from '../../services/custodia.service';
import { mensajeDeError } from './ClienteSelect';
import './listas/listas.css';

/**
 * «Eliminar viaje» (2026-12-22): se puede con cualquier viaje (muchos son pruebas). Si el viaje ya tuvo movimiento, dice qué se
 * borra y pide escribir su guía para confirmar. Con pagos o factura no se borra: hay que deshacerlos antes en Contabilidad.
 */
export default function EliminarViajeModal({
  viaje, onClose, onEliminado,
}: {
  viaje: { id: number; numeroGuia: string };
  onClose: () => void;
  onEliminado: () => void;
}) {
  const [info, setInfo] = useState<InfoAnulacionViaje | null>(null);
  const [fallaInfo, setFallaInfo] = useState(false);
  const [guia, setGuia] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getInfoAnulacion(viaje.id).then(setInfo).catch((err) => { console.error(err); setFallaInfo(true); });
  }, [viaje.id]);

  const bloqueado = !!info && (info.pagos > 0 || info.facturado);
  // Sin poder revisar el viaje se pide la guía igual (por prudencia).
  const pideGuia = fallaInfo || !!info?.conMovimiento;
  const coincide = guia.trim().toUpperCase() === viaje.numeroGuia.toUpperCase();
  const faltan: FaltaFormulario[] = [
    ...(bloqueado ? [{ id: 'eliminar-guia', etiqueta: 'Deshacer pagos o factura primero', tipo: 'revisar' as const }] : []),
    ...(pideGuia && !bloqueado && !coincide ? [{ id: 'eliminar-guia', etiqueta: 'Escribir la guía', tipo: 'falta' as const }] : []),
  ];

  async function eliminar() {
    setError('');
    setSaving(true);
    try {
      await deleteCustodia(viaje.id, pideGuia ? guia.trim() : undefined);
      onEliminado();
    } catch (err) {
      console.error(err);
      setError(mensajeDeError(err, 'No se pudo eliminar el viaje. Inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal
      title={`Eliminar viaje ${viaje.numeroGuia}`}
      descripcion="Se borra del todo y no se puede deshacer. Si prefieres dejar constancia de que el viaje existió, usa «Anular»."
      onClose={onClose}
      onSubmit={eliminar}
      submitLabel="Eliminar viaje"
      saving={saving}
      error={error}
      tamano="sm"
      faltan={faltan}
      conCambios={!!guia.trim()}
      alineado
    >
      {info && info.pagos > 0 && (
        <div className="cus-nota cus-nota--error" role="alert">Tiene pagos registrados en Contabilidad. Deshazlos primero en «Pagos» y luego elimina el viaje.</div>
      )}
      {info?.facturado && (
        <div className="cus-nota cus-nota--error" role="alert">Ya está en una factura. Anula primero esa factura en Contabilidad.</div>
      )}
      {!bloqueado && info && !info.conMovimiento && (
        <div className="cus-nota" role="status">Este viaje todavía no ha empezado: no tiene fotos, firmas ni cobro.</div>
      )}
      {!bloqueado && pideGuia && (
        <div className="cus-nota cus-nota--aviso" role="status">
          {info
            ? `Este viaje ya tuvo movimiento. Se borrarán también sus ${info.fotos} fotos, ${info.firmas} firmas, los registros de la ruta${info.cobroPendiente ? ' y su cobro pendiente (sale de «Viajes por cobrar»)' : ''}.`
            : 'No se pudo revisar si el viaje tiene movimiento. Si lo tiene, se borrarán también sus fotos, firmas y registros.'}
        </div>
      )}
      {pideGuia && !bloqueado && (
        <div className="form-group">
          <label htmlFor="eliminar-guia">Para confirmar, escribe la guía: <strong>{viaje.numeroGuia}</strong></label>
          <input id="eliminar-guia" value={guia} onChange={(e) => setGuia(e.target.value)} autoComplete="off" placeholder={viaje.numeroGuia} />
        </div>
      )}
    </FormModal>
  );
}
