import { api } from './auth.service';
import type { UbicacionOportunidad } from './ventas.service';

export interface DireccionSalida {
  id: number;
  clienteId: number;
  nombre: string;
  direccion: string;
  lat: number | null;
  lng: number | null;
  porDefecto: boolean;
}

export interface DatosDireccion {
  nombre: string;
  direccion: string;
  lat: number | null;
  lng: number | null;
  porDefecto?: boolean;
}

/** El punto de salida de un viaje (todo en null = sin punto). */
export interface PuntoSalida {
  direccionId: number | null;
  lat: number | null;
  lng: number | null;
}

const base = '/custodias-direcciones';

export const getDireccionesSalida = (clienteId: number) =>
  api.get(`${base}/cliente/${clienteId}`).then((r) => r.data as DireccionSalida[]);
export const crearDireccionSalida = (clienteId: number, datos: DatosDireccion) =>
  api.post(`${base}/cliente/${clienteId}`, datos).then((r) => r.data as DireccionSalida[]);
export const editarDireccionSalida = (id: number, datos: DatosDireccion) =>
  api.patch(`${base}/${id}`, datos).then((r) => r.data as DireccionSalida[]);
export const direccionSalidaPorDefecto = (id: number) =>
  api.post(`${base}/${id}/por-defecto`).then((r) => r.data as DireccionSalida[]);
export const quitarDireccionSalida = (id: number) =>
  api.post(`${base}/${id}/quitar`).then((r) => r.data as DireccionSalida[]);
export const restaurarDireccionSalida = (id: number, comoDefecto: boolean) =>
  api.post(`${base}/${id}/restaurar`, {}, { params: comoDefecto ? { defecto: '1' } : {} }).then((r) => r.data as DireccionSalida[]);
export const ordenarDireccionesSalida = (clienteId: number, ids: number[]) =>
  api.put(`${base}/cliente/${clienteId}/orden`, { ids }).then((r) => r.data as DireccionSalida[]);
export const getPuntoSalidaViaje = (custodiaId: number) =>
  api.get(`${base}/viaje/${custodiaId}`).then((r) => r.data as PuntoSalida);
export const buscarLugarCustodia = (q: string) =>
  api.get(`${base}/buscar-lugar`, { params: { q } }).then((r) => r.data as UbicacionOportunidad[]);
