import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { getMyTasks, updateTask } from '../../services/task.service';
import { getAllProjects } from '../../services/project.service';
import { getUser } from '../../services/auth.service';
import type { Task } from '../../types/task';
import { STATUS_LABELS, STATUS_COLORS, PRIORITY_LABELS, PRIORITY_COLORS, COMPLEJIDAD_MAX, COMPLEJIDAD_LABELS } from '../../types/task';
import TaskDetailModal from '../../components/tasks/TaskDetailModal';
import CreateTaskModal from '../../components/tasks/CreateTaskModal';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import { UserCheck, ChevronLeft, ChevronRight } from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import { normalizar } from '../../utils/columnFilters';

const COLUMNAS = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE', 'CANCELLED'] as const;
type Estado = (typeof COLUMNAS)[number];

const NEXT_STATUS: Record<string, string> = {
  TODO: 'IN_PROGRESS',
  IN_PROGRESS: 'IN_REVIEW',
  IN_REVIEW: 'DONE',
};

/** Para regresar una tarea a la columna anterior (las flechas del tablero). */
const PREV_STATUS: Record<string, string> = {
  IN_PROGRESS: 'TODO',
  IN_REVIEW: 'IN_PROGRESS',
  DONE: 'IN_REVIEW',
};

const PRIORIDADES = [
  { value: '', label: 'Todas las prioridades' },
  { value: 'URGENT', label: 'Urgente' },
  { value: 'HIGH', label: 'Alta' },
  { value: 'MEDIUM', label: 'Media' },
  { value: 'LOW', label: 'Baja' },
];

const fechaCorta = (valor: string | null) => (valor ? new Date(valor).toLocaleDateString('es-EC') : '');

/**
 * Tablero global: las MISMAS tareas de Inicio (las de mis proyectos + mis tareas «Sin proyecto»)
 * repartidas por estado. Se llega desde el botón «Ver tablero» de Inicio; no tiene entrada en el menú.
 */
