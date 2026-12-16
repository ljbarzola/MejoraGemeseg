import { api } from './auth.service';
import { descargarBlob, nombreSeguro } from '../utils/archivos';
import type { CampoGuia, CampoGuiaForm, ClienteDirectorio, ConfigCustodias, DatosEnvio, EnvioGuia, MomentoFirma, RutaCustodia } from '../types/custodiaGuia';
import type { CampoDeViaje, CelularCustodia, CodigoCelular, EspacioFotos, NumeracionGuias, PinCreado, PinCustodio } from '../types/custodiaCampo';
import type { ControlDocumento, DestinatariosCustodia, EnviarDocumentosEnvio, TipoDocumentoCustodia, ConfigDocumentosCustodia } from '../types/custodiaDocumentos';
import type { AtenderAlertaRespuesta, ConfigSeguimiento, MapaRecorrido, MonitoreoRespuesta } from '../types/custodiaSeguimiento';

export const getCustodias = (params?: any) => api.get('/custodias', { params }).then(r => r.data);
export const getCustodia = (id: number) => api.get(`/custodias/${id}`).then(r => r.data);
export const createCustodia = (data: any) => api.post('/custodias', data).then(r => r.data);
export const updateCustodia = (id: number, data: any) => api.patch(`/custodias/${id}`, data).then(r => r.data);
export const deleteCustodia = (id: number) => api.delete(`/custodias/${id}`);
// `fecha` (ISO) = cuándo salió o llegó de verdad; sin ella el servidor toma el momento de marcar.
export const updateCustodiaEstado = (id: number, estado: string, fecha?: string) => api.patch(`/custodias/${id}/estado`, { estado, fecha }).then(r => r.data);
export const getAvailableCustodios = () => api.get('/custodias/available-custodios').then(r => r.data);

// «Nueva persona» ya no tiene camino propio (2026-12-14): se crea con la ficha única (components/personal/padron/PersonaFichaModal).

/** Poner la cédula a quien aparece «Sin cédula»: la cambia en su ficha, en los horarios y en sus viajes. */
export const ponerCedulaPersona = (data: { nombre: string; cedula: string; claveActual?: string }) =>
  api.post('/custodias/personal/cedula', data).then(r => r.data as { name: string; cedula: string; sinCedula: boolean; status: string; yaExistia: boolean });

export const getCustodiasDashboard = (mes?: string) => api.get('/custodias/dashboard', { params: { mes } }).then(r => r.data);

// La orden en PDF se pide con el token de sesión (un enlace directo daba 401): ver utils/archivos.ts.
export const descargarOrdenCustodia = async (id: number, numeroGuia: string): Promise<void> => {
  const blob: Blob = await api.get(`/custodias/${id}/pdf`, { responseType: 'blob' }).then(r => r.data);
  descargarBlob(blob, `Guia-${nombreSeguro(numeroGuia, '-')}.pdf`);
};

// ---- Fase 1 «Custodias en campo»: configuración, rutas, campos de la guía, clientes y envío ----

export const getConfigCustodias = () => api.get('/custodias/config').then(r => r.data as ConfigCustodias);
/** En el PUT, `controlDocumentos` puede traer solo el tipo que se edita y solo los campos que cambian. */
type CambiosDocumentos = Partial<Omit<ConfigDocumentosCustodia, 'controlDocumentos'>> & {
  controlDocumentos?: Partial<Record<TipoDocumentoCustodia, Partial<ControlDocumento>>>;
};
export const updateConfigCustodias = (data: Partial<Pick<ConfigCustodias, 'firmaMomento' | 'firmaObligatoria' | 'correoCopias' | 'correoAsunto' | 'correoTexto' | 'telefonoOperaciones' | 'fotosPedidas' | 'firmaPorTipo' | 'horasDetalleCampo'>> & Partial<ConfigSeguimiento> & CambiosDocumentos) =>
  api.put('/custodias/config', data).then(r => r.data as ConfigCustodias);
export const setFirmaCliente = (salesClientId: number, firmaMomento: MomentoFirma) =>
  api.put(`/custodias/config/firmas-cliente/${salesClientId}`, { firmaMomento }).then(r => r.data);
export const quitarFirmaCliente = (salesClientId: number) =>
  api.delete(`/custodias/config/firmas-cliente/${salesClientId}`).then(r => r.data);

