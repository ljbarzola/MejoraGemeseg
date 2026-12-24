import { api } from './auth.service';
import type { PuestoConUbicacion, PuntualidadHoy, PuntualidadResumen } from '../types/llegadas';

const BASE = '/contratacion-publica/llegadas';

// Marcar la llegada ya no se hace desde la oficina: lo hace el guardia en su app (/guardia, guardiaApp.service.ts).

export const getPuntualidadHoy = (fecha?: string): Promise<PuntualidadHoy> =>
  api.get(`${BASE}/hoy`, { params: { fecha } }).then((r) => r.data);

export const getPuntualidadResumen = (desde: string, hasta: string, tipo?: string): Promise<PuntualidadResumen> =>
  api.get(`${BASE}/resumen`, { params: { desde, hasta, ...(tipo ? { tipo } : {}) } }).then((r) => r.data);

export const getConfigLlegadas = (): Promise<{ toleranciaMin: number }> =>
  api.get(`${BASE}/config`).then((r) => r.data);

export const guardarConfigLlegadas = (toleranciaMin: number): Promise<{ toleranciaMin: number }> =>
  api.put(`${BASE}/config`, { toleranciaMin }).then((r) => r.data);

export const getPuestosConUbicacion = (): Promise<PuestoConUbicacion[]> =>
  api.get(`${BASE}/puestos`).then((r) => r.data);

export const guardarUbicacionPuesto = (puestoId: number, data: { latitud: number; longitud: number; radioM?: number }) =>
  api.put(`${BASE}/puestos/${puestoId}/ubicacion`, data).then((r) => r.data);

export const activarControlPuesto = (puestoId: number, activo: boolean) =>
  api.put(`${BASE}/puestos/${puestoId}/control`, { activo }).then((r) => r.data);

export const quitarUbicacionPuesto = (puestoId: number) =>
  api.delete(`${BASE}/puestos/${puestoId}/ubicacion`).then((r) => r.data);
