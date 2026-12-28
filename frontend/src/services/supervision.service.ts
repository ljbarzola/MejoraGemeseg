import { api } from './auth.service';
import type {
  CandidatoSupervisor,
  ConfigSupervision,
  CumplimientoSupervision,
  Cronograma,
  CronogramaResumen,
  DetalleSupervisor,
  GuardiaPresente,
  ListaSupervisores,
  MiCamioneta,
  MisVisitasHoy,
  PersonaSupervisor,
  PropuestaCronograma,
  PuestoFijo,
  Recorrido,
  RecorridosDelDia,
  SinVisita,
  Ubicacion,
  UsuarioEnlazable,
  VisitaSupervision,
  YoSupervision,
} from '../types/supervision';

const BASE = '/contratacion-publica/supervision';

export const getCandidatosSupervisor = (): Promise<CandidatoSupervisor[]> =>
  api.get(`${BASE}/candidatos`).then((r) => r.data);

export const getCronogramas = (contratoId?: number): Promise<CronogramaResumen[]> =>
  api.get(`${BASE}/cronogramas`, { params: { contratoId } }).then((r) => r.data);

export const getCronograma = (id: number): Promise<Cronograma> =>
  api.get(`${BASE}/cronogramas/${id}`).then((r) => r.data);

export const crearCronograma = (data: { contratoId: number; fechaInicio: string; fechaFin: string }): Promise<Cronograma> =>
  api.post(`${BASE}/cronogramas`, data).then((r) => r.data);

export const eliminarCronograma = (id: number) => api.delete(`${BASE}/cronogramas/${id}`);

export const editarPuntoCronograma = (
  id: number,
  puntoId: number,
  data: { supervisorUserId?: number | null; supervisorNombre?: string; supervisorGuardiaId?: number | null; jornada?: string },
): Promise<Cronograma> => api.patch(`${BASE}/cronogramas/${id}/puntos/${puntoId}`, data).then((r) => r.data);

export const reemplazarDiasPunto = (id: number, puntoId: number, fechas: string[]): Promise<Cronograma> =>
  api.put(`${BASE}/cronogramas/${id}/puntos/${puntoId}/dias`, { fechas }).then((r) => r.data);

export const getCronogramaExcelBlob = (id: number): Promise<Blob> =>
  api.get(`${BASE}/cronogramas/${id}/excel`, { responseType: 'blob' }).then((r) => r.data);

export const getMisVisitasHoy = (): Promise<MisVisitasHoy> => api.get(`${BASE}/mis-visitas-hoy`).then((r) => r.data);

export const getSinVisita = (dias = 7): Promise<SinVisita> => api.get(`${BASE}/sin-visita`, { params: { dias } }).then((r) => r.data);

export const getVisitas = (params: { puestoId?: number; desde?: string; hasta?: string } = {}): Promise<VisitaSupervision[]> =>
  api.get(`${BASE}/visitas`, { params }).then((r) => r.data);

export const registrarVisita = (data: {
  puestoId: number;
  guardiaPresente: GuardiaPresente;
  observacion?: string;
  fecha?: string;
  hora?: string;
  foto?: File | null;
  /** Ubicación de ESTE momento (null si el teléfono no la dio): no hay rastreo. */
  ubicacion?: (Ubicacion & { precisionM?: number }) | null;
}): Promise<VisitaSupervision> => {
  const form = new FormData();
  form.append('puestoId', String(data.puestoId));
  form.append('guardiaPresente', data.guardiaPresente);
  if (data.observacion?.trim()) form.append('observacion', data.observacion.trim());
  if (data.fecha) form.append('fecha', data.fecha);
  if (data.hora) form.append('hora', data.hora);
  if (data.ubicacion) {
    form.append('lat', String(data.ubicacion.lat));
    form.append('lng', String(data.ubicacion.lng));
    if (data.ubicacion.precisionM !== undefined) form.append('precisionM', String(Math.round(data.ubicacion.precisionM)));
  }
  if (data.foto) form.append('foto', data.foto);
  return api.post(`${BASE}/visitas`, form, { headers: { 'Content-Type': 'multipart/form-data' } }).then((r) => r.data);
};

export const eliminarVisita = (id: number) => api.delete(`${BASE}/visitas/${id}`);

/** La foto se pide con la sesión: se baja como imagen y se muestra desde una URL temporal. */
export const getFotoVisitaBlob = (id: number): Promise<Blob> =>
  api.get(`${BASE}/visitas/${id}/foto`, { responseType: 'blob' }).then((r) => r.data);

// ---------------------------------------------------------------- Supervisores, puestos fijos, cumplimiento y camioneta (2026-12-15)

export const getYoSupervision = (): Promise<YoSupervision> => api.get(`${BASE}/yo`).then((r) => r.data);

export const getSupervisores = (): Promise<ListaSupervisores> => api.get(`${BASE}/supervisores`).then((r) => r.data);

