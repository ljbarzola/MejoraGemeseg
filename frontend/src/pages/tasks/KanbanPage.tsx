import { useEffect, useState } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { getTasksByProject, getProject, updateTask } from '../../services/task.service';
import { getUser } from '../../services/auth.service';
import type { Task, TaskGrouped } from '../../types/task';
import { responsablesDe } from '../../types/task';
import { CeldaAvance } from '../../components/tasks/TareaCeldas';
import { STATUS_LABELS, PRIORITY_LABELS, PRIORITY_COLORS, STATUS_COLORS } from '../../types/task';
import TaskDetailModal from '../../components/tasks/TaskDetailModal';
import CreateTaskModal from '../../components/tasks/CreateTaskModal';
import { ChevronLeft, ChevronRight } from 'lucide-react';

const COLUMNS: (keyof TaskGrouped)[] = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'];

const NEXT_STATUS: Record<string, string> = {
  TODO: 'IN_PROGRESS',
  IN_PROGRESS: 'IN_REVIEW',
  IN_REVIEW: 'DONE',
};

const PREV_STATUS: Record<string, string> = {
  IN_PROGRESS: 'TODO',
  IN_REVIEW: 'IN_PROGRESS',
  DONE: 'IN_REVIEW',
};

export default function KanbanPage() {
  const { id: projectId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [project, setProject] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [tareaAbierta, setTareaAbierta] = useState<number | null>(null);
  const [creandoTarea, setCreandoTarea] = useState(false);
  const currentUser = getUser();

  const isViewer = project?.members?.some(
    (m: any) => m.user.email === currentUser?.email && m.role === 'VIEWER',
  );

  const loadData = async () => {
    if (!projectId) return;
    try {
      const [tasksData, projectData] = await Promise.all([
        getTasksByProject(Number(projectId)),
        getProject(Number(projectId)),
      ]);
      setTasks(tasksData);
      setProject(projectData);
    } catch {
      navigate('/projects');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    loadData();
  }, [projectId, location.key]);

  const grouped: TaskGrouped = {
    TODO: [],
    IN_PROGRESS: [],
    IN_REVIEW: [],
    DONE: [],
  };

  tasks.forEach((task) => {
    if (grouped[task.status as keyof TaskGrouped]) {
      grouped[task.status as keyof TaskGrouped].push(task);
    }
  });

  const handleMove = async (taskId: number, next: string) => {
    if (!next) return;
    try {
      await updateTask(taskId, { status: next });
      setTasks((prev) =>
        prev.map((t) => (t.id === taskId ? { ...t, status: next as Task['status'] } : t)),
      );
    } catch {
      // silent
    }
  };

  if (loading) return <div className="loading-state">Cargando tablero...</div>;
  if (!project) return null;

  return (
    <div className="page-container">
      <button className="btn-back" onClick={() => navigate(`/projects/${projectId}`)}>
        &larr; Volver al proyecto
      </button>

      <div className="page-header-row">
        <div>
          <p className="page-eyebrow">Tablero Kanban</p>
          <h1>{project.name}</h1>
        </div>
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

      <div className="kanban-board">
        {COLUMNS.map((col) => (
          <div key={col} className="kanban-column">
            <div
              className="kanban-column-header"
              style={{ borderBottomColor: STATUS_COLORS[col] }}
            >
              <span className="kanban-column-title">{STATUS_LABELS[col]}</span>
              <span className="kanban-column-count">{grouped[col].length}</span>
            </div>
            <div className="kanban-cards">
              {grouped[col].map((task) => (
                <div
                  key={task.id}
                  className="kanban-card"
                  onClick={() => setTareaAbierta(task.id)}
                >
                  <div className="kanban-card-header">
                    <span
                      className="kanban-priority"
                      style={{ backgroundColor: PRIORITY_COLORS[task.priority] }}
                    >
                      {PRIORITY_LABELS[task.priority]}
                    </span>
                    {task.endDate && (
                      <span className="kanban-due">
                        {new Date(task.endDate).toLocaleDateString('es-EC')}
                      </span>
                    )}
                  </div>
                  <h4 className="kanban-card-title">{task.title}</h4>
                  {task.description && (
                    <p className="kanban-card-desc">{task.description}</p>
                  )}
                  <div className="kanban-card-meta">
                    <span className="kanban-card-creador" title="Quién creó la tarea">
                      Creado por <strong>{task.createdBy?.fullName ?? '—'}</strong>
                    </span>
                    {task.progress != null && <CeldaAvance progress={task.progress} />}
                  </div>
                  <div className="kanban-card-footer">
                    {responsablesDe(task).length > 0 ? (
                      <span className="kanban-assignees">
                        {responsablesDe(task).map((a) => {
                          const soyYo = a.user.id === currentUser?.id;
                          return (
                            <span key={a.user.id} className="kanban-assignee" title={soyYo ? `Tú — ${a.user.fullName}` : a.user.fullName}>
                              <span className={`kanban-avatar${soyYo ? ' kanban-avatar--yo' : ''}`}>
                                {a.user.fullName.charAt(0)}
                              </span>
                              {a.user.fullName}
                            </span>
                          );
                        })}
                      </span>
                    ) : (
                      <span className="kanban-unassigned">Sin responsable</span>
                    )}
                    {(PREV_STATUS[task.status] || NEXT_STATUS[task.status]) && !isViewer && (
                      <span className="kanban-card-acciones">
                        {PREV_STATUS[task.status] && (
                          <button
                            className="kanban-advance-btn kanban-back-btn"
                            title={`Mover a ${STATUS_LABELS[PREV_STATUS[task.status]]}`}
                            aria-label={`Mover «${task.title}» a ${STATUS_LABELS[PREV_STATUS[task.status]]}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleMove(task.id, PREV_STATUS[task.status]);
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
                              handleMove(task.id, NEXT_STATUS[task.status]);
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
              {grouped[col].length === 0 && (
                <div className="kanban-empty">Sin tareas</div>
              )}
            </div>
          </div>
        ))}
      </div>

      {tareaAbierta !== null && (
        <TaskDetailModal taskId={tareaAbierta} onClose={() => setTareaAbierta(null)} onChanged={loadData} />
      )}
      {creandoTarea && (
        <CreateTaskModal projectId={Number(projectId)} onClose={() => setCreandoTarea(false)} onCreated={loadData} />
      )}
    </div>
  );
}
