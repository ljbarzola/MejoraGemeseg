import { api } from './auth.service';
import type { PaginatedProjects } from '../types/project';

/** Cifras de la cabecera de «Proyectos»: mismos proyectos que ve la lista (GET /projects/stats). */
export interface ResumenProyectosData {
  totalProjects: number;
  byStatus: { status: string; count: number }[];
  tasks: {
    total: number;
    completed: number;
    completionRate: number;
    byStatus: { status: string; count: number }[];
  };
}

export async function getResumenProyectos(): Promise<ResumenProyectosData> {
  const res = await api.get('/projects/stats');
  return res.data;
}

export async function createProject(data: {
  name: string;
  description?: string;
  startDate?: string;
  endDate?: string;
}) {
  const res = await api.post('/projects', data);
  return res.data;
}

export async function getProjects(params?: {
  status?: string;
  page?: number;
  pageSize?: number;
}): Promise<PaginatedProjects> {
  const res = await api.get('/projects', { params });
  return res.data;
}

/**
 * El listado viene paginado de 10 en 10: quien necesita TODOS los proyectos de la
 * persona (selector de proyecto, filtros) debe recorrer las páginas.
 */
export async function getAllProjects(): Promise<{ id: number; name: string }[]> {
  const primera = await getProjects({ page: 1 });
  let todos = primera.data;
  for (let pagina = 2; pagina <= primera.pagination.totalPages; pagina++) {
    const resto = await getProjects({ page: pagina });
    todos = todos.concat(resto.data);
  }
  return todos.map((p: any) => ({ id: p.id, name: p.name }));
}

export async function getProject(id: number) {
  const res = await api.get(`/projects/${id}`);
  return res.data;
}

export async function addMember(projectId: number, userId: number, role: string) {
  const res = await api.post(`/projects/${projectId}/members`, { userId, role });
  return res.data;
}

export async function removeMember(projectId: number, userId: number) {
  const res = await api.delete(`/projects/${projectId}/members/${userId}`);
  return res.data;
}

export async function updateMemberRole(projectId: number, userId: number, role: string) {
  const res = await api.patch(`/projects/${projectId}/members/${userId}/role`, { role });
  return res.data;
}

export async function updateProject(id: number, data: {
  name?: string;
  description?: string;
  startDate?: string | null;
  endDate?: string | null;
  status?: string;
}) {
  const res = await api.patch(`/projects/${id}`, data);
  return res.data;
}

export async function deleteProject(id: number) {
  const res = await api.delete(`/projects/${id}`);
  return res.data;
}