export const getPersonasSupervisor = (): Promise<PersonaSupervisor[]> => api.get(`${BASE}/personas`).then((r) => r.data);
export const getSupervisoresDePuesto = (puestoId: number): Promise<{ asignados: { guardiaId: number; nombre: string }[]; sinEnlazar: string[] }> => api.get(`${BASE}/puestos/${puestoId}/supervisores`).then((r) => r.data);
export const fijarSupervisoresDePuesto = (puestoId: number, guardiaIds: number[], sinEnlazar: string[]) => api.put(`${BASE}/puestos/${puestoId}/supervisores`, { guardiaIds, sinEnlazar }).then((r) => r.data);

export const getUsuariosParaEnlazar = (): Promise<UsuarioEnlazable[]> => api.get(`${BASE}/supervisores/usuarios`).then((r) => r.data);

export const getSupervisor = (id: number): Promise<DetalleSupervisor> => api.get(`${BASE}/supervisores/${id}`).then((r) => r.data);

export const guardarPerfilSupervisor = (
  id: number,
  data: { provincia?: string | null; ciudad?: string | null; userId?: number | null },
): Promise<DetalleSupervisor> => api.patch(`${BASE}/supervisores/${id}/perfil`, data).then((r) => r.data);

export const asignarPuestos = (id: number, puestoIds: number[]): Promise<DetalleSupervisor> =>
  api.post(`${BASE}/supervisores/${id}/puestos`, { puestoIds }).then((r) => r.data);

export const quitarPuestoSupervisor = (id: number, puestoId: number): Promise<DetalleSupervisor | null> =>
  api.delete(`${BASE}/supervisores/${id}/puestos/${puestoId}`).then((r) => r.data || null);

export const getPuestosFijos = (): Promise<PuestoFijo[]> => api.get(`${BASE}/puestos`).then((r) => r.data);

export const fijarUbicacionPuesto = (puestoId: number, ubicacion: Ubicacion) => api.put(`${BASE}/puestos/${puestoId}/ubicacion`, ubicacion);

export const quitarUbicacionPuesto = (puestoId: number) => api.delete(`${BASE}/puestos/${puestoId}/ubicacion`);

export const getConfigSupervision = (): Promise<ConfigSupervision> => api.get(`${BASE}/config`).then((r) => r.data);

export const guardarConfigSupervision = (data: { radioM?: number; diasSinVisita?: number; avisosActivos?: boolean }): Promise<ConfigSupervision> =>
  api.put(`${BASE}/config`, data).then((r) => r.data);

export const getCumplimientoSupervision = (dias = 30): Promise<CumplimientoSupervision> =>
  api.get(`${BASE}/cumplimiento`, { params: { dias } }).then((r) => r.data);

export const getPropuestaCronograma = (contratoId: number): Promise<PropuestaCronograma> =>
  api.get(`${BASE}/propuesta`, { params: { contratoId } }).then((r) => r.data);

export const getMiCamioneta = (): Promise<MiCamioneta> => api.get(`${BASE}/recorridos/mio`).then((r) => r.data);

export const getRecorridos = (fecha?: string): Promise<RecorridosDelDia> => api.get(`${BASE}/recorridos`, { params: { fecha } }).then((r) => r.data);

const formRecorrido = (data: { km: number; foto: File; ubicacion?: Ubicacion | null; vehiculo?: string }) => {
  const form = new FormData();
  form.append('km', String(data.km));
  if (data.vehiculo?.trim()) form.append('vehiculo', data.vehiculo.trim());
  if (data.ubicacion) {
    form.append('lat', String(data.ubicacion.lat));
    form.append('lng', String(data.ubicacion.lng));
  }
  form.append('foto', data.foto);
  return form;
};

export const registrarSalidaCamioneta = (data: { km: number; foto: File; ubicacion?: Ubicacion | null; vehiculo?: string }): Promise<Recorrido> =>
  api.post(`${BASE}/recorridos/salida`, formRecorrido(data), { headers: { 'Content-Type': 'multipart/form-data' } }).then((r) => r.data);

export const registrarLlegadaCamioneta = (id: number, data: { km: number; foto: File; ubicacion?: Ubicacion | null }): Promise<Recorrido> =>
  api.post(`${BASE}/recorridos/${id}/llegada`, formRecorrido(data), { headers: { 'Content-Type': 'multipart/form-data' } }).then((r) => r.data);

export const marcarUsoIndebido = (id: number, data: { usoIndebido: boolean; nota?: string }): Promise<Recorrido> =>
  api.patch(`${BASE}/recorridos/${id}/uso-indebido`, data).then((r) => r.data);

export const getFotoRecorridoBlob = (id: number, tipo: 'salida' | 'llegada'): Promise<Blob> =>
  api.get(`${BASE}/recorridos/${id}/foto/${tipo}`, { responseType: 'blob' }).then((r) => r.data);