export interface RutaForm {
  nombre: string;
  origen: string;
  destino: string;
  /** `lat`/`lng` (opcionales): o van las dos o ninguna. */
  puntos: { nombre: string; minutosDesdeAnterior: number; lat?: number | null; lng?: number | null }[];
}
export const getRutasCustodia = (incluirInactivas = false) =>
  api.get('/custodias/rutas', { params: incluirInactivas ? { incluirInactivas: true } : undefined }).then(r => r.data as RutaCustodia[]);
export const crearRutaCustodia = (data: RutaForm) => api.post('/custodias/rutas', data).then(r => r.data);
export const editarRutaCustodia = (id: number, data: RutaForm) => api.put(`/custodias/rutas/${id}`, data).then(r => r.data);
export const activarRutaCustodia = (id: number, activo: boolean) => api.patch(`/custodias/rutas/${id}/activo`, { activo }).then(r => r.data);

export const getCamposCustodia = (incluirInactivos = false) =>
  api.get('/custodias/campos', { params: incluirInactivos ? { incluirInactivos: true } : undefined }).then(r => r.data as CampoGuia[]);
export const crearCampoCustodia = (data: CampoGuiaForm) => api.post('/custodias/campos', data).then(r => r.data);
export const editarCampoCustodia = (id: number, data: CampoGuiaForm) => api.put(`/custodias/campos/${id}`, data).then(r => r.data);
export const activarCampoCustodia = (id: number, activo: boolean) => api.patch(`/custodias/campos/${id}/activo`, { activo }).then(r => r.data);
export const ordenarCamposCustodia = (ids: number[]) => api.put('/custodias/campos/orden', { ids }).then(r => r.data);

export const buscarClientesCustodia = (buscar: string) =>
  api.get('/custodias/clientes', { params: { buscar } }).then(r => r.data as ClienteDirectorio[]);
export const crearClienteCustodia = (data: { name: string; ruc?: string; email?: string; phone?: string }) =>
  api.post('/custodias/clientes', data).then(r => r.data as ClienteDirectorio);

export const getDatosEnvio = (id: number) => api.get(`/custodias/${id}/envio`).then(r => r.data as DatosEnvio);
export const enviarGuiaCliente = (id: number, data: EnviarDocumentosEnvio) =>
  api.post(`/custodias/${id}/enviar`, data).then(r => r.data as EnvioGuia);
/** Correos sugeridos para marcar con casilla (cliente, contactos y usados antes), copias y aviso de entorno de pruebas. */
export const getDestinatariosCustodia = (id: number) =>
  api.get(`/custodias/${id}/destinatarios`).then(r => r.data as DestinatariosCustodia);

// El reporte de trazabilidad (PDF) también se pide con el token de sesión y se abre/baja desde el blob.
const pedirTrazabilidad = (id: number, incluirNoRealizadas: boolean): Promise<Blob> =>
  api.get(`/custodias/${id}/trazabilidad.pdf`, { params: { incluirNoRealizadas: incluirNoRealizadas ? 'true' : 'false' }, responseType: 'blob' }).then(r => r.data);

export const descargarTrazabilidadCustodia = async (id: number, numeroGuia: string, incluirNoRealizadas: boolean): Promise<void> => {
  const blob = await pedirTrazabilidad(id, incluirNoRealizadas);
  descargarBlob(blob, `Trazabilidad-${nombreSeguro(numeroGuia, '-')}.pdf`);
};

/** Abre el reporte en otra pestaña; si el navegador bloquea la ventana nueva, lo descarga. */
export const verTrazabilidadCustodia = async (id: number, numeroGuia: string, incluirNoRealizadas: boolean): Promise<void> => {
  // La ventana se abre ANTES de pedir el PDF: después de una espera el navegador la tomaría por una ventana emergente.
  const ventana = window.open('', '_blank');
  try {
    const blob = await pedirTrazabilidad(id, incluirNoRealizadas);
    if (!ventana) { descargarBlob(blob, `Trazabilidad-${nombreSeguro(numeroGuia, '-')}.pdf`); return; }
    const url = window.URL.createObjectURL(blob);
    ventana.location.href = url;
    window.setTimeout(() => window.URL.revokeObjectURL(url), 60_000);
  } catch (err) {
    ventana?.close();
    throw err;
  }
};

