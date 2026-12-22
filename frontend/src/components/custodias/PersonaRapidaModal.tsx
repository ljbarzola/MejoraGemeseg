import { useEffect, useState } from 'react';
import FormModal, { type FaltaFormulario } from '../common/FormModal';
import { AlertTriangle } from 'lucide-react';
import { crearCargo, crearPersonaPadron, getCargos, getPersonaPadron } from '../../services/padron.service';
import { avisoCedula } from '../../utils/validacionDatos';
import { problemaTelefono } from '../../utils/validacionCliente';
import { mensajeDeError } from './ClienteSelect';
import { useTocados } from './useTocados';

/** Problema de la cédula o documento (lo que el servidor rechaza): vacío está bien; 10 números pasan por el dígito verificador. */
function problemaDocumento(valor: string): string | null {
  const v = valor.trim().replace(/\s+/g, '');
  if (!v) return null;
  if (!/^[A-Za-z0-9-]{5,20}$/.test(v)) return 'Usa de 5 a 20 letras o números, sin espacios ni signos.';
  if (/^\d{10}$/.test(v)) return avisoCedula(v);
  return null;
}

const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(new Date());

/**
 * «¿No existe? Créalo aquí» del viaje (2026-12-22): un alta RÁPIDA con lo mínimo (nombre, cédula y teléfono). La persona queda
 * creada en RRHH como custodio (cargo «Custodio» si existe en el catálogo, fecha de ingreso de hoy) para completarse después.
 * Usa el mismo servicio de altas del padrón que la ficha completa: no duplica ninguna regla.
 */
