import { useEffect, useState } from 'react';
import { ponerCedulaPersona } from '../../services/custodia.service';
import FormModal, { type FaltaFormulario } from '../common/FormModal';
import AvisoCampo from './AvisoCampo';
import { avisoCedula } from '../../utils/validacionDatos';

/** Aviso en vivo bajo el campo; `null` cuando el documento ya es válido o todavía no se escribió nada. */
function problemaDelDocumento(doc: string): string | null {
  if (!doc) return null;
  if (/^(ID|TEMP|SC)-/i.test(doc)) return 'No puede empezar con «ID-», «TEMP-» ni «SC-»: son claves internas, no un documento.';
  if (doc.length < 5) return `Faltan ${5 - doc.length} ${5 - doc.length === 1 ? 'carácter' : 'caracteres'}: debe tener al menos 5.`;
  return null;
}

/**
 * «Poner cédula» (2026-12-02): completa el documento de una persona que aparece «Sin cédula», sin pedirle a RRHH.
 * El servidor lo cambia en su ficha, en los horarios y en los viajes donde figura sin documento, y avisa si esa
 * cédula ya es de otra persona. Se abre desde el selector de personal y desde Guardias de Operaciones.
 */
export default function PonerCedulaModal({
  nombre,
  claveActual,
  onClose,
  onGuardada,
}: {
  /** Nombre tal como sale en la lista (así el servidor encuentra a la persona). */
  nombre: string;
  /** Clave interna de la persona si la pantalla la conoce (Guardias); el selector del viaje no la recibe. */
  claveActual?: string;
  onClose: () => void;
  onGuardada: (persona: { name: string; cedula: string; nombreAnterior: string }) => void;
}) {
  const [cedula, setCedula] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Esta ventana puede abrirse sobre otra ventana (el formulario del viaje): Escape cierra solo ésta.
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      if (!saving) onClose();
    };
    window.addEventListener('keydown', alTeclear, true);
    return () => window.removeEventListener('keydown', alTeclear, true);
  }, [onClose, saving]);

  const problema = problemaDelDocumento(cedula);

  // El botón queda desactivado hasta que haya un documento posible; lo que falta se lista al lado.
  const faltan: FaltaFormulario[] = !cedula
    ? [{ id: 'poner-cedula-input', etiqueta: 'Cédula o documento' }]
    : problema ? [{ id: 'poner-cedula-input', etiqueta: 'Cédula o documento', tipo: 'revisar' }] : [];

  async function guardar() {
    setError('');
    if (faltan.length) return;
    setSaving(true);
    try {
      const persona = await ponerCedulaPersona({ nombre, cedula, ...(claveActual ? { claveActual } : {}) });
      onGuardada({ name: persona.name, cedula: persona.cedula, nombreAnterior: nombre });
    } catch (err: any) {
      const m = err.response?.data?.message;
      setError(typeof m === 'string' ? m : Array.isArray(m) ? m.join(' ') : 'No se pudo guardar la cédula. Inténtalo de nuevo.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal
      title="Poner cédula"
      descripcion="Se guarda en la ficha de la persona, en los horarios y en los viajes donde aparece sin cédula."
      onClose={onClose}
      onSubmit={guardar}
      submitLabel="Guardar cédula"
      saving={saving}
      error={error}
      tamano="sm"
      faltan={faltan}
      alineado
    >
      <div className="form-group">
        <label>Persona</label>
        <div style={{ fontWeight: 700, color: '#100F31', fontSize: '0.92rem' }}>{nombre}</div>
      </div>
      <div className="form-group">
        <label htmlFor="poner-cedula-input">Cédula o documento *</label>
        <input
          id="poner-cedula-input"
          value={cedula}
          // Cédula, pasaporte u otro documento: letras, números y guion, en mayúsculas.
          onChange={(e) => setCedula(e.target.value.replace(/[^A-Za-z0-9-]/g, '').slice(0, 20).toUpperCase())}
          placeholder="Ej: 0912345678"
          maxLength={20}
          autoComplete="off"
          aria-invalid={!!problema}
          aria-describedby="poner-cedula-ayuda"
        />
        <span
          id="poner-cedula-ayuda"
          style={{ fontSize: '0.75rem', color: problema ? '#c53030' : cedula ? '#276749' : '#a0aec0' }}
        >
          {problema ?? (cedula ? 'Documento válido.' : 'Cédula, pasaporte u otro documento: entre 5 y 20 letras o números, sin espacios.')}
        </span>
        {!problema && <AvisoCampo aviso={avisoCedula(cedula)} />}
      </div>
    </FormModal>
  );
}
