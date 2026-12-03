import { useState, useEffect, useMemo, type ReactNode } from 'react';
import { useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { getUser } from '../../services/auth.service';
import { getMyTasks, updateTask } from '../../services/task.service';
import CreateTaskModal from '../../components/tasks/CreateTaskModal';
import { formularioEstabaAbierto } from '../../utils/borradorTarea';
import TaskDetailModal from '../../components/tasks/TaskDetailModal';
import TaskStatusMenu from '../../components/tasks/TaskStatusMenu';
import TaskPriorityMenu from '../../components/tasks/TaskPriorityMenu';
import PendingSurveysBanner from '../../components/personal/PendingSurveysBanner';
import ReferirClienteButton from '../../components/common/ReferirClienteButton';
import { LayoutGrid, Plus, Search } from 'lucide-react';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import type { ChipExtra } from '../../components/common/ColumnFilter';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useOrdenRecordado } from '../../hooks/useOrdenRecordado';
import type { ControlOrden } from '../../hooks/useSortableTable';
import { useToast } from '../../contexts/ToastContext';
import { normalizar } from '../../utils/columnFilters';
import type { Task } from '../../types/task';
import { PRIORITY_LABELS, STATUS_ORDER, PRIORITY_ORDER, COMPLEJIDAD_MAX, COMPLEJIDAD_LABELS, etiquetaEstado, colorEstado, esEstadoRetirado } from '../../types/task';

const STATUS_OPTIONS = [
  { value: '', label: 'Todos' },
  { value: 'TODO', label: 'Por hacer' },
  { value: 'IN_PROGRESS', label: 'En progreso' },
  { value: 'IN_REVIEW', label: 'En revisión' },
  { value: 'DONE', label: 'Completado' },
];

// Columnas elegibles de «Mis tareas» (además de «Tarea», que va siempre).
const COLUMNAS_TAREAS = [
  { key: 'status', label: 'Estado' },
  { key: 'priority', label: 'Prioridad' },
  { key: 'complexity', label: 'Complejidad' },
  { key: 'project', label: 'Proyecto' },
  { key: 'assignees', label: 'Asignados' },
  { key: 'createdAt', label: 'Creada' },
  { key: 'startDate', label: 'Inicio' },
  { key: 'endDate', label: 'Fin' },
  { key: 'estimatedHours', label: 'Horas est.' },
];
// Por defecto, seis columnas: las que se miran a diario. «Creada», «Inicio» y «Horas est.» se
// activan desde «Columnas»; con todas, la tabla no cabe en una pantalla normal.
const COLUMNAS_TAREAS_POR_DEFECTO = ['status', 'priority', 'complexity', 'project', 'assignees', 'endDate'];

// Ancho de cada columna (clases en styles.css). Sin esto la tabla de columnas
// redimensionables reparte el ancho por igual y los encabezados se cortan.
const CLASE_COLUMNA: Record<string, string> = {
  title: 'col-tarea',
  status: 'col-estado',
  priority: 'col-prioridad',
  complexity: 'col-complejidad',
  project: 'col-proyecto',
  assignees: 'col-asignados',
  createdAt: 'col-creada',
  startDate: 'col-fecha',
  endDate: 'col-fecha',
  estimatedHours: 'col-horas',
};

/** Cómo se compara cada columna al ordenar. Los vacíos van al final (lo hace `filasOrdenadas`). */
const CAMPOS_ORDEN: Record<string, (t: Task) => string | number | null | undefined> = {
  title: (t) => t.title,
  status: (t) => STATUS_ORDER[t.status] ?? 99,
  priority: (t) => PRIORITY_ORDER[t.priority] ?? 99,
  complexity: (t) => t.complexity ?? null,
  project: (t) => t.project?.name ?? (t.projectId == null ? 'Sin proyecto' : `Proyecto #${t.projectId}`),
  assignees: (t) => (t.assignees || []).map((a) => a.user.fullName).sort((a, b) => a.localeCompare(b, 'es'))[0],
  createdAt: (t) => (t.createdAt ? new Date(t.createdAt).getTime() : null),
  startDate: (t) => (t.startDate ? new Date(t.startDate).getTime() : null),
  endDate: (t) => (t.endDate ? new Date(t.endDate).getTime() : null),
  estimatedHours: (t) => t.estimatedHours ?? null,
};

