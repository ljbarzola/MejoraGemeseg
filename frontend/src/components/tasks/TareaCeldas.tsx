import type { TaskAssignee, PapelEnTarea } from '../../types/task';
import { PAPEL_LABELS } from '../../types/task';

/** Personas en una celda de tabla: la primera con avatar y nombre, y «+N» (con todos los nombres al pasar el mouse). */
export function CeldaPersonas({ personas, vacio = '—' }: { personas: { id: number; fullName: string }[] | TaskAssignee[]; vacio?: string }) {
  if (personas.length === 0) return <span className="persona-celda-vacia">{vacio}</span>;
  const [primera, ...resto] = personas;
  return (
    <span className="persona-celda" title={personas.map((p) => p.fullName).join(', ')}>
      <span className="kanban-avatar">{primera.fullName.charAt(0)}</span>
      <span className="persona-celda-nombre">{primera.fullName}</span>
      {resto.length > 0 && <span className="persona-celda-mas">+{resto.length}</span>}
    </span>
  );
}

/** Avance 0-100 con su barrita; «—» si todavía nadie lo reportó. */
export function CeldaAvance({ progress }: { progress?: number | null }) {
  if (progress == null) return <span className="complejidad-sin">—</span>;
  return (
    <span className="avance-celda" title={`Avance: ${progress} %`}>
      <span className="avance-barra" aria-hidden>
        <span style={{ width: `${progress}%` }} />
      </span>
      <span className="avance-numero">{progress} %</span>
    </span>
  );
}

/** «Mi papel»: una píldora por cada calidad en que la persona participa en la tarea. */
export function CeldaPapeles({ papeles }: { papeles: PapelEnTarea[] }) {
  if (papeles.length === 0) return <span className="persona-celda-vacia">—</span>;
  return (
    <span className="papel-pildoras">
      {papeles.map((p) => (
        <span key={p} className={`papel-pildora papel-pildora--${p.toLowerCase()}`}>{PAPEL_LABELS[p]}</span>
      ))}
    </span>
  );
}