// ---- Fase 2 «Custodias en campo»: celulares, PIN, recorrido, fotos, firmas y espacio ----

export const crearCodigoCelular = (nombre: string) =>
  api.post('/custodias/dispositivos/codigo', { nombre }).then(r => r.data as CodigoCelular);
export const getCelularesCustodia = () => api.get('/custodias/dispositivos').then(r => r.data as CelularCustodia[]);
export const desvincularCelularCustodia = (id: number) => api.post(`/custodias/dispositivos/${id}/desvincular`).then(r => r.data);
/** Código de 10 minutos para volver a vincular el MISMO celular (conserva su nombre y sus viajes). */
export const vincularDeNuevoCelular = (id: number) =>
  api.post(`/custodias/dispositivos/${id}/vincular-de-nuevo`).then(r => r.data as CodigoCelular);
/** Oculta de la lista un celular ya desvinculado (los viajes que lo usaron siguen mostrando su nombre). */
export const quitarCelularCustodia = (id: number) => api.post(`/custodias/dispositivos/${id}/quitar`).then(r => r.data);
export const renombrarCelularCustodia = (id: number, nombre: string) =>
  api.patch(`/custodias/dispositivos/${id}`, { nombre }).then(r => r.data as { ok: boolean; nombre: string });

// Numeración automática de las guías (GEM-0001): el prefijo se cambia en Configuración → Campos de la guía.
export const getNumeracionGuias = () => api.get('/custodias/numeracion').then(r => r.data as NumeracionGuias);
export const guardarNumeracionGuias = (prefijo: string) =>
  api.put('/custodias/numeracion', { prefijo }).then(r => r.data as NumeracionGuias);

export const getPinesCustodia = () => api.get('/custodias/pines').then(r => r.data as PinCustodio[]);
export const darPinCustodio = (data: { cedula: string; nombre: string; pin?: string }) =>
  api.post('/custodias/pines', data).then(r => r.data as PinCreado);
export const quitarPinCustodio = (cedula: string) => api.delete(`/custodias/pines/${encodeURIComponent(cedula)}`).then(r => r.data);

export const getCampoDeViaje = (id: number) => api.get(`/custodias/${id}/campo`).then(r => r.data as CampoDeViaje);
// Las imágenes se piden con el token de sesión (un <img src> directo daría 401): se bajan como Blob.
export const getFotoCustodiaBlob = (fotoId: number, miniatura: boolean) =>
  api.get(`/custodias/fotos/${fotoId}`, { params: miniatura ? { miniatura: 1 } : undefined, responseType: 'blob' }).then(r => r.data as Blob);
export const getFirmaCustodiaBlob = (firmaId: number) =>
  api.get(`/custodias/firmas/${firmaId}/imagen`, { responseType: 'blob' }).then(r => r.data as Blob);

export const getEspacioFotos = () => api.get('/custodias/espacio').then(r => r.data as EspacioFotos);
export const limpiarEspacioFotos = (antesDe: string) =>
  api.post('/custodias/espacio/limpiar', { antesDe }).then(r => r.data as { fotos: number; bytes: number });

// ---- Fase C: monitoreo de los viajes en camino, alertas y mapa del recorrido ----

// Perfil «Consola» (M-086): quién es consola, si yo lo soy y marcar a las personas (pide «Escribir» en Custodias).
export interface PersonaConsola { id: number; nombre: string; correo: string; esConsola: boolean }
export const getConsolaCustodias = () => api.get('/custodias/consola').then(r => r.data as { usuarios: PersonaConsola[] });
export const getSoyConsola = () => api.get('/custodias/consola/yo').then(r => r.data as { consola: boolean });
export const guardarConsolaCustodias = (userIds: number[]) => api.put('/custodias/consola', { userIds }).then(r => r.data as { usuarios: PersonaConsola[] });
export const getMonitoreo = () => api.get('/custodias/monitoreo').then(r => r.data as MonitoreoRespuesta);
export const atenderAlertaCustodia = (id: number, nota?: string) =>
  api.post(`/custodias/monitoreo/alertas/${id}/atender`, nota ? { nota } : {}).then(r => r.data as AtenderAlertaRespuesta);
export const getMapaViaje = (id: number) => api.get(`/custodias/${id}/mapa`).then(r => r.data as MapaRecorrido);
