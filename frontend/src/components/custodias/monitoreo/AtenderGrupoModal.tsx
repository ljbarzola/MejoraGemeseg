import { useState } from 'react';
import FormModal from '../../common/FormModal';
import { atenderAlertaMonitoreo } from '../../../services/monitoreo.store';
import { mensajeDeError } from '../ClienteSelect';
import type { GrupoAlerta } from './agruparAlertas';
import '../../../styles/custodiaMonitoreo.css';

/**
 * «Atendido» de una fila de alarma, que puede juntar varios reavisos de la misma marcación perdida: la misma nota
 * se anota en todos. Igual que `AtenderAlertaModal` (va dentro de `.monitoreo-capa-modal`, por encima de la alarma).
 */
export default function AtenderGrupoModal({ grupo, onClose }: { grupo: GrupoAlerta; onClose: () => void }) {
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const { principal, cantidad } = grupo;

  async function guardar() {
    setError('');
    setGuardando(true);
    try {
      // Una por una: cada lectura quita la alerta de la lista al instante y, si una falla, las que faltan siguen abiertas.
      for (const a of grupo.alertas) await atenderAlertaMonitoreo(a.id, nota);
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
        descripcion={`${principal.numeroGuia} · ${principal.texto}${cantidad > 1 ? ` (${cantidad} avisos de la misma marcación)` : ''}`}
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