/**
 * Cómo se llaman las dos direcciones de cada columna. En estado, prioridad y complejidad el «A → Z» no
 * significa nada: se nombran por su orden real (Urgente antes que Baja, etc.).
 */
const ETIQUETAS_ORDEN: Record<string, [string, string]> = {
  title: ['A → Z', 'Z → A'],
  status: ['Por hacer primero', 'Completado primero'],
  priority: ['Urgente primero', 'Baja primero'],
  complexity: ['Menos compleja primero', 'Más compleja primero'],
  project: ['A → Z', 'Z → A'],
  assignees: ['A → Z', 'Z → A'],
  createdAt: ['Antigua primero', 'Reciente primero'],
  startDate: ['Antigua primero', 'Reciente primero'],
  endDate: ['Próxima primero', 'Lejana primero'],
  estimatedHours: ['Menor a mayor', 'Mayor a menor'],
};

/** Días que faltan para la fecha fin (negativo = ya venció), contando por día calendario. */
function diasParaVencer(fin: string): number {
  const f = new Date(fin);
  const hoy = new Date();
  const finDia = new Date(f.getFullYear(), f.getMonth(), f.getDate());
  const hoyDia = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  return Math.round((finDia.getTime() - hoyDia.getTime()) / 86_400_000);
}

const fechaCorta = (valor: string | null) => (valor ? new Date(valor).toLocaleDateString('es-EC') : '—');

