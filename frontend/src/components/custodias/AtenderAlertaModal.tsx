import { useState } from 'react';
import FormModal from '../common/FormModal';
import { atenderAlertaMonitoreo } from '../../services/monitoreo.store';
import { mensajeDeError } from './ClienteSelect';
import type { AlertaSeguimiento } from '../../types/custodiaSeguimiento';
import '../../styles/custodiaMonitoreo.css';

/**
 * «Atendido» de una alerta del Monitoreo: una ventana pequeña con una nota opcional (qué se hizo: «Llamé al custodio,
 * estaba sin señal»). Va dentro de `.monitoreo-capa-modal` para quedar por encima de la alarma de la oficina.
 */
export default function AtenderAlertaModal({ alerta, onClose, onHecho }: {
  alerta: AlertaSeguimiento;
  onClose: () => void;
  onHecho?: () => void;
}) {
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  async function guardar() {
    setError('');
    setGuardando(true);
    try {
      await atenderAlertaMonitoreo(alerta.id, nota);
      onHecho?.();
      onClose();
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo marcar la alerta como atendida. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="monitoreo-capa-modal">
      <FormModal
        title="Marcar como atendido"
        descripcion={`${alerta.numeroGuia} · ${alerta.texto}`}
        onClose={onClose}
        onSubmit={guardar}
        submitLabel="Atendido"
        saving={guardando}
        error={error}
        tamano="sm"
      >
        <div className="form-group">
          <label htmlFor="atender-nota">Nota</label>
          <textarea
            id="atender-nota"
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            rows={3}
            maxLength={500}
            placeholder="Ej: Llamé al custodio, estaba sin señal en la vía"
          />
          <span style={{ fontSize: '0.75rem', color: '#a0aec0' }}>Opcional. Queda anotada junto a la alerta en el recorrido del viaje.</span>
        </div>
      </FormModal>
    </div>
  );
}