export default function MiTableroPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { showToast } = useToast();
  const currentUser = getUser();

  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<{ id: number; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [tareaAbierta, setTareaAbierta] = useState<number | null>(null);
  const [creandoTarea, setCreandoTarea] = useState(false);

  const [busqueda, setBusqueda] = useState('');
  const [proyecto, setProyecto] = useState<number | 'none' | ''>('');
  const [prioridad, setPrioridad] = useState('');
  const [soloMias, setSoloMias] = useState(false);

  const cargar = () => {
    setLoading(true);
    getMyTasks()
      .then(setTasks)
      .catch(() => showToast('No se pudieron cargar tus tareas. Inténtalo de nuevo.', 'error'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    cargar();
    getAllProjects().then(setProjects).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  const filtradas = useMemo(() => {
    const q = normalizar(busqueda.trim());
    return tasks.filter((t) => {
      if (proyecto === 'none' && t.projectId != null) return false;
      if (typeof proyecto === 'number' && t.projectId !== proyecto) return false;
      if (prioridad && t.priority !== prioridad) return false;
      if (soloMias && !(t.assignees || []).some((a) => a.user.id === currentUser?.id)) return false;
      if (!q) return true;
      return [t.title, t.description ?? '', t.project?.name ?? '', ...(t.assignees || []).map((a) => a.user.fullName)]
        .some((texto) => normalizar(texto).includes(q));
    });
  }, [tasks, busqueda, proyecto, prioridad, soloMias, currentUser?.id]);

  const grupos = useMemo(() => {
    const g: Record<Estado, Task[]> = { TODO: [], IN_PROGRESS: [], IN_REVIEW: [], DONE: [], CANCELLED: [] };
    for (const t of filtradas) {
      g[t.status as Estado]?.push(t);
    }
    return g;
  }, [filtradas]);

  const hayFiltros = !!busqueda.trim() || proyecto !== '' || !!prioridad || soloMias;
  const limpiarFiltros = () => {
    setBusqueda('');
    setProyecto('');
    setPrioridad('');
    setSoloMias(false);
  };

  const mover = async (task: Task, nuevo: string) => {
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status: nuevo as Task['status'] } : t)));
    try {
      await updateTask(task.id, { status: nuevo });
    } catch {
      setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status: task.status } : t)));
      showToast('No se pudo mover la tarea. Puede que solo tengas permiso de lectura en ese proyecto.', 'error');
    }
  };

  return (
    <div className="page-container">
      <button className="btn-back" onClick={() => navigate('/dashboard')}>
        &larr; Volver a Inicio
      </button>

      <div className="page-header-row">
        <div>
          <p className="page-eyebrow">TAREAS</p>
          <h1>Tablero global</h1>
          <p className="page-title-help">Las mismas tareas de Inicio, ordenadas por estado.</p>
        </div>
        <button className="auth-btn" onClick={() => setCreandoTarea(true)}>
          + Nueva tarea
        </button>
      </div>

      <div className="filter-bar">
        <div className="filter-bar-fields">
          <label className="tabla-buscador">
            <span className="visually-hidden">Buscar tareas en el tablero</span>
            <input
              type="search"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por tarea, proyecto o persona…"
              style={{ paddingLeft: 14 }}
            />
          </label>

          <select
            className="filter-select"
            aria-label="Filtrar por proyecto"
            value={proyecto}
            onChange={(e) => setProyecto(e.target.value === 'none' ? 'none' : e.target.value ? Number(e.target.value) : '')}
          >
            <option value="">Todos los proyectos</option>
            <option value="none">Sin proyecto</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>

          <select
            className="filter-select"
            aria-label="Filtrar por prioridad"
            value={prioridad}
            onChange={(e) => setPrioridad(e.target.value)}
          >
            {PRIORIDADES.map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </select>

          <button
            type="button"
            className={`filter-btn ${soloMias ? 'active' : ''}`}
            aria-pressed={soloMias}
            onClick={() => setSoloMias((v) => !v)}
          >
            <UserCheck size={15} /> Asignadas a mí
          </button>
        </div>

        <div className="filter-bar-actions">
          <ClearFiltersButton onClear={limpiarFiltros} disabled={!hayFiltros} />
        </div>
      </div>

      {loading ? (
        <div className="loading-state">Cargando tablero...</div>
      ) : (
        <div className="kanban-board kanban-board--global">
          {COLUMNAS.map((col) => (
            <div key={col} className="kanban-column">
              <div className="kanban-column-header" style={{ borderBottomColor: STATUS_COLORS[col] }}>
                <span className="kanban-column-title">{STATUS_LABELS[col]}</span>
                <span className="kanban-column-count">{grupos[col].length}</span>
              </div>
              <div className="kanban-cards">
                {grupos[col].map((task) => (
                  <div key={task.id} className="kanban-card" onClick={() => setTareaAbierta(task.id)}>
                    <div className="kanban-card-header">
                      <span className="kanban-priority" style={{ backgroundColor: PRIORITY_COLORS[task.priority] }}>
                        {PRIORITY_LABELS[task.priority]}
                      </span>
                      {task.endDate && <span className="kanban-due">{fechaCorta(task.endDate)}</span>}
                    </div>
                    <h4 className="kanban-card-title">{task.title}</h4>
                    {task.project?.name && <p className="kanban-card-proyecto">{task.project.name}</p>}
                    {task.description && <p className="kanban-card-desc">{task.description}</p>}
                    <div className="kanban-card-footer">
                      <span className="kanban-card-personas">
                        {task.assignees.length > 0 ? (
                          <span className="kanban-assignees">
                            {task.assignees.slice(0, 3).map((a) => (
                              <span key={a.user.id} className="kanban-assignee" title={a.user.fullName}>
                                <span className="kanban-avatar">{a.user.fullName.charAt(0)}</span>
                              </span>
                            ))}
                            {task.assignees.length > 3 && (
                              <span className="kanban-asignados-mas">+{task.assignees.length - 3}</span>
                            )}
                          </span>
                        ) : (
                          <span className="kanban-unassigned">Sin asignar</span>
                        )}
                        {task.complexity && (
                          <span className="kanban-complejidad" title={`Complejidad ${task.complexity} de ${COMPLEJIDAD_MAX} · ${COMPLEJIDAD_LABELS[task.complexity]}`}>
                            C{task.complexity}
                          </span>
                        )}
                      </span>
                      {(PREV_STATUS[task.status] || NEXT_STATUS[task.status]) && (
                        <span className="kanban-card-acciones">
                          {PREV_STATUS[task.status] && (
                            <button
                              className="kanban-advance-btn kanban-back-btn"
                              title={`Mover a ${STATUS_LABELS[PREV_STATUS[task.status]]}`}
                              aria-label={`Mover «${task.title}» a ${STATUS_LABELS[PREV_STATUS[task.status]]}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                mover(task, PREV_STATUS[task.status]);
                              }}
                            >
                              <ChevronLeft size={16} aria-hidden />
                            </button>
                          )}
                          {NEXT_STATUS[task.status] && (
                            <button
                              className="kanban-advance-btn"
                              title={`Mover a ${STATUS_LABELS[NEXT_STATUS[task.status]]}`}
                              aria-label={`Mover «${task.title}» a ${STATUS_LABELS[NEXT_STATUS[task.status]]}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                mover(task, NEXT_STATUS[task.status]);
                              }}
                            >
                              <ChevronRight size={16} aria-hidden />
                            </button>
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
                {grupos[col].length === 0 && <div className="kanban-empty">Sin tareas</div>}
              </div>
            </div>
          ))}
        </div>
      )}

      {tareaAbierta !== null && (
        <TaskDetailModal taskId={tareaAbierta} onClose={() => setTareaAbierta(null)} onChanged={cargar} />
      )}
      {creandoTarea && (
        <CreateTaskModal onClose={() => setCreandoTarea(false)} onCreated={cargar} />
      )}
    </div>
  );
}
