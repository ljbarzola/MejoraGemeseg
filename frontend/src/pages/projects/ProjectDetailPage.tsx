import { RegistroFechasContext, useFechasInvalidas } from '../../components/common/fechasInvalidas';
import { useEffect, useState, useRef, type ReactNode } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { getProject, addMember, removeMember, updateMemberRole, updateProject, deleteProject } from '../../services/project.service';
import { getTasksByProject, updateTask } from '../../services/task.service';
import TaskDetailModal from '../../components/tasks/TaskDetailModal';
import CreateTaskModal from '../../components/tasks/CreateTaskModal';
import TaskStatusMenu from '../../components/tasks/TaskStatusMenu';
import { getUsers } from '../../services/user.service';
import { getUser } from '../../services/auth.service';
import type { Task } from '../../types/task';
import { responsablesDe, personasDeTarea, papelesDe, PAPEL_ORDEN } from '../../types/task';
import { CeldaPersonasTarea, CeldaAvance, LeyendaPersonas } from '../../components/tasks/TareaCeldas';
import type { AdminUser } from '../../services/user.service';
import { STATUS_LABELS, PRIORITY_LABELS, PRIORITY_COLORS, STATUS_ORDER, PRIORITY_ORDER, etiquetaEstado, colorEstado, esEstadoRetirado } from '../../types/task';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import DateInput from '../../components/common/DateInput';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useSortableTable } from '../../hooks/useSortableTable';
import { useToast } from '../../contexts/ToastContext';
import { Trash2 } from 'lucide-react';

// Columnas elegibles de la tabla de tareas (además de «#» y «Título», que van siempre).
const COLUMNAS_TAREAS = [
  { key: 'status', label: 'Estado' },
  { key: 'priority', label: 'Prioridad' },
  { key: 'people', label: 'Personas' },
  { key: 'progress', label: 'Avance' },
  { key: 'startDate', label: 'Fecha inicio' },
  { key: 'endDate', label: 'Fecha fin' },
];
const COLUMNAS_TAREAS_POR_DEFECTO = ['status', 'priority', 'people', 'progress', 'startDate', 'endDate'];
// Las columnas que existían antes de «Personas»: quien las tenía elegidas ahora ve «Personas» en su lugar.
const COLUMNAS_DE_PERSONAS_ANTIGUAS = ['miPapel', 'createdBy', 'assignee', 'enCopia'];
// Cómo se llama cada papel en el filtro «Yo soy» de la cabecera de Personas.
const YO_SOY_ETIQUETAS: Record<string, string> = {
  RESPONSABLE: 'Responsable',
  CREADOR: 'La creé',
  EN_COPIA: 'En copia',
  DEL_PROYECTO: 'Del proyecto, sin participar',
};

const PROJECT_STATUS_COLORS: Record<string, string> = {
  ACTIVE: '#22c55e',
  ON_HOLD: '#f59e0b',
  COMPLETED: '#3b82f6',
  CANCELLED: '#ef4444',
};

const PROJECT_STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Activo',
  ON_HOLD: 'En pausa',
  COMPLETED: 'Completado',
  CANCELLED: 'Cancelado',
};

const MEMBER_ROLE_LABELS: Record<string, string> = {
  OWNER: 'Propietario',
  MEMBER: 'Miembro',
  VIEWER: 'Observador',
};

const MEMBER_ROLE_OPTIONS = ['OWNER', 'MEMBER', 'VIEWER'];