export default function DashboardPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = getUser();

  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  // «Todos» se guarda como cadena vacía: con `|| 'IN_PROGRESS'` esa elección se
  // perdía al recargar y volvía a «En progreso», ocultando las tareas por hacer.
  const [statusFilter, setStatusFilter] = useState(
    () => localStorage.getItem('dashboard_status_filter') ?? 'IN_PROGRESS'
  );
  const [busqueda, setBusqueda] = useState('');
  // Si la persona salió con el formulario abierto (p. ej. al Perfil a configurar sus avisos), al volver se reabre con su borrador.
  const [showCreateTask, setShowCreateTask] = useState(() => formularioEstabaAbierto());
  const [tareaAbierta, setTareaAbierta] = useState<number | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const { showToast } = useToast();

  // Un enlace /tasks/ID de una tarea «Sin proyecto» llega aquí como /?tarea=ID: abre su ventana.
  useEffect(() => {
    const id = searchParams.get('tarea');
    if (!id) return;
    setTareaAbierta(Number(id));
    const next = new URLSearchParams(searchParams);
    next.delete('tarea');
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    setLoading(true);
    getMyTasks({ status: statusFilter || undefined })
      .then(setTasks)
      .finally(() => setLoading(false));
  }, [statusFilter, location.key, reloadKey]);

  // Mueve la tarea de estado sin abrirla: se pinta al instante y, si el servidor la rechaza
  // (p. ej. la persona es observadora de ese proyecto), vuelve al estado anterior.
  async function cambiarEstado(task: Task, nuevo: string) {
    const anterior = task.status;
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status: nuevo as Task['status'] } : t)));
    try {
      await updateTask(task.id, { status: nuevo });
    } catch {
      setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status: anterior } : t)));
      showToast('No se pudo cambiar el estado de la tarea. Puede que solo tengas permiso de lectura en ese proyecto.', 'error');
    }
  }

  // Igual que el estado: la prioridad se cambia desde la fila y se revierte si falla.
  async function cambiarPrioridad(task: Task, nueva: string) {
    const anterior = task.priority;
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, priority: nueva as Task['priority'] } : t)));
    try {
      await updateTask(task.id, { priority: nueva });
    } catch {
      setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, priority: anterior } : t)));
      showToast('No se pudo cambiar la prioridad de la tarea. Puede que solo tengas permiso de lectura en ese proyecto.', 'error');
    }
  }

  const columnPrefs = useColumnPreferences('mis-tareas', COLUMNAS_TAREAS_POR_DEFECTO);

  // Buscador general: título, descripción, proyecto y personas asignadas.
  const tareasBuscadas = useMemo(() => {
    const q = normalizar(busqueda.trim());
    if (!q) return tasks;
    return tasks.filter((t) =>
      [t.title, t.description ?? '', t.project?.name ?? '', ...(t.assignees || []).map((a) => a.user.fullName)]
        .some((texto) => normalizar(texto).includes(q)),
    );
  }, [tasks, busqueda]);

  // Filtros en la cabecera de cada columna. Estado no va aquí: lo manda el selector de arriba.
  const cf = useColumnFilters<Task>(tareasBuscadas, [
    { key: 'title', etiqueta: 'Tarea', tipo: 'texto', getValue: (t) => t.title },
    {
      key: 'priority',
      etiqueta: 'Prioridad',
      tipo: 'valores',
      orden: ['URGENT', 'HIGH', 'MEDIUM', 'LOW'],
      getValues: (t) => ({ valor: t.priority, etiqueta: PRIORITY_LABELS[t.priority] || t.priority }),
    },
    {
      key: 'complexity',
      etiqueta: 'Complejidad',
      tipo: 'valores',
      orden: Array.from({ length: COMPLEJIDAD_MAX }, (_, i) => String(i + 1)),
      vacio: 'Sin definir',
      getValues: (t) =>
        t.complexity
          ? { valor: String(t.complexity), etiqueta: `${t.complexity} · ${COMPLEJIDAD_LABELS[t.complexity]}` }
          : null,
    },
    {
      key: 'project',
      etiqueta: 'Proyecto',
      tipo: 'valores',
      getValues: (t) =>
        t.projectId == null
          ? { valor: 'none', etiqueta: 'Sin proyecto' }
          : { valor: String(t.projectId), etiqueta: t.project?.name ?? `Proyecto #${t.projectId}` },
    },
    {
      key: 'assignees',
      etiqueta: 'Asignados',
      tipo: 'valores',
      vacio: 'Sin asignar',
      getValues: (t) => (t.assignees || []).map((a) => ({ valor: String(a.user.id), etiqueta: a.user.fullName })),
    },
    { key: 'createdAt', etiqueta: 'Creada', tipo: 'fecha', getValue: (t) => t.createdAt },
    { key: 'startDate', etiqueta: 'Inicio', tipo: 'fecha', getValue: (t) => t.startDate },
    { key: 'endDate', etiqueta: 'Fin', tipo: 'fecha', getValue: (t) => t.endDate },
    { key: 'estimatedHours', etiqueta: 'Horas est.', tipo: 'numero', getValue: (t) => t.estimatedHours },
  ]);

  // Una columna oculta con filtro activo se muestra igual: si no, la tabla quedaría filtrada por algo que no se ve.
  const columnasVisibles = (() => {
    const elegidas = columnPrefs.visible.filter((k) => COLUMNAS_TAREAS.some((c) => c.key === k));
    const forzadas = COLUMNAS_TAREAS.map((c) => c.key).filter((k) => cf.filtro(k) && !elegidas.includes(k));
    return [...elegidas, ...forzadas];
  })();
  const tablaRef = useResizableColumns('mis-tareas', ['title', ...columnasVisibles]);

  // El orden se recuerda por persona en su cuenta (`orden:mis-tareas`). Es una lista: la primera columna manda
  // y las siguientes ordenan dentro de ella («prioridad y luego estado»).
  const { ordenes, setOrdenes } = useOrdenRecordado('mis-tareas', []);

  // El botón de la cabecera: pulsar una dirección AÑADE la columna al final del orden (así el orden de los clics
  // es el orden de prioridad); pulsarla otra vez la quita, y pulsar la contraria le cambia la dirección sin
  // moverla de puesto.
  const controlOrden = (campo: string): ControlOrden => {
    const puesto = ordenes.findIndex((o) => o.campo === campo);
    const actual = puesto >= 0 ? ordenes[puesto] : null;
    return {
      campo,
      activo: actual ? actual.dir : null,
      posicion: puesto >= 0 ? puesto + 1 : undefined,
      total: ordenes.length,
      etiquetas: ETIQUETAS_ORDEN[campo],
      ponerPrimero: actual && puesto > 0
        ? () => setOrdenes([actual, ...ordenes.filter((o) => o.campo !== campo)])
        : undefined,
      fijar: (dir) => {
        if (dir === null) {
          setOrdenes(ordenes.filter((o) => o.campo !== campo));
        } else if (!actual) {
          setOrdenes([...ordenes, { campo, dir }]);
        } else if (actual.dir === dir) {
          setOrdenes(ordenes.filter((o) => o.campo !== campo));
        } else {
          setOrdenes(ordenes.map((o) => (o.campo === campo ? { campo, dir } : o)));
        }
      },
    };
  };

  const filasOrdenadas = useMemo(() => {
    const activos = ordenes.filter((o) => CAMPOS_ORDEN[o.campo]);
    if (activos.length === 0) return cf.filas;
    const vacio = (v: unknown) => v === null || v === undefined || v === '';
    return [...cf.filas].sort((a, b) => {
      for (const o of activos) {
        const obtener = CAMPOS_ORDEN[o.campo];
        const va = obtener(a);
        const vb = obtener(b);
        // Los vacíos van siempre al final, sin importar la dirección; si ambos están vacíos, decide la siguiente.
        if (vacio(va) && vacio(vb)) continue;
        if (vacio(va)) return 1;
        if (vacio(vb)) return -1;
        const cmp =
          typeof va === 'number' && typeof vb === 'number'
            ? va - vb
            : String(va).localeCompare(String(vb), 'es', { sensitivity: 'base' });
        if (cmp !== 0) return cmp * (o.dir === 'asc' ? 1 : -1);
      }
      return 0;
    });
  }, [cf.filas, ordenes]);

  const elegirEstado = (valor: string) => {
    setStatusFilter(valor);
    localStorage.setItem('dashboard_status_filter', valor);
  };

  // «Limpiar filtros» deja la tabla mostrando todo: buscador, filtros de columna y estado.
  const limpiarTodo = () => {
    setBusqueda('');
    cf.limpiar();
    elegirEstado('');
  };

  const chipsExtra: ChipExtra[] = [];
  if (statusFilter) {
    const etiqueta = STATUS_OPTIONS.find((o) => o.value === statusFilter)?.label ?? statusFilter;
    chipsExtra.push({ id: 'estado', etiqueta: 'Estado', texto: etiqueta, onQuitar: () => elegirEstado('') });
  }
  if (busqueda.trim()) {
    chipsExtra.push({ id: 'busqueda', etiqueta: 'Búsqueda', texto: busqueda.trim(), onQuitar: () => setBusqueda('') });
  }
  const hayFiltros = cf.hayFiltros || chipsExtra.length > 0;

  const celdaTarea = (key: string, task: Task): ReactNode => {
    switch (key) {
      case 'project':
        return (
          task.projectId == null ? (
            <span className="project-name-chip" style={{ cursor: 'default', opacity: 0.75 }}>Sin proyecto</span>
          ) : (
            <span className="project-name-chip" title={task.project?.name} onClick={(e) => {
              e.stopPropagation();
              navigate(`/projects/${task.projectId}`);
            }}>
              {task.project?.name || `Proyecto #${task.projectId}`}
            </span>
          )
        );
      case 'status':
        return esEstadoRetirado(task.status) ? (
          <span
            className="status-badge"
            style={{ backgroundColor: colorEstado(task.status) + '22', color: colorEstado(task.status) }}
          >
            {etiquetaEstado(task.status)}
          </span>
        ) : (
          <TaskStatusMenu status={task.status} onChange={(nuevo) => cambiarEstado(task, nuevo)} />
        );
      case 'priority':
        return <TaskPriorityMenu priority={task.priority} onChange={(nueva) => cambiarPrioridad(task, nueva)} />;
      case 'complexity':
        return task.complexity ? (
          <span className="complejidad-celda" title={`Complejidad ${task.complexity} de ${COMPLEJIDAD_MAX} · ${COMPLEJIDAD_LABELS[task.complexity]}`}>
            <span className="complejidad-barra" aria-hidden>
              <span style={{ width: `${(task.complexity / COMPLEJIDAD_MAX) * 100}%` }} />
            </span>
            <span className="complejidad-numero">{task.complexity}</span>
          </span>
        ) : (
          <span className="complejidad-sin">—</span>
        );
      case 'assignees':
        return (
          <div className="tasks-table-assignees">
            {task.assignees?.slice(0, 3).map((a) => (
              <span key={a.user.id} className="tasks-table-assignee-item" title={a.user.fullName}>
                <span className="kanban-avatar">{a.user.fullName.charAt(0)}</span>
              </span>
            ))}
            {task.assignees?.length > 3 && (
              <span className="tasks-table-assignee-item">+{task.assignees.length - 3}</span>
            )}
          </div>
        );
      case 'createdAt':
        return fechaCorta(task.createdAt);
      case 'startDate':
        return fechaCorta(task.startDate);
      case 'endDate': {
        if (!task.endDate) return '—';
        // Solo las tareas abiertas avisan de su vencimiento; una completada o
        // cancelada (estado retirado, en tareas viejas) ya no corre.
        const abierta = task.status !== 'DONE' && !esEstadoRetirado(task.status);
        const dias = diasParaVencer(task.endDate);
        const aviso = !abierta ? null : dias < 0 ? 'Vencida' : dias === 0 ? 'Vence hoy' : dias === 1 ? 'Vence mañana' : null;
        return (
          <span className={aviso ? (dias < 0 ? 'fecha-vencida' : 'fecha-pronto') : undefined}>
            {fechaCorta(task.endDate)}
            {aviso && <span className="fecha-aviso">{aviso}</span>}
          </span>
        );
      }
      case 'estimatedHours':
        return task.estimatedHours ? `${task.estimatedHours}h` : '—';
      default:
        return null;
    }
  };

  return (
    <div className="app-shell">
      <header className="hero">
        <div>
          <h1>Bienvenido{user ? `, ${user.fullName}` : ''}</h1>
          <p className="hero-text">
            Gestiona proyectos, tareas y el equipo de trabajo desde un solo lugar.
          </p>
        </div>
      </header>

      <main className="page-container">
        <PendingSurveysBanner />

        <div className="admin-section dashboard-referir" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
          <div>
            <h3 style={{ margin: '0 0 4px', color: 'var(--azul-oscuro)' }}>¿Conoces a alguien interesado en Gemeseg?</h3>
            <p style={{ margin: 0, fontSize: '0.85rem', color: '#718096' }}>Refiere un cliente potencial y Ventas se pondrá en contacto.</p>
          </div>
          <ReferirClienteButton
            forceOpen={searchParams.get('abrirReferidos') === '1'}
            onForceOpenHandled={() => {
              setSearchParams((prev) => {
                const next = new URLSearchParams(prev);
                next.delete('abrirReferidos');
                return next;
              }, { replace: true });
            }}
          />
        </div>

        <div className="page-header-row">
          <div>
            <p className="page-eyebrow">TAREAS</p>
            <h1>Mis tareas</h1>
          </div>
          <div className="dashboard-acciones">
            <button type="button" className="btn-secondary dashboard-accion" onClick={() => navigate('/kanban')}>
              <LayoutGrid size={16} aria-hidden /> Ver tablero
            </button>
            <button type="button" className="auth-btn dashboard-accion" onClick={() => setShowCreateTask(true)}>
              <Plus size={16} aria-hidden /> Nueva tarea
            </button>
          </div>
        </div>

        <div className="filter-bar">
          <div className="filter-bar-fields">
            <label className="tabla-buscador">
              <span className="visually-hidden">Buscar en mis tareas</span>
              <Search size={15} aria-hidden className="tabla-buscador-icono" />
              <input
                type="search"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar por tarea, proyecto o persona…"
              />
            </label>
          </div>

          <div className="filter-bar-actions">
            <div className="dashboard-status-filters" role="group" aria-label="Filtrar por estado">
              {STATUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`filter-btn ${statusFilter === opt.value ? 'active' : ''}`}
                  aria-pressed={statusFilter === opt.value}
                  onClick={() => elegirEstado(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <ColumnPickerMenu
              columns={COLUMNAS_TAREAS}
              visible={columnPrefs.visible}
              pinned={columnPrefs.pinned}
              maxPinned={columnPrefs.maxPinned}
              fixedLabel="Tarea"
              onApply={async (keys, fijas) => {
                const guardado = await columnPrefs.set(keys, fijas);
                if (!guardado) showToast('Se aplicó en este navegador, pero no se pudo guardar en tu cuenta.', 'error');
              }}
            />
            <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
          </div>
        </div>

        <ChipsFiltros cf={cf} extra={chipsExtra} />

        {showCreateTask && (
          <CreateTaskModal
            onClose={() => setShowCreateTask(false)}
            onCreated={() => setReloadKey((k) => k + 1)}
          />
        )}

        {tareaAbierta !== null && (
          <TaskDetailModal
            taskId={tareaAbierta}
            onClose={() => setTareaAbierta(null)}
            onChanged={() => setReloadKey((k) => k + 1)}
          />
        )}

        <div className="admin-section dashboard-tabla-seccion">
          {loading ? (
            <div key="cargando" className="loading-state">Cargando tareas...</div>
          ) : (
            // `key`: sin él React reutiliza el mismo <div> del aviso de carga y le borra la clase
            // `tabla-viva` que utils/tablasVivas.ts le puso (encabezado y primera columna fijos).
            <div key="tabla" className="tasks-table-wrapper">
              <table className="tasks-table resizable-table dashboard-tasks-table" ref={tablaRef} data-fijas={columnPrefs.fijas}>
                <thead>
                  <tr>
                    <th className={`sortable-th ${CLASE_COLUMNA.title}`}>
                      Tarea <ColumnFilter cf={cf} col="title" etiqueta="Tarea" orden={controlOrden('title')} />
                    </th>
                    {columnasVisibles.map((k) => {
                      const col = COLUMNAS_TAREAS.find((c) => c.key === k)!;
                      return (
                        <th key={k} className={`sortable-th ${CLASE_COLUMNA[k] ?? ''}`}>
                          {col.label} <ColumnFilter cf={cf} col={k} etiqueta={col.label} orden={controlOrden(k)} />
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {filasOrdenadas.length === 0 && (
                    <FilaSinResultados
                      columnas={columnasVisibles.length + 1}
                      mensaje={tasks.length === 0 ? 'No hay tareas con este estado.' : 'No hay tareas que coincidan con los filtros.'}
                      onLimpiar={hayFiltros ? limpiarTodo : undefined}
                    />
                  )}
                  {filasOrdenadas.map((task) => (
                    <tr
                      key={task.id}
                      className="tasks-table-row"
                      onClick={() => setTareaAbierta(task.id)}
                      style={{ cursor: 'pointer' }}
                    >
                      <td className="tasks-table-title">
                        <span className="tools-name">{task.title}</span>
                      </td>
                      {columnasVisibles.map((k) => (
                        <td key={k} className={k === 'startDate' || k === 'endDate' || k === 'createdAt' ? 'tasks-table-date' : undefined}>
                          {celdaTarea(k, task)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
