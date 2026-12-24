import { api } from './auth.service';
import type {
  ArmaOpcion,
  DatosTipo,
  Documento,
  DocumentoVigente,
  EntidadOpcion,
  FilaProvincia,
  ListaDocumentos,
  ResponsableDocumento,
  ResumenDocumentos,
  TipoDocumento,
  VersionDocumento,
} from '../types/documentos';

const BASE = '/documentos';
const MULTIPART = { timeout: 90_000, headers: { 'Content-Type': 'multipart/form-data' } };

/** Lo que guarda la ventana «Nuevo documento» / «Actualizar». Los textos vacíos se mandan vacíos (quitan el dato). */
export interface DatosDocumento {
  tipoId?: number;
  nombre: string;
  alcance?: string;
  provincia: string;
  entidadId: string;
  armaId: string;
  numero: string;
  emisor: string;
  emitidoEl: string;
  venceEl: string;
  responsableId: string;
  notas: string;
  enlace: string;
  renovarDesde?: string;
  repetirCadaMeses?: string;
}

function formulario(d: DatosDocumento, archivo: File | null): FormData {
  const f = new FormData();
  (Object.keys(d) as (keyof DatosDocumento)[]).forEach((k) => {
    const v = d[k];
    if (v !== undefined) f.append(k, String(v));
  });
  if (archivo) f.append('archivo', archivo);
  return f;
}

export const getDocumentos = (): Promise<ListaDocumentos> => api.get(BASE).then((r) => r.data);
export const getDocumento = (id: number): Promise<Documento> => api.get(`${BASE}/${id}`).then((r) => r.data);
export const getTiposDocumento = (): Promise<TipoDocumento[]> => api.get(`${BASE}/tipos`).then((r) => r.data);
export const crearTipoDocumento = (d: DatosTipo): Promise<TipoDocumento> => api.post(`${BASE}/tipos`, d).then((r) => r.data);
export const actualizarTipoDocumento = (id: number, d: DatosTipo): Promise<TipoDocumento> => api.put(`${BASE}/tipos/${id}`, d).then((r) => r.data);

export interface UsoTipo { documentos: number; pedidos: number; reglas: number }
export interface MovidoTipo { documentos: number[]; pedidos: number[]; reglas: number[]; sinTitulo: number[] }
export const getUsoTipoDocumento = (id: number): Promise<UsoTipo> => api.get(`${BASE}/tipos/${id}/uso`).then((r) => r.data);
export const eliminarTipoDocumento = (id: number, reemplazarPor: number | null): Promise<MovidoTipo> =>
  api.delete(`${BASE}/tipos/${id}`, { params: reemplazarPor ? { reemplazarPor } : undefined }).then((r) => r.data);
export const restaurarTipoDocumento = (id: number, movido: MovidoTipo) =>
  api.post(`${BASE}/tipos/${id}/restaurar`, { documentos: movido.documentos, pedidos: movido.pedidos, reglas: movido.reglas, sinTitulo: movido.sinTitulo }).then((r) => r.data);
/** «Eliminar» un documento: se archiva (conserva archivos y versiones). `reglas` = «Repetir» que se apagaron. */
export const eliminarDocumentoEmpresa = (id: number): Promise<{ reglas: number[] }> => api.post(`${BASE}/${id}/archivar`).then((r) => r.data);
export const restaurarDocumentoEmpresa = (id: number, reglas: number[]) => api.post(`${BASE}/${id}/restaurar`, { reglas }).then((r) => r.data);

export const getVigentes = (tipoId: number): Promise<DocumentoVigente[]> => api.get(`${BASE}/vigentes`, { params: { tipoId } }).then((r) => r.data);
export const getResponsablesDocumento = (): Promise<ResponsableDocumento[]> => api.get(`${BASE}/responsables`).then((r) => r.data);
export const getEntidadesDocumento = (): Promise<EntidadOpcion[]> => api.get(`${BASE}/entidades`).then((r) => r.data);
export const getArmasDocumento = (): Promise<ArmaOpcion[]> => api.get(`${BASE}/armas`).then((r) => r.data);
export const getResumenDocumentos = (): Promise<ResumenDocumentos> => api.get(`${BASE}/resumen`).then((r) => r.data);
export const getDocumentosDeEntidad = (entidadId: number): Promise<Documento[]> => api.get(`${BASE}/por-entidad/${entidadId}`).then((r) => r.data);
export const getPorProvincia = (): Promise<{ umbral: number; filas: FilaProvincia[] }> => api.get(`${BASE}/por-provincia`).then((r) => r.data);
export const guardarUmbralPuestos = (umbral: number): Promise<{ umbral: number }> => api.put(`${BASE}/umbral-puestos`, { umbral }).then((r) => r.data);

export const crearDocumento = (d: DatosDocumento, archivo: File | null): Promise<Documento> =>
  api.post(BASE, formulario(d, archivo), MULTIPART).then((r) => r.data);

export const actualizarDocumento = (id: number, d: DatosDocumento, archivo: File | null): Promise<Documento> =>
  api.patch(`${BASE}/${id}`, formulario({ ...d, tipoId: undefined, alcance: undefined }, archivo), MULTIPART).then((r) => r.data);

export const getVersiones = (id: number): Promise<VersionDocumento[]> => api.get(`${BASE}/${id}/versiones`).then((r) => r.data);

/** El archivo con la sesión (un enlace directo no lleva el token). `version` = una versión anterior. */
export const bajarArchivoDocumento = (id: number, version?: number): Promise<Blob> =>
  api.get(`${BASE}/${id}/archivo`, { responseType: 'blob', params: version ? { version } : undefined }).then((r) => r.data);
