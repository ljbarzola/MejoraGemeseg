import type { ProjectMember } from '../../types/task';

interface Props {
  members: ProjectMember[];
  responsables: number[];
  enCopia: number[];
  onChange: (valor: { responsables: number[]; enCopia: number[] }) => void;
  /** Texto cuando no hay a quién elegir. */
  vacio?: string;
  /** Solo lectura: se muestran únicamente quienes ya están en la tarea y no se pueden cambiar. */
  soloLectura?: boolean;
}

/**
 * Los dos papeles de una tarea. «Responsables»: quienes deben hacerla (uno o varios). «En copia»: solo
 * están al tanto, como el CC de un correo (reciben avisos y pueden comentar). Una persona tiene un solo
 * papel: al ponerla en uno sale del otro. Lo usan «Tarea nueva» y la ventana de tarea.
 */
export default function PersonasTarea({ members, responsables, enCopia, onChange, vacio, soloLectura }: Props) {
  const alternar = (rol: 'responsables' | 'enCopia', userId: number) => {
    const lista = rol === 'responsables' ? responsables : enCopia;
    const otra = rol === 'responsables' ? enCopia : responsables;
    const nueva = lista.includes(userId) ? lista.filter((id) => id !== userId) : [...lista, userId];
    const otraNueva = otra.filter((id) => id !== userId);
    onChange(
      rol === 'responsables'
        ? { responsables: nueva, enCopia: otraNueva }
        : { responsables: otraNueva, enCopia: nueva },
    );
  };

  const bloque = (rol: 'responsables' | 'enCopia', titulo: string, ayuda: string, seleccion: number[]) => {
    const visibles = soloLectura ? members.filter((m) => seleccion.includes(m.user.id)) : members;
    return (
      <div className="form-group">
        <label>{titulo}</label>
        <p className="personas-tarea-ayuda">{ayuda}</p>
        <div className="assignee-chips">
          {visibles.length === 0 ? (
            <span className="assignee-empty">
              {soloLectura ? 'Nadie' : vacio ?? 'No hay personas disponibles'}
            </span>
          ) : (
            visibles.map((m) => (
              <button
                key={m.user.id}
                type="button"
                className={`assignee-chip ${seleccion.includes(m.user.id) ? 'assignee-chip-active' : ''}`}
                onClick={() => alternar(rol, m.user.id)}
                disabled={soloLectura}
                style={soloLectura ? { opacity: 1, cursor: 'default' } : undefined}
              >
                <span className="assignee-chip-avatar">{m.user.fullName.charAt(0)}</span>
                {m.user.fullName}
              </button>
            ))
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      {bloque('responsables', 'Responsables', 'Quienes deben hacer la tarea (uno o varios).', responsables)}
      {bloque('enCopia', 'En copia', 'Solo están al tanto, como el CC de un correo: reciben avisos y pueden comentar.', enCopia)}
    </>
  );
}
