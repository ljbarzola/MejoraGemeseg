import { useEffect, useState } from 'react';
import FormModal, { type FaltaFormulario } from '../common/FormModal';
import { anularCustodia, getInfoAnulacion, type InfoAnulacionViaje } from '../../services/custodia.service';
import { mensajeDeError } from './ClienteSelect';
import './listas/listas.css';

/**
 * «Anular viaje» (2026-12-22): un viaje con movimiento no se elimina; se anula con un motivo, queda en la lista como
 * «Anulado», no cuenta para el cobro ni para las cifras y se puede reactivar. Explica antes qué pasará con su cobro.
 */
export default function AnularViajeModal({
  viaje, onClose, onAnulado,
}: {
  viaje: { id: number; numeroGuia: string };
  onClose: () => void;
  onAnulado: () => void;
}) {
  const [info, setInfo] = useState<InfoAnulacionViaje | null>(null);
  const [fallaInfo, setFallaInfo] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getInfoAnulacion(viaje.id).then(setInfo).catch((err) => { console.error(err); setFallaInfo(true); });
  }, [viaje.id]);

  const bloqueado = !!info && (info.pagos > 0 || info.facturado);
  const faltan: FaltaFormulario[] = [
    ...(motivo.trim().length < 3 ? [{ id: 'anular-motivo', etiqueta: 'Motivo' }] : []),
    ...(bloqueado ? [{ id: 'anular-motivo', etiqueta: 'Primero deshacer pagos o factura', tipo: 'revisar' as const }] : []),
  ];

  async function guardar() {
    setError('');
    setSaving(true);
    try {
      await anularCustodia(viaje.id, motivo.trim());
      onAnulado();
    } catch (err) {
      console.error(err);
      setError(mensajeDeError(err, 'No se pudo anular el viaje. Inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal
      title={`Anular viaje ${viaje.numeroGuia}`}
      descripcion="El viaje no se borra: queda en la lista como «Anulado», con tu motivo, fuera de las cifras y del cobro."
      onClose={onClose}
      onSubmit={guardar}
      submitLabel="Anular viaje"
      saving={saving}
      error={error}
      tamano="sm"
      faltan={faltan}
      conCambios={!!motivo.trim()}
      alineado
    >
      {fallaInfo && <div className="cus-nota cus-nota--aviso" role="status">No se pudo revisar si el viaje tiene cobro. Igual puedes anularlo; el servidor avisará si algo lo impide.</div>}
      {info?.cobroPendiente && (
        <div className="cus-nota cus-nota--aviso" role="status">
          Este viaje ya llegó y está pendiente de cobro. Al anularlo <strong>sale de «Viajes por cobrar»</strong> y ya no se cobra; lo que Contabilidad había anotado de su precio queda guardado.
        </div>
      )}
      {info && info.pagos > 0 && (
        <div className="cus-nota cus-nota--error" role="alert">Tiene pagos registrados en Contabilidad. Deshazlos primero en «Pagos» y luego anula el viaje.</div>
      )}
      {info?.facturado && (
        <div className="cus-nota cus-nota--error" role="alert">Ya está en una factura. Anula primero esa factura en Contabilidad.</div>
      )}
      {info && !info.cobroPendiente && !bloqueado && info.conMovimiento && (
        <div className="cus-nota" role="status">Este viaje ya empezó (salió, llegó o tiene fotos, firmas o registros de ruta: {info.fotos} fotos y {info.firmas} firmas), por eso se anula y no se elimina. Lo registrado se conserva.</div>
      )}
      <div className="form-group">
        <label htmlFor="anular-motivo">Motivo de la anulación *</label>
        <textarea id="anular-motivo" rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} placeholder="Ej: El cliente canceló el servicio" />
      </div>
    </FormModal>
  );
}
