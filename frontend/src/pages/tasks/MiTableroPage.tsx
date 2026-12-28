import { useEffect, useMemo, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { getMyTasks, updateTask } from '../../services/task.service';
import { getAllProjects } from '../../services/project.service';
import { getUser } from '../../services/auth.service';
import type { Task } from '../../types/task';
import { responsablesDe, personasDeTarea } from '../../types/task';
import { STATUS_LABELS, STATUS_COLORS, PRIORITY_LABELS, PRIORITY_COLORS } from '../../types/task';
import TaskDetailModal from '../../components/tasks/TaskDetailModal';
import CreateTaskModal from '../../components/tasks/CreateTaskModal';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import PageHeader from '../../components/common/PageHeader';
import {
  UserCheck,
  ChevronLeft,
  ChevronRight,
  Bot,
  Plus,
} from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import { normalizar } from '../../utils/columnFilters';
import './MiTableroPage.css';

const COLUMNAS = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'] as const;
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

/** Orden dentro de una columna: lo más importante arriba. */
const PESO_PRIORIDAD: Record<string, number> = { URGENT: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };

/** «Completado» solo muestra por defecto lo cerrado en esta ventana de días. */
const DIAS_COMPLETADO = 7;
const MS_DIA = 24 * 60 * 60 * 1000;

const fechaCorta = (valor: string) =>
  new Date(valor).toLocaleDateString('es-EC', { day: '2-digit', month: '2-digit' });

/**
 * Tablero global: las MISMAS tareas de Inicio (las de mis proyectos + mis tareas «Sin proyecto»)
 * repartidas por estado. Se llega desde el botón «Ver tablero» de Inicio; no tiene entrada en el menú
 * (por eso lleva «Volver» en el encabezado).
 */
export default function MiTableroPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { showToast } = useToast();
  const currentUser = getUser();

  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<{ id: number; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [tareaAbierta, setTareaAbierta] = useState<{ id: number; probar: boolean } | null>(null);
  const [creandoTarea, setCreandoTarea] = useState(false);

  const [busqueda, setBusqueda] = useState('');
  const [proyecto, setProyecto] = useState<number | 'none' | ''>('');
  const [prioridad, setPrioridad] = useState('');
  const [soloMias, setSoloMias] = useState(false);
  const [verTodasHechas, setVerTodasHechas] = useState(false);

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

  const esMia = (t: Task) => responsablesDe(t).some((a) => a.user.id === currentUser?.id);

  const filtradas = useMemo(() => {
    const q = normalizar(busqueda.trim());
    return tasks.filter((t) => {
      if (proyecto === 'none' && t.projectId != null) return false;
      if (typeof proyecto === 'number' && t.projectId !== proyecto) return false;
      if (prioridad && t.priority !== prioridad) return false;
      if (soloMias && !esMia(t)) return false;
      if (!q) return true;
      return [t.title, t.description ?? '', t.project?.name ?? '', ...(t.assignees || []).map((a) => a.user.fullName)]
        .some((texto) => normalizar(texto).includes(q));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, busqueda, proyecto, prioridad, soloMias, currentUser?.id]);

  const grupos = useMemo(() => {
    const g: Record<Estado, Task[]> = { TODO: [], IN_PROGRESS: [], IN_REVIEW: [], DONE: [] };
    for (const t of filtradas) {
      g[t.status as Estado]?.push(t);
    }
    const peso = (t: Task) => PESO_PRIORIDAD[t.priority] ?? 0;
    for (const col of ['TODO', 'IN_PROGRESS', 'IN_REVIEW'] as const) {
      g[col].sort((a, b) => peso(b) - peso(a) || +new Date(b.createdAt) - +new Date(a.createdAt));
    }
    g.DONE.sort((a, b) => +new Date(b.updatedAt ?? b.createdAt) - +new Date(a.updatedAt ?? a.createdAt));
    return g;
  }, [filtradas]);

  const hechasRecientes = useMemo(() => {
    const desde = Date.now() - DIAS_COMPLETADO * MS_DIA;
    return grupos.DONE.filter((t) => +new Date(t.updatedAt ?? t.createdAt) >= desde);
  }, [grupos.DONE]);
  const hechasVisibles = verTodasHechas ? grupos.DONE : hechasRecientes;
  const hechasOcultas = grupos.DONE.length - hechasRecientes.length;

  const hayFiltros = !!busqueda.trim() || proyecto !== '' || !!prioridad || soloMias;
  const limpiarFiltros = () => {
    setBusqueda('');
    setProyecto('');
    setPrioridad('');
    setSoloMias(false);
  };

  const mover = async (task: Task, nuevo: string) => {
    const ahora = new Date().toISOString();
    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, status: nuevo as Task['status'], updatedAt: ahora } : t)),
    );
    try {
      await updateTask(task.id, { status: nuevo });
    } catch {
      setTasks((prev) =>
        prev.map((t) => (t.id === task.id ? { ...t, status: task.status, updatedAt: task.updatedAt } : t)),
      );
      showToast('No se pudo mover la tarea. Puede que solo tengas permiso de lectura en ese proyecto.', 'error');
    }
  };

  const abrir = (id: number, probar = false) => setTareaAbierta({ id, probar });

  const tarjeta = (task: Task) => {
    const prev = PREV_STATUS[task.status];
    const next = NEXT_STATUS[task.status];
    const vencida =
      !!task.endDate && task.status !== 'DONE' && new Date(task.endDate).getTime() < Date.now() - MS_DIA;
    // Mi círculo va primero (así nunca queda dentro del «+N»). Si participo sin ser responsable, sale solo con borde.
    const responsables = [...responsablesDe(task)].sort(
      (a, b) => Number(b.user.id === currentUser?.id) - Number(a.user.id === currentUser?.id),
    );
    const yo = personasDeTarea(task).find((p) => p.id === currentUser?.id);
    const miRotulo = yo && `Tú — ${yo.fullName} (${yo.creo ? 'la creaste' : 'en copia'})`;
    const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        abrir(task.id);
      }
    };
    return (
      <div
        key={task.id}
        className={`tg-card${task.status === 'DONE' ? ' tg-card--hecha' : ''}`}
        role="button"
        tabIndex={0}
        onClick={() => abrir(task.id)}
        onKeyDown={onKey}
      >
        <span className="tg-titulo" title={task.title}>{task.title}</span>
        <div className="tg-meta">
          <span className="tg-meta-izq">
            <span className={`tg-prio tg-prio--${task.priority}`} title={`Prioridad ${PRIORITY_LABELS[task.priority].toLowerCase()}`}>
              <span className="tg-punto" style={{ backgroundColor: PRIORITY_COLORS[task.priority] }} aria-hidden />
              {PRIORITY_LABELS[task.priority]}
            </span>
            <span className={`tg-proyecto${task.project?.name ? '' : ' tg-proyecto--vacio'}`} title={task.project?.name ?? 'Sin proyecto'}>
              {task.project?.name ?? 'Sin proyecto'}
            </span>
          </span>
          <span className="tg-fin">
          <span className="tg-sitio">
            <span className="tg-info">
            {task.endDate && (
              <span className={`tg-fecha${vencida ? ' tg-fecha--vencida' : ''}`} title={vencida ? 'Fecha fin vencida' : 'Fecha fin'}>
                {fechaCorta(task.endDate)}
              </span>
            )}
            {yo && !yo.responsable && (
              <span className="tg-avatar tg-avatar--yo-copia" title={miRotulo} aria-label={miRotulo}>
                {yo.fullName.charAt(0)}
              </span>
            )}
            {responsables.length > 0 ? (
              <span className="tg-avatares">
                {responsables.slice(0, 3).map((a) => {
                  const soyYo = a.user.id === currentUser?.id;
                  const nombre = soyYo ? `Tú — ${a.user.fullName}` : a.user.fullName;
                  return (
                    <span key={a.user.id} className={`tg-avatar${soyYo ? ' tg-avatar--yo' : ''}`} title={nombre} aria-label={nombre}>
                      {a.user.fullName.charAt(0)}
                    </span>
                  );
                })}
                {responsables.length > 3 && <span className="tg-avatares-mas">+{responsables.length - 3}</span>}
              </span>
            ) : (
              <span className="tg-claude" title="Sin responsable: la trabaja Claude">
                <Bot size={13} aria-hidden /> Claude
              </span>
            )}
            </span>
            {(prev || next) && (
              <span className="tg-acciones">
                {prev && (
                  <button
                    type="button"
                    className="tg-flecha"
                    title={`Mover a ${STATUS_LABELS[prev]}`}
                    aria-label={`Mover «${task.title}» a ${STATUS_LABELS[prev]}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      mover(task, prev);
                    }}
                  >
                    <ChevronLeft size={15} aria-hidden />
                  </button>
                )}
                {next && (
                  <button
                    type="button"
                    className="tg-flecha"
                    title={`Mover a ${STATUS_LABELS[next]}`}
                    aria-label={`Mover «${task.title}» a ${STATUS_LABELS[next]}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      mover(task, next);
                    }}
                  >
                    <ChevronRight size={15} aria-hidden />
                  </button>
                )}
              </span>
            )}
          </span>
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="page-container tg-page">
      <PageHeader
        eyebrow="TAREAS"
        title="Tablero global"
        description="El estado de todas tus tareas, ordenado por columna."
        onVolver={() => navigate('/dashboard')}
        actions={
          <button className="auth-btn" onClick={() => setCreandoTarea(true)}>
            <Plus size={16} aria-hidden /> Nueva tarea
          </button>
        }
      />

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
        <div className="tg-board">
          {COLUMNAS.map((col) => {
            const lista = col === 'DONE' ? hechasVisibles : grupos[col];
            return (
              <div key={col} className={`kanban-column tg-col${col === 'DONE' ? ' tg-col--hechas' : ''}`}>
                <div className="kanban-column-header" style={{ borderBottomColor: STATUS_COLORS[col] }}>
                  <span className="kanban-column-title">{STATUS_LABELS[col]}</span>
                  <span className="kanban-column-count">{lista.length}</span>
                </div>
                {col === 'DONE' && (
                  <p className="tg-col-nota">
                    {verTodasHechas ? 'Todas las completadas' : `Últimos ${DIAS_COMPLETADO} días`}
                  </p>
                )}
                <div className="tg-cards">
                  {lista.map(tarjeta)}
                  {lista.length === 0 && (
                    <div className="kanban-empty tg-vacio">
                      {col === 'DONE' && hechasOcultas > 0 ? `Nada completado en ${DIAS_COMPLETADO} días` : 'Sin tareas'}
                    </div>
                  )}
                </div>
                {col === 'DONE' && grupos.DONE.length > 0 && hechasOcultas > 0 && (
                  <button
                    type="button"
                    className="tg-ver-todas"
                    aria-expanded={verTodasHechas}
                    onClick={() => setVerTodasHechas((v) => !v)}
                  >
                    {verTodasHechas ? `Ver solo los últimos ${DIAS_COMPLETADO} días` : `Ver todas (${grupos.DONE.length})`}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {tareaAbierta !== null && (
        <TaskDetailModal
          taskId={tareaAbierta.id}
          enfocarPasos={tareaAbierta.probar}
          onClose={() => setTareaAbierta(null)}
          onChanged={cargar}
        />
      )}
      {creandoTarea && (
        <CreateTaskModal onClose={() => setCreandoTarea(false)} onCreated={cargar} />
      )}
    </div>
  );
}
