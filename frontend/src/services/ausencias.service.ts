import { api } from './auth.service';
import type { AusenciaRegistrada, MotivoAusencia, SugerenciaReemplazo } from '../types/bitacoras';

const BASE = '/contratacion-publica/ausencias';

export interface NuevaAusencia {
  puestoId: number;
  cedula: string;
  fecha?: string;
  motivo: MotivoAusencia;
  hora?: string | null;
  nota?: string | null;
  reemplazoCedula?: string | null;
  reemplazoNombre?: string | null;
}

/** Quién podría cubrir a un guardia ese día (solo sugiere). */
export const getSugerenciasAusencia = (puestoId: number, cedula: string, fecha?: string): Promise<SugerenciaReemplazo[]> =>
  api.get(`${BASE}/sugerencias`, { params: { puestoId, cedula, ...(fecha ? { fecha } : {}) } }).then((r) => r.data);

export const registrarAusencia = (d: NuevaAusencia): Promise<AusenciaRegistrada> => api.post(BASE, d).then((r) => r.data);

export const cubrirAusencia = (id: number, reemplazoCedula: string, reemplazoNombre: string): Promise<AusenciaRegistrada> =>
  api.post(`${BASE}/${id}/cubrir`, { reemplazoCedula, reemplazoNombre }).then((r) => r.data);

export const anularAusencia = (id: number, nota?: string): Promise<AusenciaRegistrada> =>
  api.post(`${BASE}/${id}/anular`, { nota }).then((r) => r.data);

/** Un guardia del listado propio de Operaciones que está libre (o con un turno que no choca) en un día. */
export interface GuardiaLibre {
  cedula: string | null;
  nombre: string;
  /** LIBRE = sin turno de trabajo ese día; COMPATIBLE = tiene un turno que no choca con el que se cubre. */
  tipo: 'LIBRE' | 'COMPATIBLE' | 'SIN_CEDULA';
  turnoHoy: string;
  horasSemana: number;
  turnosSinHoras: number;
  aviso: string | null;
  /** Solo al buscar reemplazo: horas SEGUIDAS que sumaría si pasan de 12 (se junta con su turno); si no, null. Es un aviso, no un bloqueo. */
  horasSeguidas: number | null;
  puedeAsignar: boolean;
}

export interface LibresDelDia {
  fecha: string;
  semana: { desde: string; hasta: string };
  puestoNombre: string | null;
  guardiaNombre: string | null;
  /** «06:00–14:00» del turno que se cubre, si se conoce. */
  turnoACubrir: string | null;
  guardias: GuardiaLibre[];
}

/**
 * Quién está libre un día (para «Libres hoy») o, con `puestoId` + `cedula`, quién podría cubrir esa falta
 * («Buscar reemplazo»). Solo consulta.
 */
export const getLibresDelDia = (fecha?: string, puestoId?: number, cedula?: string): Promise<LibresDelDia> =>
  api
    .get(`${BASE}/libres`, { params: { ...(fecha ? { fecha } : {}), ...(puestoId && cedula ? { puestoId, cedula } : {}) } })
    .then((r) => r.data);

/** «No llegó» registradas (sin las anuladas). Sin `desde`, solo las de los últimos 30 días. */
export const getAusencias = (desde?: string): Promise<AusenciaRegistrada[]> =>
  api.get(BASE, { params: desde ? { desde } : {} }).then((r) => r.data);
