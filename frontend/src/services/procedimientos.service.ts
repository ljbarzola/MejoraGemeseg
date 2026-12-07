import { api } from './auth.service';
import { descargarBlob } from '../utils/archivos';
import type { DatosProcedimiento, HistorialProcedimiento, Procedimiento } from '../types/procedimientos';

// «Procedimientos» de Custodias, vistos desde la oficina (permisos de la sección OPERACIONES).
// Las subidas son multipart: el cliente axios manda JSON por defecto, por eso se fija el encabezado.
const MULTIPART = { timeout: 90_000, headers: { 'Content-Type': 'multipart/form-data' } };

export const getProcedimientos = (incluirArchivados: boolean) =>
  api.get('/custodias/procedimientos', { params: incluirArchivados ? { archivados: true } : undefined }).then((r) => r.data as Procedimiento[]);

function formulario(datos: DatosProcedimiento, archivo?: File | null): FormData {
  const f = new FormData();
  f.append('titulo', datos.titulo);
  f.append('categoria', datos.categoria);
  f.append('descripcion', datos.descripcion);
  f.append('texto', datos.texto);
  f.append('visibleCustodios', String(datos.visibleCustodios));
  f.append('visibleClientes', String(datos.visibleClientes));
  f.append('venceEl', datos.venceEl);
  if (archivo) f.append('archivo', archivo);
  return f;
}

export const crearProcedimiento = (datos: DatosProcedimiento, archivo?: File | null) =>
  api.post('/custodias/procedimientos', formulario(datos, archivo), MULTIPART).then((r) => r.data as Procedimiento);

/** Cambia los datos (sin tocar el archivo). La fecha vacía quita el vencimiento. */
export const editarProcedimiento = (id: number, datos: DatosProcedimiento) =>
  api.patch(`/custodias/procedimientos/${id}`, {
    titulo: datos.titulo,
    categoria: datos.categoria,
    descripcion: datos.descripcion,
    texto: datos.texto,
    visibleCustodios: datos.visibleCustodios,
    visibleClientes: datos.visibleClientes,
    venceEl: datos.venceEl || null,
  }).then((r) => r.data as Procedimiento);

export const reemplazarArchivoProcedimiento = (id: number, archivo: File) => {
  const f = new FormData();
  f.append('archivo', archivo);
  return api.post(`/custodias/procedimientos/${id}/archivo`, f, MULTIPART).then((r) => r.data as Procedimiento);
};

export const archivarProcedimiento = (id: number, archivar: boolean) =>
  api.post(`/custodias/procedimientos/${id}/${archivar ? 'archivar' : 'restaurar'}`, {}).then((r) => r.data as Procedimiento);

export const getHistorialProcedimiento = (id: number) =>
  api.get(`/custodias/procedimientos/${id}/historial`).then((r) => r.data as HistorialProcedimiento);

/** El archivo pedido con la sesión (un enlace directo no lleva el token). `version` = una versión anterior. */
export const bajarArchivoProcedimiento = (id: number, version?: number) =>
  api.get(`/custodias/procedimientos/${id}/archivo`, { responseType: 'blob', params: version ? { version } : undefined }).then((r) => r.data as Blob);

export async function descargarArchivoProcedimiento(id: number, nombre: string, version?: number): Promise<void> {
  descargarBlob(await bajarArchivoProcedimiento(id, version), nombre);
}
