import { api } from './auth.service';
import type {
  FilaImportarGuardia,
  GuardiaListado,
  GuardiaListadoForm,
  ResultadoImportacionGuardias,
  ResultadoSembrado,
} from '../types/guardiasListado';
import type { MotivoSalida } from './padron.service';

/** Listado de personal de seguridad: el mismo padrón único de RRHH, visto desde Operaciones y Custodias (sección OPERACIONES). */
const BASE = '/operaciones/guardias-listado';

export interface OpcionGuardia {
  name: string;
  cedula: string;
  sinCedula: boolean;
  status: string;
}

export const getGuardiasListado = (): Promise<GuardiaListado[]> => api.get(BASE).then((r) => r.data);

/** Guardias activos para los selectores (puestos, viajes, armas…). */
export const getOpcionesGuardias = (): Promise<OpcionGuardia[]> => api.get(`${BASE}/opciones`).then((r) => r.data);

const cuerpo = (f: Partial<GuardiaListadoForm>) => ({ ...f });

export const crearGuardiaListado = (f: GuardiaListadoForm): Promise<{ id: number }> => api.post(BASE, cuerpo(f)).then((r) => r.data);

export const editarGuardiaListado = (id: number, f: Partial<GuardiaListadoForm>): Promise<{ ok: boolean }> =>
  api.patch(`${BASE}/${id}`, cuerpo(f)).then((r) => r.data);

/** Salida con fecha real (AAAA-MM-DD, no futura) y motivo de la lista de RRHH. */
export const darDeBajaGuardiaListado = (id: number, b: { fecha: string; motivoId: number; notas?: string }): Promise<{ ok: boolean }> =>
  api.post(`${BASE}/${id}/baja`, b).then((r) => r.data);

/** Motivos de salida activos (Operaciones puede no tener permiso de RRHH, por eso no usa el endpoint de RRHH). */
export const getMotivosSalidaListado = (): Promise<MotivoSalida[]> => api.get(`${BASE}/motivos-salida`).then((r) => r.data);

export const reactivarGuardiaListado = (id: number): Promise<{ ok: boolean }> => api.post(`${BASE}/${id}/reactivar`).then((r) => r.data);

/** Con `simular` solo dice qué haría (vista previa) sin guardar nada. */
export const importarGuardiasListado = (filas: FilaImportarGuardia[], simular: boolean): Promise<ResultadoImportacionGuardias> =>
  api.post(`${BASE}/importar`, { filas, simular }).then((r) => r.data);

export const sembrarGuardiasListado = (): Promise<ResultadoSembrado> => api.post(`${BASE}/sembrar`).then((r) => r.data);
