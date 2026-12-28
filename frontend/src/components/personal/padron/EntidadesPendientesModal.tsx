import { Check, Plus } from 'lucide-react';
import FormModal from '../../common/FormModal';

export interface EntidadPendiente {
  clave: string;
  /** Nombre como venía en el archivo. */
  nombre: string;
  /** Filas (marcadas para cargar) que traían esa entidad. */
  filas: number[];
  personas: number;
  creada: boolean;
}

const cuantas = (n: number) => `${n} ${n === 1 ? 'persona' : 'personas'}`;

/** Aviso antes de cargar: hay personas cuya entidad no existe en el sistema, con la opción de crearla ahí mismo. */
export default function EntidadesPendientesModal({ entidades, aCargar, onCrear, onCargar, onClose }: {
  entidades: EntidadPendiente[];
  aCargar: number;
  /** Sin permiso para crear entidades no llega, y no hay botones. */
  onCrear?: (nombre: string) => void;
  onCargar: () => void;
  onClose: () => void;
}) {
  const sinEntidad = entidades.reduce((s, e) => s + (e.creada ? 0 : e.personas), 0);
  return (
    <FormModal
      title={sinEntidad ? 'Hay entidades que no existen' : 'Entidades listas'}
      tamano="sm"
      onClose={onClose}
      onSubmit={onCargar}
      cancelarTexto="Volver"
      submitLabel={sinEntidad ? 'Cargar igual' : `Cargar ${cuantas(aCargar)}`}
    >
      <p className="imp-pendientes-texto" role="status">
        {sinEntidad
          ? `La entidad de ${cuantas(sinEntidad)} no existe en el sistema: se guardará solo como nota en su ficha.`
          : 'Todas las entidades ya existen en el sistema.'}
      </p>
      <ul className="imp-pendientes">
        {entidades.map((e) => (
          <li key={e.clave} className={e.creada ? 'creada' : ''}>
            <span><b>{e.nombre}</b><small>{cuantas(e.personas)}</small></span>
            {e.creada
              ? <span className="imp-pendientes-lista"><Check size={14} aria-hidden /> Creada</span>
              : onCrear && (
                <button type="button" className="btn-secondary" onClick={() => onCrear(e.nombre)} aria-label={`Crear entidad ${e.nombre}`}>
                  <Plus size={13} aria-hidden /> Crear entidad
                </button>
              )}
          </li>
        ))}
      </ul>
    </FormModal>
  );
}
