import { api } from './auth.service';

/**
 * Plan de cuentas por empresa (Contabilidad, M-060). Cada empresa emisora tiene el suyo. Una cuenta no se borra: se desactiva,
 * y el último cambio (alta, edición, importación…) se puede deshacer.
 */

export type TipoCuenta = 'ACTIVO' | 'PASIVO' | 'PATRIMONIO' | 'INGRESOS' | 'COSTOS_GASTOS' | 'ORDEN';

export interface Cuenta {
  id: number;
  codigo: string;
  nombre: string;
  tipo: TipoCuenta;
  tipoEtiqueta: string;
  nivel: number;
  padreId: number | null;
  padreCodigo: string | null;
  /** true = solo agrupa otras cuentas; false = de movimiento (la que recibe gastos). */
  esGrupo: boolean;
  activa: boolean;
  clase: string | null;
  /** Categorías de gasto que usan esta cuenta. */
  categorias: number;
  hijas: number;
  hijasActivas: number;
}

export interface PlanCuentas {
  empresa: { id: number; nombre: string; activo: boolean };
  tipos: { clave: TipoCuenta; etiqueta: string }[];
  cuentas: Cuenta[];
  resumen: { total: number; grupos: number; movimiento: number; inactivas: number };
  ultimoCambio: { id: number; accion: string; resumen: string; fecha: string } | null;
}

export interface CuentaForm {
  emisorId: number;
  codigo: string;
  nombre: string;
  tipo?: TipoCuenta | '';
  padreId: number | null;
  esGrupo: boolean;
}

export interface VistaPreviaPlan {
  empresa: { id: number; nombre: string };
  resumen: { filas: number; nuevas: number; cambios: number; sinCambios: number; errores: number };
  nuevas: { fila: number; codigo: string; nombre: string; tipo: string; padre: string | null; esGrupo: boolean }[];
  cambios: { fila: number; codigo: string; nombre: string; diferencias: { campo: string; antes: string; despues: string }[] }[];
  errores: { fila: number; codigo: string; mensaje: string }[];
  puedeAplicar: boolean;
}

export interface CategoriaCuenta {
  categoria: string;
  etiqueta: string;
  cuenta: { id: number; codigo: string; nombre: string; activa: boolean } | null;
  sugerida: { id: number; codigo: string; nombre: string } | null;
}

const BASE = '/contabilidad/plan-cuentas';

export const getPlanCuentas = (emisorId: number): Promise<PlanCuentas> => api.get(BASE, { params: { emisorId } }).then((r) => r.data);
export const crearCuenta = (d: CuentaForm): Promise<Cuenta> => api.post(BASE, d).then((r) => r.data);
export const editarCuenta = (id: number, d: CuentaForm): Promise<Cuenta> => api.put(`${BASE}/${id}`, d).then((r) => r.data);
export const cambiarActivaCuenta = (id: number, emisorId: number, activa: boolean): Promise<Cuenta> =>
  api.post(`${BASE}/${id}/${activa ? 'activar' : 'desactivar'}`, { emisorId }).then((r) => r.data);
export const deshacerPlan = (emisorId: number): Promise<{ deshecho: string }> => api.post(`${BASE}/deshacer`, { emisorId }).then((r) => r.data);

const MULTIPART = { headers: { 'Content-Type': 'multipart/form-data' } };
const formArchivo = (emisorId: number, archivo: File) => {
  const fd = new FormData();
  fd.append('emisorId', String(emisorId));
  fd.append('archivo', archivo);
  return fd;
};
export const vistaPreviaImportarPlan = (emisorId: number, archivo: File): Promise<VistaPreviaPlan> =>
  api.post(`${BASE}/importar/vista-previa`, formArchivo(emisorId, archivo), MULTIPART).then((r) => r.data);
export const importarPlan = (emisorId: number, archivo: File): Promise<{ nuevas: number; cambios: number; sinCambios: number; errores: number }> =>
  api.post(`${BASE}/importar`, formArchivo(emisorId, archivo), MULTIPART).then((r) => r.data);

/** Descarga el plan (con la hoja «Cómo llenarla»); sin cuentas sirve de modelo para armarlo. */
export const descargarPlanExcel = async (emisorId: number): Promise<{ blob: Blob; nombre: string }> => {
  const r = await api.get(`${BASE}/excel`, { params: { emisorId }, responseType: 'blob' });
  const m = /filename="?([^";]+)"?/.exec(String(r.headers['content-disposition'] ?? ''));
  return { blob: r.data, nombre: m?.[1] ?? 'plan-de-cuentas.xlsx' };
};

export const getCategoriasCuenta = (emisorId: number): Promise<{ empresa: { id: number; nombre: string }; hayPlan: boolean; categorias: CategoriaCuenta[] }> =>
  api.get(`${BASE}/categorias`, { params: { emisorId } }).then((r) => r.data);
export const guardarCategoriasCuenta = (emisorId: number, asignaciones: { categoria: string; cuentaId: number | null }[]) =>
  api.put(`${BASE}/categorias`, { emisorId, asignaciones }).then((r) => r.data);

export const TIPO_CUENTA_COLOR: Record<TipoCuenta, string> = {
  ACTIVO: '#2b6cb0', PASIVO: '#c05621', PATRIMONIO: '#6b46c1', INGRESOS: '#2f855a', COSTOS_GASTOS: '#c53030', ORDEN: '#718096',
};
