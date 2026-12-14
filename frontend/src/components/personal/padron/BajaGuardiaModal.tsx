import { useEffect, useState } from 'react';
import FormModal from '../../common/FormModal';
import DateInput from '../../common/DateInput';
import { mensajeError } from '../../../utils/entregasCp';
import { getMotivosSalidaListado } from '../../../services/guardiasListado.service';
import type { MotivoSalida } from '../../../services/padron.service';

const hoyIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export interface DatosBaja {
  fecha: string;
  motivoId: number;
  notas?: string;
}

/**
 * Ventana para dar de baja a una persona del padrón (2026-12-09): fecha real de salida (hoy por defecto, nunca futura),
 * motivo de la lista editable de RRHH (solo los activos) y una nota opcional. Quien la abre decide qué endpoint llamar
 * con `onGuardar`; si falla, lanza el error y la ventana lo muestra dentro (arriba, traído a la vista).
 */
export default function BajaGuardiaModal({ nombre, onClose, onGuardar }: { nombre: string; onClose: () => void; onGuardar: (datos: DatosBaja) => Promise<void> }) {
  const [motivos, setMotivos] = useState<MotivoSalida[] | null>(null);
  const [fecha, setFecha] = useState(hoyIso);
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [motivoId, setMotivoId] = useState('');
  const [notas, setNotas] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const hoy = hoyIso();

  useEffect(() => {
    getMotivosSalidaListado()
      .then((m) => setMotivos(m.filter((x) => x.activo)))
      .catch((err) => { setMotivos([]); setError(mensajeError(err, 'No se pudieron cargar los motivos de salida.')); });
  }, []);

  const faltan = [
    ...(!fecha ? [{ id: 'baja-fecha', etiqueta: 'Fecha de salida' }] : fechaInvalida || fecha > hoy ? [{ id: 'baja-fecha', etiqueta: 'Fecha de salida (no puede ser futura)', tipo: 'revisar' as const }] : []),
    ...(!motivoId ? [{ id: 'baja-motivo', etiqueta: 'Motivo' }] : []),
  ];

  const guardar = async () => {
    setGuardando(true);
    setError('');
    try {
      await onGuardar({ fecha, motivoId: Number(motivoId), notas: notas.trim() || undefined });
    } catch (err) {
      setError(mensajeError(err, 'No se pudo dar de baja. Inténtalo de nuevo.'));
      setGuardando(false);
    }
  };

  return (
    <FormModal
      title="Dar de baja"
      descripcion={`Registra la salida de ${nombre}. Ya no saldrá al elegir personal y no podrá entrar a la app; sus registros anteriores se conservan y se puede reactivar. Se abre su trámite de salida en RRHH (el mismo que si lo diera de baja RRHH).`}
      onClose={onClose}
      onSubmit={() => void guardar()}
      submitLabel="Dar de baja"
      saving={guardando}
      error={error}
      ancho={520}
      faltan={faltan}
      alineado
    >
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="baja-fecha">Fecha de salida *</label>
          <DateInput id="baja-fecha" value={fecha} max={hoy} onChange={setFecha} onInvalidoChange={setFechaInvalida} />
          <small style={{ color: '#718096' }}>El último día que trabajó.</small>
        </div>
        <div className="form-group">
          <label htmlFor="baja-motivo">Motivo *</label>
          <select id="baja-motivo" value={motivoId} onChange={(e) => setMotivoId(e.target.value)} disabled={!motivos}>
            <option value="">{motivos ? 'Elige un motivo' : 'Cargando…'}</option>
            {(motivos ?? []).map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
          </select>
        </div>
      </div>
      <div className="form-group">
        <label htmlFor="baja-notas">Nota (opcional)</label>
        <textarea id="baja-notas" rows={2} value={notas} maxLength={300} placeholder="Ej: terminó el contrato del puesto" onChange={(e) => setNotas(e.target.value)} />
      </div>
    </FormModal>
  );
}
