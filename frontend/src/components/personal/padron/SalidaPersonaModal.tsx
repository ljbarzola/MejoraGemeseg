import { useEffect, useState } from 'react';
import FormModal, { type FaltaFormulario } from '../../common/FormModal';
import DateInput from '../../common/DateInput';
import { mensajeDeError } from '../../custodias/ClienteSelect';
import { getMotivosSalida, registrarSalidaPadron, type MotivoSalida } from '../../../services/padron.service';
import { hoyEcuador } from './fechas';

/**
 * «Registrar salida» con la fecha REAL en que dejó de trabajar (puede ser anterior, nunca futura) y el motivo del
 * catálogo. Junto a cada motivo se aclara si cuenta para la rotación. Al confirmar el servidor abre además el
 * movimiento de salida (la lista de sistemas por dar de baja); `onRegistrada` recibe su id para abrirlo.
 */
export default function SalidaPersonaModal({
  persona, onClose, onRegistrada,
}: {
  persona: { id: number; nombre: string; fechaIngreso: string | null };
  onClose: () => void;
  onRegistrada: (r: { movimientoId: number }) => void;
}) {
  const hoy = hoyEcuador();
  const [fecha, setFecha] = useState(hoy);
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [motivoId, setMotivoId] = useState<number | ''>('');
  const [notas, setNotas] = useState('');
  const [motivos, setMotivos] = useState<MotivoSalida[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getMotivosSalida()
      .then((m) => setMotivos((Array.isArray(m) ? m : []).filter((x) => x.activo)))
      .catch(() => setError('No se pudo cargar la lista de motivos. Cierra la ventana e inténtalo de nuevo.'))
      .finally(() => setCargando(false));
  }, []);

  const faltan: FaltaFormulario[] = [];
  if (fechaInvalida) faltan.push({ id: 'salida-fecha', etiqueta: 'Fecha de salida', tipo: 'revisar' });
  else if (!fecha) faltan.push({ id: 'salida-fecha', etiqueta: 'Fecha de salida' });
  if (!motivoId) faltan.push({ id: 'salida-motivo', etiqueta: 'Motivo' });

  async function guardar() {
    setError('');
    if (fecha > hoy) { setError('La fecha de salida no puede ser futura.'); return; }
    if (persona.fechaIngreso && fecha < persona.fechaIngreso.slice(0, 10)) {
      setError('La fecha de salida no puede ser anterior a su fecha de ingreso.');
      return;
    }
    if (!motivoId) return;
    setSaving(true);
    try {
      const r = await registrarSalidaPadron(persona.id, { fecha, motivoId: Number(motivoId), ...(notas.trim() ? { notas: notas.trim() } : {}) });
      onRegistrada({ movimientoId: r.movimientoId });
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo registrar la salida. Inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal
      title={`Registrar salida de ${persona.nombre}`}
      descripcion="Indica el día en que dejó de trabajar y por qué. Después se abre la lista de sistemas (IsyPlus, IESS, SUT…) donde hay que quitar su acceso."
      onClose={onClose}
      onSubmit={guardar}
      submitLabel="Registrar salida"
      saving={saving}
      error={error}
      tamano="sm"
      faltan={faltan}
      alineado
    >
      <div className="form-group">
        <label htmlFor="salida-fecha">Fecha de salida *</label>
        <DateInput id="salida-fecha" value={fecha} onChange={setFecha} max={hoy} min="1950-01-01" onInvalidoChange={setFechaInvalida} />
        <p style={{ margin: '6px 0 0', fontSize: '0.78rem', color: '#718096' }}>Por defecto es hoy; puede ser un día anterior, no uno futuro.</p>
      </div>
      <div className="form-group">
        <label htmlFor="salida-motivo">Motivo *</label>
        <select id="salida-motivo" value={motivoId} onChange={(e) => setMotivoId(e.target.value ? Number(e.target.value) : '')} disabled={cargando}>
          <option value="">{cargando ? 'Cargando motivos…' : 'Selecciona un motivo…'}</option>
          {motivos.map((m) => (
            <option key={m.id} value={m.id}>{m.nombre} ({m.cuentaRotacion ? 'cuenta para la rotación' : 'no cuenta para la rotación'})</option>
          ))}
        </select>
      </div>
      <div className="form-group">
        <label htmlFor="salida-notas">Nota</label>
        <textarea id="salida-notas" rows={3} value={notas} maxLength={500} onChange={(e) => setNotas(e.target.value)} placeholder="Opcional" />
      </div>
    </FormModal>
  );
}
