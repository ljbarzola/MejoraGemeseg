import { api } from './auth.service';
import type {
  AlertaGuardia,
  BitacoraAppDelDia,
  CelularGuardia,
  ConsignaOficina,
  GuardiaHoy,
  GuardiaParaPin,
  ItemPropuesto,
  PinGuardia,
  PuestoApp,
  PuntoRonda,
} from '../types/guardia';

/** App del guardia vista desde la oficina (sección OPERACIONES). */
const BASE = '/operaciones/guardia';

// ---- Celulares y PIN ----

export const getCelularesGuardia = (): Promise<CelularGuardia[]> => api.get(`${BASE}/celulares`).then((r) => r.data);

/** Código de un solo uso (10 min) para vincular un celular. `puestoId` = celular fijo del puesto (opcional). */
export const crearCodigoCelularGuardia = (nombre: string, puestoId?: number | null): Promise<{ codigo: string; expiraEn: string }> =>
  api.post(`${BASE}/celulares/codigo`, { nombre, puestoId: puestoId ?? null }).then((r) => r.data);

export const vincularDeNuevoCelularGuardia = (id: number): Promise<{ codigo: string; expiraEn: string; nombre: string }> =>
  api.post(`${BASE}/celulares/${id}/codigo`).then((r) => r.data);

export const desvincularCelularGuardia = (id: number) => api.post(`${BASE}/celulares/${id}/desvincular`).then((r) => r.data);

/** «Eliminar»: lo desvincula si hacía falta y lo saca de la lista (sus registros siguen mostrando su nombre). */
export const eliminarCelularGuardia = (id: number) => api.post(`${BASE}/celulares/${id}/eliminar`).then((r) => r.data);

export const getPinesGuardia = (): Promise<PinGuardia[]> => api.get(`${BASE}/pines`).then((r) => r.data);

/** Guardias con turno en los puestos que usan la app, con si ya tienen PIN. */
export const getGuardiasParaPin = (): Promise<GuardiaParaPin[]> => api.get(`${BASE}/guardias`).then((r) => r.data);

/** Crea o cambia el PIN (si `pin` va vacío, se genera uno). El PIN solo se ve en esta respuesta. */
export const crearPinGuardia = (cedula: string, nombre: string, pin?: string): Promise<{ cedula: string; nombre: string; pin: string }> =>
  api.post(`${BASE}/pines`, { cedula, nombre, pin: pin || undefined }).then((r) => r.data);

export const quitarPinGuardia = (cedula: string) => api.delete(`${BASE}/pines/${encodeURIComponent(cedula)}`).then((r) => r.data);

// ---- Puestos: módulos, rondas y consignas ----

export const getPuestosApp = (): Promise<PuestoApp[]> => api.get(`${BASE}/puestos`).then((r) => r.data);

export const guardarModulosPuesto = (puestoId: number, data: { visitas: boolean; vehiculos: boolean; rondasCadaMin: number | null }): Promise<PuestoApp> =>
  api.put(`${BASE}/puestos/${puestoId}/modulos`, data).then((r) => r.data);

export const getPuntosRonda = (puestoId: number): Promise<PuntoRonda[]> => api.get(`${BASE}/puestos/${puestoId}/puntos`).then((r) => r.data);

export const crearPuntoRonda = (puestoId: number, data: { nombre: string; latitud?: number | null; longitud?: number | null; radioM?: number | null }): Promise<PuntoRonda> =>
  api.post(`${BASE}/puestos/${puestoId}/puntos`, data).then((r) => r.data);

export const editarPuntoRonda = (id: number, data: { nombre?: string; latitud?: number | null; longitud?: number | null; radioM?: number | null; activo?: boolean }): Promise<PuntoRonda> =>
  api.put(`${BASE}/puntos/${id}`, data).then((r) => r.data);

export const quitarPuntoRonda = (id: number) => api.delete(`${BASE}/puntos/${id}`).then((r) => r.data);

export const getConsignas = (puestoId?: number): Promise<ConsignaOficina[]> =>
  api.get(`${BASE}/consignas`, { params: puestoId ? { puestoId } : undefined }).then((r) => r.data);

export interface ConsignaForm {
  puestoId: number;
  titulo: string;
  texto: string;
  tipo: 'FIJA' | 'EVENTUAL';
  desde?: string | null;
  hasta?: string | null;
}

export const crearConsigna = (data: ConsignaForm): Promise<ConsignaOficina> => api.post(`${BASE}/consignas`, data).then((r) => r.data);

export const editarConsigna = (id: number, data: Partial<ConsignaForm> & { activa?: boolean }): Promise<ConsignaOficina> =>
  api.put(`${BASE}/consignas/${id}`, data).then((r) => r.data);

export const quitarConsigna = (id: number) => api.delete(`${BASE}/consignas/${id}`).then((r) => r.data);

// ---- Hoy, bitácora y alertas ----

/** Por puesto que usa la app: llegada/salida de cada guardia, última novedad o alerta, rondas. */
export const getGuardiaHoy = (fecha?: string): Promise<GuardiaHoy> =>
  api.get(`${BASE}/hoy`, { params: fecha ? { fecha } : undefined }).then((r) => r.data);

/** Lo que registraron los guardias en un puesto un día (la bitácora digital). */
export const getBitacoraApp = (puestoId: number, fecha: string): Promise<BitacoraAppDelDia> =>
  api.get(`${BASE}/bitacora`, { params: { puestoId, fecha } }).then((r) => r.data);

export const getFotoRegistro = (id: number): Promise<Blob> =>
  api.get(`${BASE}/registros/${id}/foto`, { responseType: 'blob' }).then((r) => r.data);

/** Alertas de pánico abiertas o en atención (la alarma de la oficina lo lee cada 15 s). */
export const getAlertasAbiertas = (): Promise<AlertaGuardia[]> => api.get(`${BASE}/alertas/abiertas`).then((r) => r.data);

export const atenderAlerta = (id: number): Promise<AlertaGuardia> => api.post(`${BASE}/alertas/${id}/atender`).then((r) => r.data);

export const cerrarAlerta = (id: number, nota: string): Promise<AlertaGuardia> =>
  api.post(`${BASE}/alertas/${id}/cerrar`, { nota }).then((r) => r.data);

// ---- Ítems que los guardias agregan a la lista de relevo ----

export const getItemsPropuestos = (puestoId: number): Promise<ItemPropuesto[]> =>
  api.get(`${BASE}/items-propuestos`, { params: { puestoId } }).then((r) => r.data);

export const aceptarItemPropuesto = (id: number): Promise<ItemPropuesto> => api.post(`${BASE}/items-propuestos/${id}/aceptar`).then((r) => r.data);

export const descartarItemPropuesto = (id: number): Promise<ItemPropuesto> => api.post(`${BASE}/items-propuestos/${id}/descartar`).then((r) => r.data);
