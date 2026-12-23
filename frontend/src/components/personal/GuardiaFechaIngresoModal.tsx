import { useState } from 'react';
import FormModal from '../common/FormModal';
import DateInput from '../common/DateInput';
import { mensajeDeError } from '../custodias/ClienteSelect';
import { setFechaIngresoGuardia } from '../../services/entidades.service';

/** Hoy en Ecuador (UTC-5) como AAAA-MM-DD: la fecha de ingreso no puede ser posterior. */

/**
 * «Editar fecha de ingreso» (Operaciones): corrige SOLO el día en que entró el guardia. El estado (activo o fuera)
 * lo marca RRHH al registrar la salida, así que aquí solo se muestra. El valor queda en la ficha personal, que RRHH
 * también ve.
 */
export default function GuardiaFechaIngresoModal({
  nombre, cedula, fechaActual, fuera, onClose, onGuardado,
}: {
  nombre: string;
  cedula: string;
  fechaActual: string | null;
  fuera: boolean;
  onClose: () => void;
  onGuardado: (fechaIngreso: string) => void;
}) {
  const [fecha, setFecha] = useState(fechaActual ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Obligatoria: el botón queda apagado mientras esté vacía y «Falta: …» lleva hasta el campo.
  const faltan = fecha ? [] : [{ id: 'guardia-fecha-ingreso', etiqueta: 'Fecha de ingreso' }];

  async function guardar() {
    setError('');
    if (fecha > '2100-12-31') {
      setError('La fecha de ingreso no puede ser posterior a 2100.');
      return;
    }
    setSaving(true);
    try {
      const r = await setFechaIngresoGuardia(cedula, fecha);
      onGuardado(r.fechaIngreso ?? fecha);
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo guardar la fecha de ingreso. Inténtalo de nuevo.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal
      title={`Fecha de ingreso de ${nombre}`}
      descripcion="El día en que empezó a trabajar. Se guarda en su ficha personal, que RRHH también ve."
      onClose={onClose}
      onSubmit={guardar}
      submitLabel="Guardar fecha"
      saving={saving}
      error={error}
      tamano="sm"
      faltan={faltan}
      alineado
    >
      <div className="form-group">
        <label htmlFor="guardia-fecha-ingreso">Fecha de ingreso *</label>
        <DateInput id="guardia-fecha-ingreso" value={fecha} max="2100-12-31" min="1950-01-01" onChange={setFecha} />
      </div>
      <div className="form-group">
        <label>Estado</label>
        <div>
          <span className="status-badge" style={fuera ? { background: '#edf2f7', color: '#718096' } : { background: '#c6f6d5', color: '#276749' }}>
            {fuera ? 'Inactivo' : 'Activo'}
          </span>
        </div>
        <p style={{ margin: '6px 0 0', fontSize: '0.78rem', color: '#718096' }}>
          El estado lo cambia RRHH: la salida de un guardia pasa por su lista de verificación (IESS, SUT y demás), así que no se edita desde aquí.
        </p>
      </div>
    </FormModal>
  );
}
