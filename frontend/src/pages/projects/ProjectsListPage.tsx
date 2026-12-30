import { conUnidad } from '../../utils/plural';
import { useEffect, useState } from 'react';
import { useCompany } from '../../contexts/ThemeContext';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { getProjects, getResumenProyectos, type ResumenProyectosData } from '../../services/project.service';
import type { Project } from '../../types/project';
import { Plus } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import ResumenProyectos from '../../components/projects/ResumenProyectos';

const STATUS_COLORS: Record<string, string> = {
  ACTIVE: '#22c55e',
  ON_HOLD: '#f59e0b',
  COMPLETED: '#3b82f6',
  CANCELLED: '#ef4444',
};

const STATUS_LABELS: Record<string, string> = {
  ACTIVE: 'Activo',
  ON_HOLD: 'En pausa',
  COMPLETED: 'Completado',
  CANCELLED: 'Cancelado',
};

export default function ProjectsListPage() {
  const { theme } = useCompany();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [projects, setProjects] = useState<Project[]>([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState(searchParams.get('status') || '');
  // Cifras de la cabecera (2026-12-29): mismos proyectos que la lista; antes en Administración → «Panel de proyectos».
  const [resumen, setResumen] = useState<ResumenProyectosData | null>(null);

  useEffect(() => {
    loadProjects();
  }, [searchParams]);

  useEffect(() => {
    getResumenProyectos().then(setResumen).catch(() => setResumen(null));
  }, []);

  async function loadProjects() {
    setLoading(true);
    try {
      const page = parseInt(searchParams.get('page') || '1');
      const status = searchParams.get('status') || undefined;
      // 12 por página: llena 3 o 4 columnas en filas completas (con 10 quedaba una fila coja y
      // una segunda página casi vacía).
      const res = await getProjects({ status, page, pageSize: 12 });
      setProjects(res.data);
      setPagination(res.pagination);
    } catch {
      // error handling silencioso
    } finally {
      setLoading(false);
    }
  }

  function handleFilterChange(status: string) {
    setFilter(status);
    const params = new URLSearchParams(searchParams);
    if (status) {
      params.set('status', status);
    } else {
      params.delete('status');
    }
    params.delete('page');
    setSearchParams(params);
  }

  function handlePageChange(page: number) {
    const params = new URLSearchParams(searchParams);
    params.set('page', String(page));
    setSearchParams(params);
  }

  return (
    <div className="page-container">
      <PageHeader
        eyebrow={theme.name}
        title="Proyectos"
        actions={
          <button className="auth-btn" onClick={() => navigate('/projects/new')}>
            <Plus size={16} aria-hidden="true" /> Nuevo proyecto
          </button>
        }
      />

      {/* El filtro por estado es la leyenda de la dona (reemplaza a las pastillas con punto de color). */}
      {resumen && <ResumenProyectos datos={resumen} estado={filter} onEstado={handleFilterChange} />}

      {loading ? (
        <div className="loading-state">Cargando proyectos...</div>
      ) : projects.length === 0 ? (
        <div className="empty-state">
          <p>No hay proyectos{filter ? ` con estado "${STATUS_LABELS[filter]}"` : ''}</p>
          <button className="auth-btn" onClick={() => navigate('/projects/new')}>
            Crear primer proyecto
          </button>
        </div>
      ) : (
        <>
          <div className="project-count">{pagination.total} proyecto(s) encontrado(s)</div>
          <div className="project-grid">
            {projects.map((project) => (
              <div
                key={project.id}
                className="project-card"
                onClick={() => navigate(`/projects/${project.id}`)}
              >
                <div className="project-card-header">
                  <h3>{project.name}</h3>
                  <span
                    className="status-badge"
                    style={{
                      backgroundColor: STATUS_COLORS[project.status] + '20',
                      color: STATUS_COLORS[project.status],
                    }}
                  >
                    {STATUS_LABELS[project.status]}
                  </span>
                </div>
                {project.description && (
                  <p className="project-card-desc">{project.description}</p>
                )}
                <div className="project-card-meta">
                  <span>{conUnidad(project._count.tasks, 'tarea', 'tareas')}</span>
                  <span>{project._count.members} miembros</span>
                  {project.endDate && (
                    <span>
                      Vence {new Date(project.endDate).toLocaleDateString('es-EC')}
                    </span>
                  )}
                </div>
                <div className="project-card-footer">
                  <span className="project-card-owner truncate" title={`Creado por ${project.createdBy.fullName}`}>
                    Creado por {project.createdBy.fullName}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {pagination.totalPages > 1 && (
            <div className="pagination">
              <button
                className="pagination-btn"
                disabled={pagination.page <= 1}
                onClick={() => handlePageChange(pagination.page - 1)}
              >
                Anterior
              </button>
              <span className="pagination-info">
                Página {pagination.page} de {pagination.totalPages}
              </span>
              <button
                className="pagination-btn"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => handlePageChange(pagination.page + 1)}
              >
                Siguiente
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