export default function ProjectDetailPage() {
  const fechasMalas = useFechasInvalidas();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [project, setProject] = useState<any>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [allUsers, setAllUsers] = useState<AdminUser[]>([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [selectedRole, setSelectedRole] = useState('MEMBER');
  const [addLoading, setAddLoading] = useState(false);
  const [addError, setAddError] = useState('');
  const [showEditModal, setShowEditModal] = useState(false);
  const [editForm, setEditForm] = useState({ name: '', description: '', startDate: '', endDate: '', status: 'ACTIVE' });
  const [editLoading, setEditLoading] = useState(false);
  const [editError, setEditError] = useState('');
  const [openRoleMenu, setOpenRoleMenu] = useState<number | null>(null);
  const [confirmandoEliminarMiembro, setConfirmandoEliminarMiembro] = useState<number | null>(null);
  const [confirmandoEliminarProyecto, setConfirmandoEliminarProyecto] = useState(false);
  const [actionError, setActionError] = useState('');
  const actionErrorRef = useRef<HTMLDivElement>(null);
  const currentUser = getUser();
  // La tarea abierta vive en la URL (?tarea=ID): así un enlace de notificación o de correo
  // (/tasks/ID → aquí) abre la ventana de esa tarea, y «atrás» la cierra.
  const [searchParams, setSearchParams] = useSearchParams();
  const tareaAbierta = searchParams.get('tarea') ? Number(searchParams.get('tarea')) : null;
  const [creandoTarea, setCreandoTarea] = useState(false);
  const abrirTarea = (taskId: number | null) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (taskId === null) next.delete('tarea');
      else next.set('tarea', String(taskId));
      return next;
    }, { replace: true });
  };

  // Mueve la tarea de estado desde la lista, sin abrirla. Se pinta al instante; si falla, se revierte.
  async function cambiarEstado(task: Task, nuevo: string) {
    const anterior = task.status;
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status: nuevo as Task['status'] } : t)));
    try {
      await updateTask(task.id, { status: nuevo });
    } catch {
      setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status: anterior } : t)));
      showToast('No se pudo cambiar el estado de la tarea. Inténtalo de nuevo.', 'error');
    }
  }

  // Estas tres acciones (quitar miembro, cambiar rol, eliminar proyecto)
  // pueden dispararse desde distintas partes de la página (lista de
  // miembros o encabezado); un solo banner arriba del detalle evita que el
  // error quede fuera de vista si la acción se hizo más abajo en la página.
  useEffect(() => {
    if (actionError) {
      actionErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [actionError]);

  const userMembership = project?.members?.find(
    (m: any) => m.user.email === currentUser?.email,
  );
  const isViewer = userMembership?.role === 'VIEWER';
  const isOwner = userMembership?.role === 'OWNER' || currentUser?.role === 'ADMIN';
  const canEditStatus = isOwner || userMembership?.role === 'MEMBER';

  // Tabla de tareas: orden por columna, ancho ajustable y columnas elegibles.
  // Van aquí arriba porque los hooks no pueden quedar detrás de los `return`
  // tempranos de más abajo.
  const { showToast } = useToast();
  const columnPrefs = useColumnPreferences('proyecto-tareas', COLUMNAS_TAREAS_POR_DEFECTO, { columnasBase: 2 });
  // Quien ya había elegido columnas conserva su elección: «Mi papel», «Creado por», «Responsables» y «En copia» se funden
  // en «Personas», que ocupa el lugar de la primera de ellas; el resto de sus columnas no se toca.
  useEffect(() => {
    if (!columnPrefs.visible.some((k) => COLUMNAS_DE_PERSONAS_ANTIGUAS.includes(k))) return;
    const nuevas: string[] = [];
    for (const k of columnPrefs.visible) {
      if (COLUMNAS_DE_PERSONAS_ANTIGUAS.includes(k)) {
        if (!nuevas.includes('people')) nuevas.push('people');
      } else if (!nuevas.includes(k)) {
        nuevas.push(k);
      }
    }
    if (!nuevas.includes('progress')) nuevas.push('progress');
    void columnPrefs.set(nuevas);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [columnPrefs.visible]);
  // Filtros en la cabecera de cada columna (las tareas del proyecto ya vienen todas del servidor).
  const cf = useColumnFilters<Task>(tasks, [
    { key: 'title', etiqueta: 'Título', tipo: 'texto', getValue: (t) => t.title },
    { key: 'status', etiqueta: 'Estado', tipo: 'valores', orden: Object.keys(STATUS_LABELS), getValues: (t) => ({ valor: t.status, etiqueta: etiquetaEstado(t.status) }) },
    { key: 'priority', etiqueta: 'Prioridad', tipo: 'valores', orden: ['URGENT', 'HIGH', 'MEDIUM', 'LOW'], getValues: (t) => ({ valor: t.priority, etiqueta: PRIORITY_LABELS[t.priority] || t.priority }) },
    // «Personas» lleva DOS filtros en un solo botón: «Yo soy» (mi papel en la tarea) y «Persona» (quién participa).
    {
      key: 'yoSoy', etiqueta: 'Yo soy', tipo: 'valores', orden: PAPEL_ORDEN, etiquetasConocidas: YO_SOY_ETIQUETAS,
      getValues: (t) => papelesDe(t, getUser()?.id).map((x) => ({ valor: x, etiqueta: YO_SOY_ETIQUETAS[x] })),
    },
    {
      key: 'persona', etiqueta: 'Persona', tipo: 'valores', vacio: 'Nadie',
      getValues: (t) => personasDeTarea(t).map((p) => ({ valor: String(p.id), etiqueta: p.id === getUser()?.id ? `${p.fullName} (tú)` : p.fullName })),
    },
    { key: 'progress', etiqueta: 'Avance', tipo: 'numero', getValue: (t) => t.progress ?? null },
    { key: 'startDate', etiqueta: 'Fecha inicio', tipo: 'fecha', getValue: (t) => t.startDate },
    { key: 'endDate', etiqueta: 'Fecha fin', tipo: 'fecha', getValue: (t) => t.endDate },
  ]);
  // Una columna oculta con filtro activo se muestra igual: si no, la tabla quedaría filtrada por algo que no se ve.
  const columnasVisibles = (() => {
    const elegidas = columnPrefs.visible.filter((k) => COLUMNAS_TAREAS.some((c) => c.key === k));
    const filtrada = (k: string) => (k === 'people' ? !!(cf.filtro('yoSoy') || cf.filtro('persona')) : !!cf.filtro(k));
    const forzadas = COLUMNAS_TAREAS.map((c) => c.key).filter((k) => filtrada(k) && !elegidas.includes(k));
    return [...elegidas, ...forzadas];
  })();
  const tablaRef = useResizableColumns('proyecto-tareas', ['id', 'title', ...columnasVisibles]);
  const { filas: tareasOrdenadas, thProps, ordenDe } = useSortableTable(
    cf.filas,
    {
      id: (t) => t.id,
      title: (t) => t.title,
      status: (t) => STATUS_ORDER[t.status] ?? 99,
      priority: (t) => PRIORITY_ORDER[t.priority] ?? 99,
      people: (t) => responsablesDe(t).map((a) => a.user.fullName).sort((a, b) => a.localeCompare(b, 'es'))[0],
      progress: (t) => t.progress ?? null,
      startDate: (t) => (t.startDate ? new Date(t.startDate).getTime() : null),
      endDate: (t) => (t.endDate ? new Date(t.endDate).getTime() : null),
    },
    'id',
    'desc',
  );

  const loadData = () => {
    if (!id) return;
    Promise.all([
      getProject(Number(id)),
      getTasksByProject(Number(id)),
    ])
      .then(([p, t]) => {
        setProject(p);
        setTasks(t);
      })
      .catch(() => navigate('/projects'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadData();
  }, [id, navigate]);

  useEffect(() => {
    if (showAddModal && allUsers.length === 0) {
      getUsers().then(setAllUsers).catch(() => {});
    }
  }, [showAddModal]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      const target = e.target as HTMLElement;
      if (target.closest?.('.role-dropdown-container')) return;
      setOpenRoleMenu(null);
    }
    if (openRoleMenu !== null) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [openRoleMenu]);

  const currentMemberIds = project?.members?.map((m: any) => m.user.id) || [];
  const availableUsers = allUsers.filter(
    (u) => !currentMemberIds.includes(u.id) && u.isActive !== false,
  );

  async function handleAddMember() {
    if (!selectedUserId || !id) return;
    setAddLoading(true);
    setAddError('');
    try {
      await addMember(Number(id), selectedUserId, selectedRole);
      const p = await getProject(Number(id));
      setProject(p);
      setShowAddModal(false);
      setSelectedUserId(null);
      setSelectedRole('MEMBER');
    } catch (err: any) {
      setAddError(err.response?.data?.message || 'Error al agregar miembro');
    } finally {
      setAddLoading(false);
    }
  }

  function handleRemoveMember(targetUserId: number) {
    if (!id) return;
    setActionError('');
    setConfirmandoEliminarMiembro(targetUserId);
  }

  async function confirmarEliminarMiembro() {
    if (!id || confirmandoEliminarMiembro === null) return;
    const targetUserId = confirmandoEliminarMiembro;
    setConfirmandoEliminarMiembro(null);
    try {
      await removeMember(Number(id), targetUserId);
      const p = await getProject(Number(id));
      setProject(p);
    } catch (err: any) {
      setActionError(err.response?.data?.message || 'Error al eliminar miembro');
    }
  }

  async function handleChangeRole(targetUserId: number, newRole: string) {
    if (!id) return;
    try {
      await updateMemberRole(Number(id), targetUserId, newRole);
      const p = await getProject(Number(id));
      setProject(p);
    } catch (err: any) {
      setActionError(err.response?.data?.message || 'Error al cambiar rol');
    }
  }

  function openEditModal() {
    setEditForm({
      name: project.name || '',
      description: project.description || '',
      startDate: project.startDate ? project.startDate.split('T')[0] : '',
      endDate: project.endDate ? project.endDate.split('T')[0] : '',
      status: project.status || 'ACTIVE',
    });
    setEditError('');
    setShowEditModal(true);
  }

  async function handleUpdateProject() {
    if (!id || !editForm.name.trim()) return;
    setEditLoading(true);
    setEditError('');
    try {
      await updateProject(Number(id), {
        name: editForm.name.trim(),
        description: editForm.description.trim() || undefined,
        startDate: editForm.startDate || null,
        endDate: editForm.endDate || null,
        status: editForm.status,
      });
      const p = await getProject(Number(id));
      setProject(p);
      setShowEditModal(false);
    } catch (err: any) {
      setEditError(err.response?.data?.message || 'Error al actualizar proyecto');
    } finally {
      setEditLoading(false);
    }
  }

  function handleDeleteProject() {
    if (!id) return;
    setActionError('');
    setConfirmandoEliminarProyecto(true);
  }

  async function confirmarEliminarProyecto() {
    if (!id) return;
    setConfirmandoEliminarProyecto(false);
    try {
      await deleteProject(Number(id));
      navigate('/projects');
    } catch (err: any) {
      setActionError(err.response?.data?.message || 'Error al eliminar proyecto');
    }
  }

  const celdaTarea = (key: string, task: Task): ReactNode => {
    switch (key) {
      case 'status':
        return esEstadoRetirado(task.status) || isViewer ? (
          <span
            className="status-badge"
            style={{
              backgroundColor: colorEstado(task.status) + '20',
              color: colorEstado(task.status),
            }}
          >
            {etiquetaEstado(task.status)}
          </span>
        ) : (
          <TaskStatusMenu status={task.status} onChange={(nuevo) => cambiarEstado(task, nuevo)} />
        );
      case 'priority':
        return (
          <span
            className="kanban-priority"
            style={{ backgroundColor: PRIORITY_COLORS[task.priority] }}
          >
            {PRIORITY_LABELS[task.priority]}
          </span>
        );
      case 'people':
        return <CeldaPersonasTarea task={task} />;
      case 'progress':
        return <CeldaAvance progress={task.progress} />;
      case 'startDate':
        return task.startDate ? new Date(task.startDate).toLocaleDateString('es-EC') : '—';
      case 'endDate':
        return task.endDate ? new Date(task.endDate).toLocaleDateString('es-EC') : '—';
      default:
        return null;
    }
  };

  if (loading) return <div className="loading-state">Cargando proyecto...</div>;
  if (!project) return null;

  const visibleMembers = project.members.filter((m: any) => {
    if (currentUser?.role === 'ADMIN') return true;
    return m.user.email !== 'admin@gemeseg.com';
  });

  return (
    <RegistroFechasContext.Provider value={fechasMalas.registrar}>
    <div className="page-container">
      <button className="btn-back" onClick={() => navigate('/projects')}>
        &larr; Volver a proyectos
      </button>

      <div className="project-detail">
        <div className="project-detail-header">
          <h1>{project.name}</h1>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <span
              className="status-badge status-badge-lg"
              style={{
                backgroundColor: PROJECT_STATUS_COLORS[project.status] + '20',
                color: PROJECT_STATUS_COLORS[project.status],
              }}
            >
              {PROJECT_STATUS_LABELS[project.status]}
            </span>
            {canEditStatus && (
              <button className="btn-secondary" onClick={openEditModal}>
                Editar
              </button>
            )}
            {isOwner && (
              <button className="btn-delete-project" onClick={handleDeleteProject} title="Eliminar proyecto">
                Eliminar proyecto
              </button>
            )}
          </div>
        </div>

        {actionError && (
          <div ref={actionErrorRef} style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{actionError}</div>
        )}

        {project.description && (
          <p className="project-detail-desc">{project.description}</p>
        )}

        <div className="project-detail-meta">
          <div className="meta-item">
            <span className="meta-label">Creado por</span>
            <span className="meta-value">{project.createdBy.fullName}</span>
          </div>
          <div className="meta-item">
            <span className="meta-label">Fecha de inicio</span>
            <span className="meta-value">
              {project.startDate
                ? new Date(project.startDate).toLocaleDateString('es-EC')
                : 'No definida'}
            </span>
          </div>
          <div className="meta-item">
            <span className="meta-label">Fecha de fin</span>
            <span className="meta-value">
              {project.endDate
                ? new Date(project.endDate).toLocaleDateString('es-EC')
                : 'No definida'}
            </span>
          </div>
          <div className="meta-item">
            <span className="meta-label">Tareas</span>
            <span className="meta-value">{tasks.length}</span>
          </div>
        </div>

        <div className="project-members">
          <div className="tasks-section-header">
            <h2>Miembros ({visibleMembers.length})</h2>
            {isOwner && (
              <button className="auth-btn" onClick={() => setShowAddModal(true)}>
                + Agregar miembro
              </button>
            )}
          </div>
          <div className="members-list">
            {visibleMembers.map((m: any) => {
              const isCurrentUser = m.user.email === currentUser?.email;
              const canManage = isOwner && !isCurrentUser;
              const canChangeRole = currentUser?.role === 'ADMIN' && !isCurrentUser;
              return (
                <div key={m.id} className="member-item">
                  <div className="member-avatar">
                    {m.user.fullName.charAt(0)}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div className="member-name">
                      {m.user.fullName}
                      {isCurrentUser && (
                        <span className="member-you-badge">(Tú)</span>
                      )}
                    </div>
                    <div className="member-role">
                      {canChangeRole ? (
                        <div className="role-dropdown-container">
                          <span
                            className={`role-badge role-dropdown-trigger role-badge-${m.role.toLowerCase()}`}
                            onClick={() => setOpenRoleMenu(openRoleMenu === m.user.id ? null : m.user.id)}
                          >
                            {MEMBER_ROLE_LABELS[m.role]} ▾
                          </span>
                          {openRoleMenu === m.user.id && (
                            <div className="role-dropdown-menu">
                              {MEMBER_ROLE_OPTIONS.map((r) => (
                                <button
                                  key={r}
                                  className={`role-dropdown-option role-dropdown-option-${r.toLowerCase()} ${r === m.role ? 'active' : ''}`}
                                  onClick={() => { handleChangeRole(m.user.id, r); setOpenRoleMenu(null); }}
                                >
                                  {r === m.role && <span className="role-dropdown-check">✓</span>}
                                  {MEMBER_ROLE_LABELS[r]}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className={`role-badge role-badge-${m.role.toLowerCase()}`}>
                          {MEMBER_ROLE_LABELS[m.role] || m.role}
                        </span>
                      )}
                    </div>
                  </div>
                  {canManage && (
                    <button
                      className="btn-secondary icon-btn"
                      style={{ color: '#c53030' }}
                      onClick={() => handleRemoveMember(m.user.id)}
                      title="Quitar miembro"
                      aria-label="Quitar miembro"
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="tasks-section">
          <div className="tasks-section-header">
            <h2>Tareas ({tasks.length})</h2>
            <div className="tasks-section-actions">
              <ColumnPickerMenu
                columns={COLUMNAS_TAREAS}
                visible={columnPrefs.visible}
                pinned={columnPrefs.pinned}
                maxPinned={columnPrefs.maxPinned}
                fixedLabel="Título"
                onApply={async (keys, fijas) => {
                  const guardado = await columnPrefs.set(keys, fijas);
                  if (!guardado) showToast('Se aplicó en este navegador, pero no se pudo guardar en tu cuenta.', 'error');
                }}
              />
              <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
              <button
                className="btn-secondary"
                onClick={() => navigate(`/projects/${project.id}/tasks`)}
              >
                Ver tablero Kanban
              </button>
              <button
                className={`auth-btn ${isViewer ? 'btn-disabled' : ''}`}
                onClick={() => {
                  if (!isViewer) setCreandoTarea(true);
                }}
                disabled={isViewer}
                title={isViewer ? 'Los observadores no pueden crear tareas' : ''}
              >
                + Nueva tarea
              </button>
            </div>
          </div>

          <ChipsFiltros cf={cf} />

          {tasks.length === 0 ? (
            <div className="empty-state" style={{ padding: '32px' }}>
              <p>No hay tareas en este proyecto</p>
            </div>
          ) : (
            <div className="tasks-table-wrapper">
              <table className="tasks-table resizable-table" ref={tablaRef} data-fijas={columnPrefs.fijas}>
                <thead>
                  <tr>
                    <th {...thProps('id')} className="sortable-th tasks-table-id">
                      # <ColumnFilter cf={cf} col="id" etiqueta="#" orden={ordenDe('id')} />
                    </th>
                    <th {...thProps('title')}>
                      Título <ColumnFilter cf={cf} col="title" orden={ordenDe('title')} />
                    </th>
                    {columnasVisibles.map((k) => {
                      const col = COLUMNAS_TAREAS.find((c) => c.key === k)!;
                      return (
                        <th key={k} {...thProps(k)} className={`sortable-th col-proy-${k}`}>
                          {col.label}{' '}
                          {k === 'people'
                            ? <ColumnFilter cf={cf} col="persona" tambien="yoSoy" etiqueta={col.label} orden={ordenDe(k)} />
                            : <ColumnFilter cf={cf} col={k} orden={ordenDe(k)} />}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {tareasOrdenadas.length === 0 && (
                    <FilaSinResultados columnas={columnasVisibles.length + 2} mensaje="No hay tareas que coincidan con los filtros." onLimpiar={cf.limpiar} />
                  )}
                  {tareasOrdenadas.map((task) => (
                    <tr
                      key={task.id}
                      className="tasks-table-row"
                      onClick={() => abrirTarea(task.id)}
                    >
                      <td className="tasks-table-id">{task.id}</td>
                      <td className="tasks-table-title">{task.title}</td>
                      {columnasVisibles.map((k) => (
                        <td
                          key={k}
                          className={
                            k === 'startDate' || k === 'endDate'
                                ? 'tasks-table-date'
                                : undefined
                          }
                        >
                          {celdaTarea(k, task)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {tasks.length > 0 && columnasVisibles.includes('people') && <LeyendaPersonas />}
        </div>
      </div>

      {tareaAbierta !== null && !Number.isNaN(tareaAbierta) && (
        <TaskDetailModal taskId={tareaAbierta} onClose={() => abrirTarea(null)} onChanged={loadData} />
      )}

      {creandoTarea && (
        <CreateTaskModal projectId={project.id} onClose={() => setCreandoTarea(false)} onCreated={loadData} />
      )}

      {showAddModal && (
        <div className="modal-overlay" onClick={() => setShowAddModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Agregar miembro al proyecto</h3>
              <button className="modal-close" onClick={() => setShowAddModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              {addError && <div className="form-error">{addError}</div>}
              <div className="form-group">
                <label>Usuario</label>
                <select
                  value={selectedUserId || ''}
                  onChange={(e) => setSelectedUserId(Number(e.target.value))}
                >
                  <option value="">Seleccionar usuario...</option>
                  {availableUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.fullName} ({u.email})
                    </option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label>Rol en el proyecto</label>
                <select
                  value={selectedRole}
                  onChange={(e) => setSelectedRole(e.target.value)}
                >
                  {MEMBER_ROLE_OPTIONS.map((r) => (
                    <option key={r} value={r}>{MEMBER_ROLE_LABELS[r]}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setShowAddModal(false)}>
                Cancelar
              </button>
              <button
                className="auth-btn"
                onClick={handleAddMember}
                disabled={!selectedUserId || addLoading}
              >
                {addLoading ? 'Agregando...' : 'Agregar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showEditModal && (
        <div className="modal-overlay" onClick={() => setShowEditModal(false)}>
          <div className="modal modal-lg" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Editar proyecto</h3>
              <button className="modal-close" onClick={() => setShowEditModal(false)}>✕</button>
            </div>
            <div className="modal-body">
              {editError && <div className="form-error">{editError}</div>}
              <div className="form-group">
                <label>Nombre del proyecto</label>
                <input
                  type="text"
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                  placeholder="Ej: Landings Q3"
                />
              </div>
              <div className="form-group">
                <label>Descripción</label>
                <textarea
                  className="form-textarea"
                  value={editForm.description}
                  onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                  rows={3}
                  placeholder="Describe el objetivo del proyecto..."
                />
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label>Fecha de inicio</label>
                  <DateInput
                    value={editForm.startDate}
                    onChange={(v) => setEditForm({ ...editForm, startDate: v })}
                  />
                </div>
                <div className="form-group">
                  <label>Fecha de fin</label>
                  <DateInput
                    value={editForm.endDate}
                    onChange={(v) => setEditForm({ ...editForm, endDate: v })}
                  />
                </div>
              </div>
              <div className="form-group">
                <label>Estado</label>
                <select
                  value={editForm.status}
                  onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                >
                  <option value="ACTIVE">Activo</option>
                  <option value="ON_HOLD">En pausa</option>
                  <option value="COMPLETED">Completado</option>
                  <option value="CANCELLED">Cancelado</option>
                </select>
              </div>
            </div>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setShowEditModal(false)}>
                Cancelar
              </button>
              <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined}
                className="auth-btn"
                onClick={handleUpdateProject}
                disabled={fechasMalas.hay || !editForm.name.trim() || editLoading}
              >
                {editLoading ? 'Guardando...' : 'Guardar cambios'}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmandoEliminarMiembro !== null && (
        <ConfirmDialog
          title="Eliminar miembro"
          message="¿Estás seguro de eliminar este miembro del proyecto?"
          confirmLabel="Eliminar"
          danger
          onConfirm={confirmarEliminarMiembro}
          onCancel={() => setConfirmandoEliminarMiembro(null)}
        />
      )}

      {confirmandoEliminarProyecto && (
        <ConfirmDialog
          title="Eliminar proyecto"
          message="¿Estás seguro de eliminar este proyecto? Esta acción no se puede deshacer."
          confirmLabel="Eliminar proyecto"
          danger
          onConfirm={confirmarEliminarProyecto}
          onCancel={() => setConfirmandoEliminarProyecto(false)}
        />
      )}
    </div>
    </RegistroFechasContext.Provider>
  );
}