export default function PersonaRapidaModal({
  nombreInicial, esCustodio = true, cargoNombre = 'Custodio', onClose, onGuardado,
}: {
  /** Cargo con el que nace la persona: «Custodio» o «Chofer» (si no existe en el catálogo de RRHH, se crea). */
  cargoNombre?: string;
  /** Lo que la persona ya había escrito en el buscador. */
  nombreInicial: string;
  /** Desde Custodias nace como custodio; desde Operaciones, solo como personal de seguridad. */
  esCustodio?: boolean;
  onClose: () => void;
  onGuardado: (r: { nombre: string; id: number; cedula: string | null }) => void;
}) {
  const [nombre, setNombre] = useState(nombreInicial);
  const [cedula, setCedula] = useState('');
  const [telefono, setTelefono] = useState('');
  const [cargo, setCargo] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // La persona que ya tiene esa cédula (si el servidor la rechazó por repetida): se ofrece elegirla.
  const [existente, setExistente] = useState<{ id: number; nombre: string; cedula: string | null } | null>(null);
  const { tocar, visto, intentar } = useTocados();

  // Esta ventana se abre sobre el formulario del viaje: Escape cierra solo ésta.
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', alTeclear, true);
    return () => window.removeEventListener('keydown', alTeclear, true);
  }, []);

  // El cargo (Custodio o Chofer) del catálogo de RRHH, si existe y es de seguridad. «Chofer» se crea si falta; si no se puede, la persona nace sin cargo.
  useEffect(() => {
    const igual = (x: { nombre: string }) => x.nombre.trim().toLowerCase() === cargoNombre.toLowerCase();
    getCargos()
      .then(async (lista) => {
        const c = (Array.isArray(lista) ? lista : []).find((x) => x.activo && x.area === 'SEGURIDAD' && igual(x));
        if (c) { setCargo(c.nombre); return; }
        if (/^chofer$/i.test(cargoNombre)) {
          try { const nuevo = await crearCargo({ nombre: 'Chofer', area: 'SEGURIDAD' }); setCargo(nuevo?.nombre ?? 'Chofer'); } catch {
            // Si otro lo creó a la vez (ya existe), se vuelve a buscar; si no se puede, la persona nace sin cargo.
            const otra = await getCargos().catch(() => []);
            setCargo((Array.isArray(otra) ? otra : []).find((x) => /^chofer$/i.test(x.nombre.trim()))?.nombre ?? null);
          }
        } else setCargo(null);
      })
      .catch((err) => console.error(err));
  }, [cargoNombre]);

  const errDoc = problemaDocumento(cedula);
  const errTel = problemaTelefono(telefono);
  const faltan: FaltaFormulario[] = [
    ...(nombre.trim().length < 3 ? [{ id: 'persona-rapida-nombre', etiqueta: 'Apellidos y nombres' }] : []),
    ...(errDoc ? [{ id: 'persona-rapida-cedula', etiqueta: 'Cédula', tipo: 'revisar' as const }] : []),
    ...(errTel ? [{ id: 'persona-rapida-telefono', etiqueta: 'Teléfono', tipo: 'revisar' as const }] : []),
  ];

  async function guardar() {
    setError('');
    setExistente(null);
    if (faltan.length) return;
    setSaving(true);
    try {
      const r = await crearPersonaPadron({
        nombre: nombre.trim(),
        ...(cedula.trim() ? { cedula: cedula.trim().replace(/\s+/g, '') } : {}),
        ...(telefono.trim() ? { telefono: telefono.trim() } : {}),
        ...(cargo && esCustodio ? { cargo } : {}),
        fechaIngreso: hoy(),
        esCustodio,
      });
      onGuardado({ nombre: nombre.trim(), id: r.id, cedula: cedula.trim() ? cedula.trim().replace(/\s+/g, '').toUpperCase() : null });
    } catch (err) {
      console.error(err);
      const mensaje = mensajeDeError(err, 'No se pudo crear a la persona. Inténtalo de nuevo.');
      setError(mensaje);
      // Cédula repetida: se busca de quién es para ofrecer elegirla en vez de crearla otra vez.
      if (cedula.trim() && /ya existe una persona con esa c[eé]dula/i.test(mensaje)) {
        try {
          const p = await getPersonaPadron({ clave: cedula.trim().replace(/\s+/g, '').toUpperCase() });
          setExistente({ id: p.id, nombre: p.nombre, cedula: p.cedula ?? null });
        } catch (e2) { console.error(e2); setExistente(null); }
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal
      title="Nueva persona"
      descripcion="Solo lo necesario para armar el viaje. Queda en RRHH como custodio y allí se completa el resto de su ficha."
      onClose={onClose}
      onSubmit={guardar}
      submitLabel="Crear y elegir"
      saving={saving}
      error={existente ? '' : error}
      tamano="sm"
      faltan={faltan}
      onIrACampo={intentar}
      conCambios={nombre.trim() !== nombreInicial.trim() || !!cedula.trim() || !!telefono.trim()}
      alineado
    >
      <div className="form-group">
        {existente && (
          <div className="campo-aviso" role="status" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <AlertTriangle size={14} aria-hidden="true" />
            <span style={{ flex: '1 1 200px', minWidth: 0 }}>Esa cédula ya es de <strong>{existente.nombre}</strong>. ¿Elegirla a ella?</span>
            <button type="button" className="btn-secondary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => onGuardado({ nombre: existente.nombre, id: existente.id, cedula: existente.cedula })}>
              Elegir a esa persona
            </button>
          </div>
        )}
        <label htmlFor="persona-rapida-nombre">Apellidos y nombres *</label>
        <input id="persona-rapida-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={120} placeholder="Ej: Pérez Mora Juan Carlos" autoComplete="off" />
      </div>
      <div className="form-group">
        <label htmlFor="persona-rapida-cedula">Cédula</label>
        <input
          id="persona-rapida-cedula" value={cedula} onChange={(e) => setCedula(e.target.value)} onBlur={() => tocar('cedula')} maxLength={20}
          autoComplete="off" placeholder="Ej: 0912345675" className={errDoc && visto('cedula') ? 'input-error' : undefined}
        />
        {errDoc && visto('cedula')
          ? <span className="field-error" role="alert">{errDoc}</span>
          : <span style={{ fontSize: '0.78rem', color: '#718096' }}>Si aún no la tienes, déjala vacía: después puedes ponerla con «Poner cédula».</span>}
      </div>
      <div className="form-group">
        <label htmlFor="persona-rapida-telefono">Teléfono</label>
        <input
          id="persona-rapida-telefono" value={telefono} onChange={(e) => setTelefono(e.target.value)} onBlur={() => tocar('telefono')} maxLength={30}
          inputMode="tel" placeholder="Ej: 0991234567" className={errTel && visto('telefono') ? 'input-error' : undefined}
        />
        {errTel && visto('telefono') && <span className="field-error" role="alert">{errTel}</span>}
      </div>
    </FormModal>
  );
}
