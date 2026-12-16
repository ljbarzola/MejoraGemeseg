import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import PersonaPadronModal, { type InicialPersona } from './PersonaPadronModal';
import { getPersonaPadron, type PersonaPadron } from '../../../services/padron.service';
import { mensajeDeError } from '../../custodias/ClienteSelect';

export interface PersonaFichaModalProps {
  /** Id de la persona en el padrón. Con este o con `clave` la ventana se abre sola, desde cualquier pantalla. */
  id?: number;
  /** Clave con la que RRHH la conoce: la cédula o la interna «ID-…» (la misma que usan ficha, documentos y movimientos). */
  clave?: string;
  /** Si ya se tiene la fila del padrón (p. ej. en Guardias) se pasa y no se vuelve a pedir. Sin `id`, `clave` ni `persona` abre el alta («Nueva persona»). */
  persona?: PersonaPadron | null;
  onClose: () => void;
  /** Se llama tras guardar (alta o edición); sirve para recargar la lista desde la que se abrió. */
  onGuardado?: (r: { nombre: string; edicion: boolean; id?: number; cedula?: string | null }) => void;
  /** Alta: marca «Es custodio» desde el inicio (Custodias → «Nueva persona»). Se puede desmarcar. */
  esCustodioInicial?: boolean;
  /** Se llamó a poner o quitar un puesto desde la ficha (se guarda al momento): sirve para recargar la lista desde la que se abrió. */
  onPuestosCambiados?: () => void;
  /** Alta con datos ya llenos (aviso de datos pendientes). Se ignora si se abre una persona que ya existe. */
  inicial?: InicialPersona | null;
}

/**
 * Ficha de una persona del padrón (2026-12-10): UNA sola ventana para «Nueva persona» y para editar su ficha, con dos bloques,
 * Datos personales y Datos laborales, precargados con lo que ya hay (padrón + ficha de RRHH). Sustituye a la antigua «Ficha
 * personal» y a «Editar datos»: se guardan los mismos datos de siempre, solo cambió la pantalla.
 * Se abre con solo el id o la clave: `<PersonaFichaModal clave="0912345678" onClose={…} />`.
 */
export default function PersonaFichaModal({ id, clave, persona, onClose, onGuardado, esCustodioInicial, onPuestosCambiados, inicial }: PersonaFichaModalProps) {
  const [cargada, setCargada] = useState<PersonaPadron | null>(persona ?? null);
  const [error, setError] = useState('');
  const [intento, setIntento] = useState(0);
  const hayQuePedir = !persona && (id !== undefined || !!clave);

  useEffect(() => {
    if (persona) { setCargada(persona); return; }
    if (!hayQuePedir) return;
    let vivo = true;
    setError('');
    getPersonaPadron(id !== undefined ? { id } : { clave })
      .then((p) => vivo && setCargada(p))
      .catch((err) => vivo && setError(mensajeDeError(err, 'No se pudo abrir la ficha de la persona. Inténtalo de nuevo.')));
    return () => { vivo = false; };
  }, [id, clave, persona, hayQuePedir, intento]);

  if (hayQuePedir && !cargada) {
    return (
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal modal-ventas-sm" onClick={(e) => e.stopPropagation()}>
          <div className="modal-header">
            <h3>Ficha de la persona</h3>
            <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
          </div>
          <div className="modal-body">
            {error ? <div className="form-error">{error}</div> : <div className="loading-state">Cargando ficha...</div>}
          </div>
          <div className="modal-actions">
            <button className="btn-secondary" onClick={onClose}>Cerrar</button>
            {error && <button className="auth-btn" onClick={() => setIntento((n) => n + 1)}>Reintentar</button>}
          </div>
        </div>
      </div>
    );
  }
  return <PersonaPadronModal persona={cargada} onClose={onClose} onGuardado={(r) => onGuardado?.(r)} esCustodioInicial={esCustodioInicial} onPuestosCambiados={onPuestosCambiados} inicial={inicial} />;
}
