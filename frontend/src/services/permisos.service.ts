import { api } from './auth.service';
import type {
  DatosPermiso,
  ListaPermisos,
  PermisoFila,
  PorProvincia,
  ResponsablePermiso,
  ResumenPermisos,
  TipoPermiso,
} from '../types/permisos';

// Permisos de la empresa. Se ven desde Operaciones y desde Contratación Pública: la API decide con el permiso del
// módulo desde donde se abre la pantalla (cabecera X-Modulo, la pone el interceptor de auth.service).
const BASE = '/operaciones/permisos';
const MULTIPART = { timeout: 90_000, headers: { 'Content-Type': 'multipart/form-data' } };

export const getPermisos = (archivados = false): Promise<ListaPermisos> =>
  api.get(BASE, { params: archivados ? { archivados: true } : undefined }).then((r) => r.data);

export const crearPermiso = (d: DatosPermiso): Promise<PermisoFila> => api.post(BASE, d).then((r) => r.data);

export const actualizarPermiso = (id: number, d: Omit<DatosPermiso, 'tipoId'>): Promise<PermisoFila> =>
  api.patch(`${BASE}/${id}`, d).then((r) => r.data);

export const archivarPermiso = (id: number, archivar: boolean) =>
  api.post(`${BASE}/${id}/${archivar ? 'archivar' : 'restaurar'}`, {}).then((r) => r.data);

export const getTiposPermiso = (): Promise<TipoPermiso[]> => api.get(`${BASE}/tipos`).then((r) => r.data);

export const getResponsablesPermiso = (): Promise<ResponsablePermiso[]> => api.get(`${BASE}/responsables`).then((r) => r.data);

export const getPorProvincia = (): Promise<PorProvincia> => api.get(`${BASE}/por-provincia`).then((r) => r.data);

export const guardarUmbralPuestos = (umbral: number): Promise<{ umbral: number }> =>
  api.put(`${BASE}/umbral-puestos`, { umbral }).then((r) => r.data);

export const getResumenPermisos = (): Promise<ResumenPermisos> => api.get(`${BASE}/resumen`).then((r) => r.data);

export const subirArchivoPermiso = (id: number, archivo: File): Promise<PermisoFila> => {
  const f = new FormData();
  f.append('archivo', archivo);
  return api.post(`${BASE}/${id}/archivo`, f, MULTIPART).then((r) => r.data);
};

/** El PDF con la sesión (un enlace directo no lleva el token). */
export const bajarArchivoPermiso = (id: number): Promise<Blob> =>
  api.get(`${BASE}/${id}/archivo`, { responseType: 'blob' }).then((r) => r.data);
