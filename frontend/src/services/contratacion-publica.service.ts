import { api } from './auth.service';
import type { TurnoPuesto,
  CPEntidadPublica,
  CPEntidadGuardada,
  CPEntidadCampo,
  TipoCampoEntidad,
  CPSyncEntidadesDrive,
  CPContrato,
  CPContratoAdenda,
  CPContratoAdjunto,
  CPPuestoServicio,
  CPPuestoGuardia,
  CPCodigoTurno,
  CPHorarioMensual,
  CPHorarioCelda,
  CPInformeMensual,
  CPTextoInstitucional,
  CPPlantillaInforme,
  CPPlantillaInformeArchivo,
  CPDatosAutogeneradosInforme,
  CPPatronRotacion,
  TramoPatron,
  GuardiaOrdenPatron,
  PreviewPatronResultado,
  CPSolicitudesDeEntidad,
  CPSolicitudResumen,
  CPSolicitudMensual,
  CPCarpetaEntregas,
  CPHistorialEntrega,
  CPRevisionIA,
  CPDocumentoBandeja,
  CPTipoPedido,
  CPImportHorarioResultado, CPImportAjustes,
  CPHorarioEjecutado,
} from '../types/contratacion-publica';

const BASE = '/contratacion-publica';

// ==================== ENTIDADES PÚBLICAS ====================

export const getEntidadesPublicas = (incluirArchivadas = false): Promise<CPEntidadPublica[]> =>
  api
    .get(`${BASE}/entidades`, { params: incluirArchivadas ? { archivadas: 'true' } : undefined })
    .then((r) => r.data);

/** Todo lo que se llevaría «Eliminar entidad» (2026-12-16), con cifras, para el diálogo de confirmación. */
export interface CPEntidadImpacto {
  entidad: { id: number; nombre: string; archivada: boolean; tieneCarpetaDrive: boolean };
  contratos: { total: number; numeros: string[]; mas: number };
  puestos: number;
  guardias: { total: number; nombres: string[]; mas: number };
  horarios: number;
  celdas: number;
  informes: number;
  adendas: number;
  adjuntos: number;
  ordenes: number;
  bitacoras: number;
  solicitudes: number;
  documentos: number;
  documentosEnDrive: number;
  ausencias: number;
  marcaciones: number;
  supervision: { cronogramas: number; visitas: number; asignaciones: number };
  appGuardia: { registros: number; alertas: number; consignas: number; dispositivos: number; puntosRonda: number };
  avisos: number;
  conservado: { historialLaboral: number; movimientosInventario: number; rrhhEnlazada: boolean };
  /** Armas y equipo entregados en esos puestos: solo se informa; siguen en Inventario sin puesto. */
  inventario: { armas: number; equipo: number };
  /** Documentos (permisos, pólizas…) que aplican a esta entidad: no se borran, quedan sin entidad. */
  documentosDeEmpresa?: number;
}
export const getImpactoEliminacionEntidad = (id: number): Promise<CPEntidadImpacto> =>
  api.get(`${BASE}/entidades/${id}/impacto-eliminacion`).then((r) => r.data);
/** Borra la entidad EN SU TOTALIDAD (los guardias no se borran). */
export const eliminarEntidadPublica = (id: number): Promise<{ ok: true; nombre: string; guardiasSinPuesto: number }> =>
  api.delete(`${BASE}/entidades/${id}`).then((r) => r.data);

/** Resumen de la vista de una entidad: datos, contratos, documentos por resolver e historial reciente. */
export interface CPEntidadResumen {
  entidad: CPEntidadPublica;
  contratos: {
    id: number; numero: string; objeto: string; estado: string; fechaInicio: string; fechaFin: string;
    valorTotal: number | null; administradorNombre: string | null; tipoCompra: string | null; puestos: number;
  }[];
  documentos: {
    id: number; nombre: string; estado: 'PENDIENTE' | 'RECHAZADO' | 'ENTREGADO'; fechaLimite: string; vencida: boolean;
    solicitudId: number; anio: number; mes: number; responsables: number;
  }[];
  historial: {
    id: number; accion: string; motivo: string | null; quien: string | null; cuando: string;
    documento: string; solicitudId: number; anio: number; mes: number;
  }[];
}
export const getEntidadResumen = (id: number): Promise<CPEntidadResumen> =>
  api.get(`${BASE}/entidades/${id}/resumen`).then((r) => r.data);

export const getEntidadPublica = (id: number): Promise<CPEntidadPublica> =>
  api.get(`${BASE}/entidades/${id}`).then((r) => r.data);

export interface CPEntidadPayload {
  nombre: string;
  tipo?: 'PUBLICA' | 'PRIVADA';
  ruc?: string;
  direccion?: string;
  /** '' = sin dato. */
  sector?: string;
  provincia?: string;
  canton?: string;
  camposExtra?: Record<string, string | number | null>;
}

export const createEntidadPublica = (data: CPEntidadPayload): Promise<CPEntidadGuardada> =>
  api.post(`${BASE}/entidades`, data).then((r) => r.data);

export const updateEntidadPublica = (
  id: number,
  data: Partial<CPEntidadPayload>,
): Promise<CPEntidadGuardada> => api.patch(`${BASE}/entidades/${id}`, data).then((r) => r.data);

// Archivar no borra nada y se deshace con «Reactivar». Eliminar de verdad: eliminarEntidadPublica (arriba).
export const archivarEntidadPublica = (id: number): Promise<CPEntidadPublica> =>
  api.post(`${BASE}/entidades/${id}/archivar`).then((r) => r.data);

export const reactivarEntidadPublica = (id: number): Promise<CPEntidadPublica> =>
  api.post(`${BASE}/entidades/${id}/reactivar`).then((r) => r.data);

/** Aviso de la sincronización "carpeta sin entidad" → crear la entidad con el nombre de la carpeta. */
export const crearEntidadDesdeCarpeta = (folderId: string): Promise<CPEntidadPublica> =>
  api.post(`${BASE}/entidades/desde-carpeta`, { folderId }).then((r) => r.data);

/** Aviso de la sincronización "entidad sin carpeta" → crear su carpeta en Drive. */
export const crearCarpetaEntidad = (id: number): Promise<CPEntidadPublica> =>
  api.post(`${BASE}/entidades/${id}/drive/crear-carpeta`).then((r) => r.data);

// ---- campos configurables de la entidad ----

export const getCamposEntidad = (): Promise<CPEntidadCampo[]> =>
  api.get(`${BASE}/entidad-campos`).then((r) => r.data);

export const createCampoEntidad = (data: {
  nombre: string;
  tipo: TipoCampoEntidad;
  opciones?: string[];
  obligatorio?: boolean;
}): Promise<CPEntidadCampo> => api.post(`${BASE}/entidad-campos`, data).then((r) => r.data);

export const updateCampoEntidad = (
  id: number,
  data: Partial<{ nombre: string; opciones: string[]; obligatorio: boolean; activo: boolean }>,
): Promise<CPEntidadCampo> => api.patch(`${BASE}/entidad-campos/${id}`, data).then((r) => r.data);

export const reordenarCamposEntidad = (ids: number[]): Promise<CPEntidadCampo[]> =>
  api.post(`${BASE}/entidad-campos/reordenar`, { ids }).then((r) => r.data);

// Sincronización con la carpeta raíz de Drive de Contratación Pública.
export const sincronizarEntidadesDrive = (): Promise<CPSyncEntidadesDrive> =>
  api.post(`${BASE}/entidades/sincronizar-drive`).then((r) => r.data);

/** La entidad toma el nombre que tiene su carpeta en Drive. */
export const usarNombreDeDrive = (id: number): Promise<CPEntidadPublica> =>
  api.post(`${BASE}/entidades/${id}/drive/usar-nombre-de-drive`).then((r) => r.data);

/** La carpeta de Drive vuelve a llamarse como la entidad. */
export const usarNombreDelSistema = (id: number): Promise<CPEntidadPublica> =>
  api.post(`${BASE}/entidades/${id}/drive/usar-nombre-del-sistema`).then((r) => r.data);

export const recrearCarpetaEntidad = (id: number): Promise<CPEntidadPublica> =>
  api.post(`${BASE}/entidades/${id}/drive/recrear-carpeta`).then((r) => r.data);

// ==================== CONTRATOS ====================

export const getContratos = (params?: { estado?: string; entidadId?: number }): Promise<CPContrato[]> =>
  api.get(`${BASE}/contratos`, { params }).then((r) => r.data);

export const getContrato = (id: number): Promise<CPContrato> =>
  api.get(`${BASE}/contratos/${id}`).then((r) => r.data);

export const createContrato = (data: {
  entidadId: number;
  numero: string;
  objeto: string;
  referenciaProceso?: string;
  fechaInicio: string;
  fechaFin: string;
  valorTotal?: number;
  administradorNombre?: string;
  administradorCargo?: string;
  tipoCompra?: string;
  diaCorte?: number | null;
  fechaEmisionOrden?: string | null;
  fechaAceptacionOrden?: string | null;
  fechaSuscripcionOrden?: string | null;
  plazoDias?: number | null;
}): Promise<CPContrato> => api.post(`${BASE}/contratos`, data).then((r) => r.data);

export const updateContrato = (
  id: number,
  data: Partial<{
    entidadId: number;
    numero: string;
    objeto: string;
    referenciaProceso: string;
    fechaInicio: string;
    fechaFin: string;
    valorTotal: number;
    administradorNombre: string;
    administradorCargo: string;
    tipoCompra: string;
    diaCorte: number | null;
    fechaEmisionOrden: string | null;
    fechaAceptacionOrden: string | null;
    fechaSuscripcionOrden: string | null;
    plazoDias: number | null;
    estado: string;
  }>,
): Promise<CPContrato> => api.patch(`${BASE}/contratos/${id}`, data).then((r) => r.data);

/** Eliminar solo funciona con un contrato vacío y escribiendo su número (`confirmar`). */
export const deleteContrato = (id: number, confirmar: string) =>
  api.delete(`${BASE}/contratos/${id}`, { params: { confirmar } });

/** «Finalizar contrato»: lo marca Finalizado sin borrar nada. «Reactivar»: lo vuelve a poner Activo. */
export const finalizarContrato = (id: number) =>
  api.post(`${BASE}/contratos/${id}/finalizar`).then((r) => r.data);

export const reactivarContrato = (id: number) =>
  api.post(`${BASE}/contratos/${id}/reactivar`).then((r) => r.data);

export interface ImpactoEliminacionContrato {
  id: number;
  numero: string;
  estado: string;
  puestos: number;
  horarios: number;
  adendas: number;
  adjuntos: number;
  informes: number;
  renovaciones: number;
  /** false = tiene puestos, horarios, informes o renovaciones: hay que finalizarlo en vez de eliminarlo. */
  puedeEliminar: boolean;
}

export const getImpactoEliminacionContrato = (id: number): Promise<ImpactoEliminacionContrato> =>
  api.get(`${BASE}/contratos/${id}/impacto-eliminacion`).then((r) => r.data);

export const renovarContrato = (
  id: number,
  data: {
    numero: string;
    objeto?: string;
    referenciaProceso?: string;
    fechaInicio: string;
    fechaFin: string;
    valorTotal?: number;
  },
): Promise<CPContrato> => api.post(`${BASE}/contratos/${id}/renovar`, data).then((r) => r.data);

export const addAdendaContrato = (
  id: number,
  data: { numero: string; descripcion?: string; fechaInicio?: string; fechaFin?: string; archivoUrl?: string },
): Promise<CPContratoAdenda> => api.post(`${BASE}/contratos/${id}/adendas`, data).then((r) => r.data);

export const removeAdendaContrato = (id: number, adendaId: number) =>
  api.delete(`${BASE}/contratos/${id}/adendas/${adendaId}`);

export const addAdjuntoContrato = (
  id: number,
  file: File,
  tipo?: string,
): Promise<CPContratoAdjunto> => {
  const formData = new FormData();
  formData.append('file', file);
  if (tipo) formData.append('tipo', tipo);
  return api
    .post(`${BASE}/contratos/${id}/adjuntos`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    .then((r) => r.data);
};

export const removeAdjuntoContrato = (id: number, adjuntoId: number) =>
  api.delete(`${BASE}/contratos/${id}/adjuntos/${adjuntoId}`);

// Mismo patrón que `resolveContractFileUrl` en `personal.service.ts`: el
// filePath que devuelve el backend ya trae el prefijo `/api/...`, así que se
// resuelve quitando el sufijo `/api` de VITE_API_URL en vez de duplicarlo.
export const resolveContratoFileUrl = (filePath: string): string =>
  `${(import.meta.env.VITE_API_URL || 'http://localhost:3000').replace(/\/api\/?$/, '')}${filePath}`;

/** Descarga un adjunto con la sesión iniciada (un enlace directo no lleva el token y la API lo rechaza). */
export const fetchAdjuntoContrato = (filePath: string): Promise<Blob> =>
  api.get(filePath.replace(/^\/api/, ''), { responseType: 'blob' }).then((r) => r.data);

// ==================== PUESTOS DE SERVICIO ====================

export const getPuestosByContrato = (contratoId: number): Promise<CPPuestoServicio[]> =>
  api.get(`${BASE}/puestos`, { params: { contratoId } }).then((r) => r.data);

export const getPuesto = (id: number): Promise<CPPuestoServicio> =>
  api.get(`${BASE}/puestos/${id}`).then((r) => r.data);

export const createPuesto = (data: {
  contratoId: number;
  nombre: string;
  tipoTurno: string;
  cantidadGuardias?: number;
  guardiasSimultaneosRequeridos?: number;
  canton?: string;
  edificio?: string;
  ubicacion?: string;
  turnos?: TurnoPuesto[];
}): Promise<CPPuestoServicio> => api.post(`${BASE}/puestos`, data).then((r) => r.data);

export const updatePuesto = (
  id: number,
  data: Partial<{
    nombre: string;
    tipoTurno: string;
    cantidadGuardias: number;
    guardiasSimultaneosRequeridos: number;
    canton: string;
    edificio: string;
    ubicacion: string;
    turnos: TurnoPuesto[];
  }>,
): Promise<CPPuestoServicio> => api.patch(`${BASE}/puestos/${id}`, data).then((r) => r.data);

/** Eliminar un puesto: hay que escribir su nombre (`confirmar`); sus armas y equipo vuelven al rastrillo. */
export const deletePuesto = (id: number, confirmar: string) =>
  api.delete(`${BASE}/puestos/${id}`, { params: { confirmar } }).then((r) => r.data);

/** Qué se pierde al eliminar un puesto: guardias, días de horario, armas y equipo. */
export interface ImpactoEliminacionPuesto {
  id: number;
  nombre: string;
  /** Sin guardias, horario ni equipo: se elimina sin escribir el nombre. */
  vacio: boolean;
  contratoNumero: string;
  entidad: string;
  guardias: number;
  diasHorario: number;
  horarios: number;
  armas: { serie: string; clase: string }[];
  equipo: { articulo: string; variante: string; cantidad: number }[];
}

export const getImpactoEliminacionPuesto = (id: number): Promise<ImpactoEliminacionPuesto> =>
  api.get(`${BASE}/puestos/${id}/impacto-eliminacion`).then((r) => r.data);

export const asignarGuardiaPuesto = (
  id: number,
  data: { cedula: string; nombreGuardia: string },
): Promise<CPPuestoGuardia> => api.post(`${BASE}/puestos/${id}/guardias`, data).then((r) => r.data);

/** En qué puestos está asignado cada guardia hoy (sin contar el puesto que se edita): para avisar «ya está en otro puesto». */
export const getGuardiasAsignados = (excluirPuestoId?: number): Promise<{ cedula: string; puestoId: number; puesto: string; contrato: string }[]> =>
  api.get(`${BASE}/puestos/guardias-asignados`, { params: excluirPuestoId ? { excluirPuestoId } : undefined }).then((r) => r.data);

/** ¿Los horarios ya armados cruzan a este guardia entre este puesto y otro? (aviso de «Editar puesto»). */
export const getCoincidenciasGuardia = (puestoId: number, cedula: string): Promise<{ coincidencias: { fecha: string; puesto: string }[] }> =>
  api.get(`${BASE}/puestos/guardias-coincidencias`, { params: { puestoId, cedula } }).then((r) => r.data);

export const removeGuardiaPuesto = (id: number, guardiaId: number) =>
  api.delete(`${BASE}/puestos/${id}/guardias/${guardiaId}`);

// ==================== PATRÓN DE ROTACIÓN ====================

export interface PatronRotacionConfig {
  tramos: TramoPatron[];
  coberturaSimultanea: number;
  ordenGuardias: GuardiaOrdenPatron[];
  fechaInicioCiclo: string;
}

export const getPatronRotacion = (puestoId: number): Promise<CPPatronRotacion | null> =>
  api.get(`${BASE}/puestos/${puestoId}/patron-rotacion`).then((r) => r.data);

export const guardarPatronRotacion = (
  puestoId: number,
  data: PatronRotacionConfig,
): Promise<CPPatronRotacion> =>
  api.put(`${BASE}/puestos/${puestoId}/patron-rotacion`, data).then((r) => r.data);

export const previewPatronRotacion = (
  puestoId: number,
  data: PatronRotacionConfig & { fechaInicio: string; fechaFin: string },
): Promise<PreviewPatronResultado> =>
  api.post(`${BASE}/puestos/${puestoId}/patron-rotacion/preview`, data).then((r) => r.data);

// ==================== CÓDIGOS DE TURNO ====================

export const getCodigosTurno = (): Promise<CPCodigoTurno[]> =>
  api.get(`${BASE}/codigos-turno`).then((r) => r.data);

export const createCodigoTurno = (data: {
  codigo: string;
  nombre: string;
  color?: string;
  activo?: boolean;
  esDescanso?: boolean;
  esCustodia?: boolean;
}): Promise<CPCodigoTurno> => api.post(`${BASE}/codigos-turno`, data).then((r) => r.data);

export const updateCodigoTurno = (
  id: number,
  data: Partial<{
    codigo: string;
    nombre: string;
    color: string;
    activo: boolean;
    esDescanso: boolean;
    esCustodia: boolean;
  }>,
): Promise<CPCodigoTurno> => api.patch(`${BASE}/codigos-turno/${id}`, data).then((r) => r.data);

export interface UsoCodigoTurno { id: number; codigo: string; nombre: string; celdas: number; horarios: number; puestos: number; patrones: number }
export const getUsoCodigoTurno = (id: number): Promise<UsoCodigoTurno> => api.get(`${BASE}/codigos-turno/${id}/uso`).then((r) => r.data);
/** `reemplazarPor`: id del código al que pasan los horarios que usan el que se borra. */
export const deleteCodigoTurno = (id: number, reemplazarPor?: number | null) =>
  api.delete(`${BASE}/codigos-turno/${id}`, { params: reemplazarPor ? { reemplazarPor } : undefined });

// ==================== HORARIOS MENSUALES ====================

/** Horarios de todos los contratos (con el número de contrato y la entidad). */
export const getHorarios = (): Promise<CPHorarioMensual[]> =>
  api.get(`${BASE}/horarios`).then((r) => r.data);

export const getHorariosByContrato = (contratoId: number): Promise<CPHorarioMensual[]> =>
  api.get(`${BASE}/horarios`, { params: { contratoId } }).then((r) => r.data);

export const getHorario = (id: number): Promise<CPHorarioMensual> =>
  api.get(`${BASE}/horarios/${id}`).then((r) => r.data);

export const createHorario = (data: {
  contratoId: number;
  fechaInicio: string;
  fechaFin: string;
}): Promise<CPHorarioMensual> => api.post(`${BASE}/horarios`, data).then((r) => r.data);

export interface HorarioRelacionados {
  estado: string;
  informes: { id: number; anio: number; mes: number; estado: string }[];
  ausencias: number;
  bitacoras: number;
}

export const getHorarioRelacionados = (id: number): Promise<HorarioRelacionados> =>
  api.get(`${BASE}/horarios/${id}/relacionados`).then((r) => r.data);

/** `confirmar` es obligatorio para un horario que ya no está en borrador (la pantalla ya preguntó). */
export const deleteHorario = (id: number, confirmar = false) =>
  api.delete(`${BASE}/horarios/${id}`, { params: confirmar ? { confirmar: 'true' } : undefined });

export const upsertCeldaHorario = (
  id: number,
  data: { puestoId: number; cedula: string; nombreGuardia: string; fecha: string; codigoTurno: string },
): Promise<CPHorarioCelda> => api.post(`${BASE}/horarios/${id}/celdas`, data).then((r) => r.data);

export const reemplazarCeldasPuestoHorario = (
  id: number,
  data: {
    puestoId: number;
    celdas: { cedula: string; nombreGuardia: string; fecha: string; codigoTurno: string }[];
  },
): Promise<CPHorarioCelda[]> =>
  api.post(`${BASE}/horarios/${id}/celdas/reemplazar-puesto`, data).then((r) => r.data);

export const intercambiarTurnoHorario = (
  id: number,
  data: { puestoId: number; fecha: string; cedulaA: string; cedulaB: string },
): Promise<CPHorarioCelda[]> => api.post(`${BASE}/horarios/${id}/intercambiar-turno`, data).then((r) => r.data);

export const generarPatronHorario = (
  horarioId: number,
  data: {
    puestoId: number;
    patron: PatronRotacionConfig;
    guardarComoPatronDelPuesto?: boolean;
    hasta?: string;
    quitarUltimoDia?: string[];
  },
): Promise<CPHorarioCelda[]> =>
  api.post(`${BASE}/horarios/${horarioId}/generar-patron`, data).then((r) => r.data);

export const cambiarEstadoHorario = (
  id: number,
  data: { estado: string; motivoRechazo?: string; motivo?: string },
): Promise<CPHorarioMensual> => api.patch(`${BASE}/horarios/${id}/estado`, data).then((r) => r.data);

/** Guardias que aparecen en dos puestos el mismo día dentro de un horario (solo aviso). */
export interface ChoqueGuardia { cedula: string; nombre: string; dias: number; fechas: string[]; puestos: string[]; detalle?: { fecha: string; puestos: string[] }[] }
export const getChoquesHorario = (id: number): Promise<ChoqueGuardia[]> => api.get(`${BASE}/horarios/${id}/choques`).then((r) => r.data);

export const getHorarioPdfBlob = (id: number): Promise<Blob> =>
  api.get(`${BASE}/horarios/${id}/pdf`, { responseType: 'blob' }).then((r) => r.data);

export const importarHorarioExcel = (
  id: number,
  archivo: File,
  opciones: { hoja?: string; aplicar?: boolean; ajustes?: CPImportAjustes } = {},
): Promise<CPImportHorarioResultado> => {
  const form = new FormData();
  form.append('archivo', archivo);
  if (opciones.ajustes) form.append('ajustes', JSON.stringify(opciones.ajustes));
  return api
    .post(`${BASE}/horarios/${id}/importar-excel`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      params: { hoja: opciones.hoja || undefined, aplicar: opciones.aplicar ? 'true' : undefined },
    })
    .then((r) => r.data);
};

export const getHorarioEjecutado = (id: number): Promise<CPHorarioEjecutado> =>
  api.get(`${BASE}/horarios/${id}/ejecutado`).then((r) => r.data);

export const getHorarioEjecutadoExcelBlob = (id: number): Promise<Blob> =>
  api.get(`${BASE}/horarios/${id}/ejecutado/excel`, { responseType: 'blob' }).then((r) => r.data);

export const getHorarioExcelBlob = (id: number): Promise<Blob> =>
  api.get(`${BASE}/horarios/${id}/excel`, { responseType: 'blob' }).then((r) => r.data);

// ==================== INFORMES MENSUALES ====================

export const getPlantillaInforme = (): Promise<CPPlantillaInforme | null> =>
  api.get(`${BASE}/informes/plantilla`).then((r) => r.data);

export const upsertPlantillaInforme = (data: { driveUrl?: string }): Promise<CPPlantillaInforme> =>
  api.post(`${BASE}/informes/plantilla`, data).then((r) => r.data);

export const getInformesByContrato = (contratoId: number): Promise<CPInformeMensual[]> =>
  api.get(`${BASE}/informes`, { params: { contratoId } }).then((r) => r.data);

export const getInforme = (id: number): Promise<CPInformeMensual> =>
  api.get(`${BASE}/informes/${id}`).then((r) => r.data);

export const getDatosAutogeneradosInforme = (id: number): Promise<CPDatosAutogeneradosInforme> =>
  api.get(`${BASE}/informes/${id}/datos-autogenerados`).then((r) => r.data);

export const createInforme = (data: {
  contratoId: number;
  anio: number;
  mes: number;
  horarioMensualId?: number;
  plantillaId?: number;
}): Promise<CPInformeMensual> => api.post(`${BASE}/informes`, data).then((r) => r.data);

export const updateInforme = (
  id: number,
  data: Partial<{ retroalimentacion: string; conclusiones: string; plantillaId: number | null }>,
): Promise<CPInformeMensual> => api.patch(`${BASE}/informes/${id}`, data).then((r) => r.data);

export const deleteInforme = (id: number) => api.delete(`${BASE}/informes/${id}`);

export const generarPdfInforme = (id: number): Promise<{ success: boolean; pdfUrl: string }> =>
  api.post(`${BASE}/informes/${id}/generar-pdf`).then((r) => r.data);

/** El informe armado en Word (editable). */
export const getInformeDocxBlob = (id: number): Promise<Blob> =>
  api.get(`${BASE}/informes/${id}/docx`, { responseType: 'blob' }).then((r) => r.data);

// Varias plantillas Word del informe (hasta 5 por empresa).
export const getPlantillasInforme = (): Promise<CPPlantillaInformeArchivo[]> =>
  api.get(`${BASE}/informes/plantillas`).then((r) => r.data);

export const crearPlantillaInforme = (nombre: string, archivo: File): Promise<CPPlantillaInformeArchivo> => {
  const form = new FormData();
  form.append('nombre', nombre);
  form.append('archivo', archivo);
  return api.post(`${BASE}/informes/plantillas`, form, { headers: { 'Content-Type': 'multipart/form-data' } }).then((r) => r.data);
};

export const actualizarPlantillaInforme = (id: number, cambios: { nombre?: string; archivo?: File }): Promise<CPPlantillaInformeArchivo> => {
  const form = new FormData();
  if (cambios.nombre) form.append('nombre', cambios.nombre);
  if (cambios.archivo) form.append('archivo', cambios.archivo);
  return api.put(`${BASE}/informes/plantillas/${id}`, form, { headers: { 'Content-Type': 'multipart/form-data' } }).then((r) => r.data);
};

export const eliminarPlantillaInforme = (id: number) => api.delete(`${BASE}/informes/plantillas/${id}`);

export const resolveInformeFileUrl = (filePath: string): string =>
  `${(import.meta.env.VITE_API_URL || 'http://localhost:3000').replace(/\/api\/?$/, '')}${filePath}`;

// ==================== TEXTOS INSTITUCIONALES ====================

export const getTextosInstitucionales = (): Promise<CPTextoInstitucional[]> =>
  api.get(`${BASE}/textos-institucionales`).then((r) => r.data);

export const upsertTextoInstitucional = (data: {
  clave: string;
  contenido: string;
}): Promise<CPTextoInstitucional> => api.post(`${BASE}/textos-institucionales`, data).then((r) => r.data);

export const deleteTextoInstitucional = (clave: string) =>
  api.delete(`${BASE}/textos-institucionales/${clave}`);

// ==================== ENTREGAS DE DOCUMENTOS (otras áreas) ====================

const ENTREGAS = `${BASE}/entregas`;

export const getCarpetaEntregas = (): Promise<CPCarpetaEntregas | null> =>
  api.get(`${ENTREGAS}/carpeta`).then((r) => r.data || null);

export const saveCarpetaEntregas = (driveFolderId: string): Promise<CPCarpetaEntregas> =>
  api.put(`${ENTREGAS}/carpeta`, { driveFolderId }).then((r) => r.data);

export const getSolicitudesDeEntidad = (entidadId: number): Promise<CPSolicitudesDeEntidad> =>
  api.get(`${ENTREGAS}/entidades/${entidadId}/solicitudes`).then((r) => r.data);

export const createSolicitud = (
  entidadId: number,
  data: { anio: number; mes: number; copiarMesAnterior: boolean },
): Promise<CPSolicitudMensual> =>
  api.post(`${ENTREGAS}/entidades/${entidadId}/solicitudes`, data).then((r) => r.data);

/** Un pedido a nombre de una entidad que no está registrada (resumen para la lista). */
export interface CPSolicitudSinRegistrarResumen extends CPSolicitudResumen {
  entidadNombre: string;
  tipoPedido?: CPTipoPedido;
}

export const getSolicitudesSinRegistrar = (): Promise<CPSolicitudSinRegistrarResumen[]> =>
  api.get(`${ENTREGAS}/solicitudes-sin-registrar`).then((r) => r.data);

/**
 * Pedir un documento (cualquier área). `entidadNombre` (proceso por participar) solo lo respeta el personal de CP; sin
 * nombre el pedido es general. El mes sale de la fecha límite. No crea entidad ni carpeta.
 */
export const createPedido = (data: {
  nombre: string;
  descripcion?: string;
  departmentId?: number;
  fechaLimite: string;
  responsableIds: number[];
  entidadNombre?: string;
  /** Tipo de documento (de «Documentos»); en una renovación basta `documentoId`. */
  tipoId?: number;
  /** Renovación: el documento de «Documentos» que se renueva. */
  documentoId?: number;
  /** «Adjuntar el vigente»: el pedido nace entregado con esa versión del documento. */
  adjuntarVersionId?: number;
  /** Nuevo unificado: a qué aplica y su dato, y si se repite (cada N meses, el día X). */
  alcance?: string;
  provincia?: string;
  entidadId?: number;
  armaId?: number;
  repetirCadaMeses?: number;
  repetirDia?: number;
  /** «Guardar como borrador» (solo entidad): no avisa a nadie hasta «Enviar». */
  borrador?: boolean;
  /** «+ Agregar otro documento»: más documentos en el mismo pedido. */
  otros?: { nombre: string; tipoId?: number; responsableIds: number[]; fechaLimite?: string; descripcion?: string }[];
}): Promise<{ id: number; ids?: number[]; solicitudId: number; enviada: boolean; entidadId: number | null }> => api.post(`${ENTREGAS}/pedidos`, data).then((r) => r.data);

/** Lo pedido para una entidad (bloque «Documentos de esta entidad» de su ficha). */
export const getPedidosDeEntidad = (entidadId: number): Promise<CPDocumentoBandeja[]> => api.get(`${ENTREGAS}/entidades/${entidadId}/pedidos`).then((r) => r.data);

/** Los documentos que pedí yo (de cualquier área). */
export const getPedidosMios = (): Promise<CPDocumentoBandeja[]> => api.get(`${ENTREGAS}/pedidos/mios`).then((r) => r.data);

/** Lo que no se entregó a tiempo en el periodo (solo personal de CP). */
export const getPedidosAtrasados = (params: { desde: string; hasta: string; tipo?: 'PUBLICA' | 'PRIVADA' }): Promise<CPDocumentoBandeja[]> =>
  api.get(`${ENTREGAS}/pedidos/atrasados`, { params }).then((r) => r.data);

/** Todos los pedidos en curso de Contratación Pública (solo su personal). */
export const getPedidosCP = (): Promise<CPDocumentoBandeja[]> => api.get(`${ENTREGAS}/pedidos`).then((r) => r.data);

export const vincularSolicitud = (id: number, entidadId: number): Promise<CPSolicitudMensual> =>
  api.post(`${ENTREGAS}/solicitudes/${id}/vincular`, { entidadId }).then((r) => r.data);

export const getSolicitud = (id: number): Promise<CPSolicitudMensual> =>
  api.get(`${ENTREGAS}/solicitudes/${id}`).then((r) => r.data);

export const deleteSolicitud = (id: number) => api.delete(`${ENTREGAS}/solicitudes/${id}`);

export const enviarSolicitud = (id: number): Promise<CPSolicitudMensual> =>
  api.post(`${ENTREGAS}/solicitudes/${id}/enviar`).then((r) => r.data);

export interface EntregaPayload {
  nombre: string;
  descripcion?: string;
  departmentId?: number | null;
  fechaLimite: string;
  responsableIds: number[];
  tipoId?: number;
  adjuntarVersionId?: number;
}

export const addDocumentoSolicitud = (
  solicitudId: number,
  data: EntregaPayload,
): Promise<CPSolicitudMensual> =>
  api.post(`${ENTREGAS}/solicitudes/${solicitudId}/documentos`, data).then((r) => r.data);

export const updateDocumentoSolicitud = (
  id: number,
  data: Partial<EntregaPayload>,
): Promise<CPSolicitudMensual> => api.patch(`${ENTREGAS}/documentos/${id}`, data).then((r) => r.data);

/** Eliminar un pedido desde «Documentos»; con `detenerRepeticion` no vuelve a crearse el mes siguiente. */
export const eliminarPedido = (id: number, detenerRepeticion = false) =>
  api.delete(`${ENTREGAS}/pedidos/${id}`, { params: detenerRepeticion ? { detenerRepeticion: true } : undefined }).then((r) => r.data);
export const dejarDeRepetirPedido = (id: number) => api.post(`${ENTREGAS}/pedidos/${id}/no-repetir`).then((r) => r.data);

export const deleteDocumentoSolicitud = (id: number): Promise<CPSolicitudMensual> =>
  api.delete(`${ENTREGAS}/documentos/${id}`).then((r) => r.data);

export const subirArchivoEntrega = (id: number, file: File): Promise<{ url: string }> => {
  const form = new FormData();
  form.append('file', file);
  return api
    .post(`${ENTREGAS}/documentos/${id}/archivo`, form, { headers: { 'Content-Type': 'multipart/form-data' } })
    .then((r) => r.data);
};

export const entregarDocumento = (
  id: number,
  data: {
    origen: 'ARCHIVO' | 'ENLACE' | 'NOTA';
    /** Obligatoria con archivo o enlace; en una nota no se manda. */
    url?: string;
    /** Entrega sin archivo (solo si el tipo de documento no exige archivo). */
    nota?: string;
    /** «Usar el vigente»: la versión del documento vigente de la empresa que se entrega. */
    usarVersionId?: number;
    /** Solo si ya había un archivo en Drive: true lo borra, false lo conserva junto al nuevo. */
    reemplazarAnterior?: boolean;
  },
): Promise<CPSolicitudMensual> => api.post(`${ENTREGAS}/documentos/${id}/entregar`, data).then((r) => r.data);

/** Vuelve a avisar (campana y correo) a los responsables de un documento pendiente o rechazado. */
export const recordarDocumento = (id: number): Promise<{ avisados: number; recordadoAt?: string }> =>
  api.post(`${ENTREGAS}/documentos/${id}/recordar`).then((r) => r.data);

// En un pedido de otra área responden solo `{ ok: true }` (la solicitud es de Contratación Pública): se vuelve a cargar la lista.
/** Aprueba. En una renovación (pedido ligado a un documento) se mandan los datos del documento nuevo: al menos «Vence». */
export const aprobarDocumento = (id: number, datos?: { numero?: string; emitidoEl?: string; venceEl?: string }): Promise<CPSolicitudMensual> =>
  api.post(`${ENTREGAS}/documentos/${id}/aprobar`, datos ?? {}).then((r) => r.data);

export const rechazarDocumento = (id: number, motivo: string): Promise<CPSolicitudMensual> =>
  api.post(`${ENTREGAS}/documentos/${id}/rechazar`, { motivo }).then((r) => r.data);

// ---- Agente Revisor de Entregas (2026-11-09) ----

/** Lo que dijo el agente de un documento (null si todavía no lo revisó). Solo el personal de CP. */
export const getRevisionIA = (documentoId: number): Promise<{ revision: CPRevisionIA | null }> =>
  api.get(`${ENTREGAS}/documentos/${documentoId}/revision-ia`).then((r) => r.data);

/** Pide la revisión. Quien entrega la dispara tras entregar; el personal de CP puede pedir `volver`. */
export const pedirRevisionIA = (
  documentoId: number,
  volver = false,
): Promise<{ estado: string; revision: CPRevisionIA | null }> =>
  api.post(`${ENTREGAS}/documentos/${documentoId}/revision-ia`, { volver }).then((r) => r.data);

/** Estado de la revisión de varios documentos (para la lista de «Por aprobar»). */
export const getRevisionesIA = (ids: number[]): Promise<{ entregaId: number; estado: string }[]> =>
  ids.length
    ? api.get(`${ENTREGAS}/revision-ia`, { params: { ids: ids.join(',') } }).then((r) => r.data)
    : Promise.resolve([]);

// ---- revisión: historial, vista previa y bandejas ----

export const getHistorialEntrega = (documentoId: number): Promise<CPHistorialEntrega[]> =>
  api.get(`${ENTREGAS}/documentos/${documentoId}/historial`).then((r) => r.data);

/** El archivo entregado (pasa por el servidor con la sesión de quien lo pide). */
export const fetchArchivoEntrega = (documentoId: number, original = false, comoPdf = false): Promise<Blob> =>
  api
    .get(`${ENTREGAS}/documentos/${documentoId}/archivo`, {
      responseType: 'blob',
      // Word llega convertido a PDF y un Excel (.xlsx) como JSON con sus hojas (ExcelViewer);
      // `descargar` trae el original y `formato=pdf` fuerza el PDF también para Excel.
      params: original ? { descargar: 1 } : comoPdf ? { formato: 'pdf' } : undefined,
    })
    .then((r) => r.data);

/** Lo que le asignaron a quien entrega, de todas las entidades. */
/** «Para mí» → Entregados: lo ya entregado, por revisar o aprobado (60 días). */
export const getMisEntregados = (): Promise<CPDocumentoBandeja[]> =>
  api.get(`${ENTREGAS}/mis-entregados`).then((r) => r.data);

export const getMisDocumentos = (): Promise<CPDocumentoBandeja[]> =>
  api.get(`${ENTREGAS}/mis-documentos`).then((r) => r.data);

/** Lo entregado y sin revisar, de todas las entidades (solo personal de Contratación Pública). */
export const getPorRevisar = (): Promise<CPDocumentoBandeja[]> =>
  api.get(`${ENTREGAS}/por-revisar`).then((r) => r.data);

// ---------------------------------------------------------------- Dashboard (2026-11-18)
// Misma forma que devuelve armarDashboard (backend/src/modules/contratacion-publica/dashboard/cp-dashboard.util.ts).
export interface ResumenTurnos {
  tipos: { tipoTurno: string; etiqueta: string; puestos: number; guardias: number; contratos: number }[];
  puestos: number;
  guardias: number;
}

export interface DashboardCP {
  hoy: string;
  kpis: {
    entidades: number; entidadesArchivadas?: number; publicas: number; privadas: number; conContratoVigente: number; contratosVigentes: number; contratosPorCompletar: number;
    porVencer30: number; porVencer60: number; porVencer90: number; valorVigente: number; vigentesSinValor: number;
  };
  datosPorCompletar: { entidadId: number; nombre: string; tipo: string; contratoId: number | null; faltan: string[] }[];
  contratos: {
    porEstado: { clave: 'vigentes' | 'porCompletar' | 'vencidosSinCerrar' | 'porIniciar' | 'finalizados'; etiqueta: string; contratos: number; valor: number; /** Solo en «Vigentes»: los que vencen en 90 días (ya contados dentro). */ vencenEn90: number }[];
    valorPorEntidad: { entidadId: number; nombre: string; tipo: string; contratos: number; valor: number }[];
    valorPublicas: number;
    valorPrivadas: number;
    porVencer: { contratoId: number; numero: string; entidadId: number; entidadNombre: string; fechaFin: string; dias: number }[];
  };
  entregas: {
    total: number; aTiempo: number; atrasadas: number; rechazadas: number; pendientes: number;
    /** % entregado a tiempo sobre lo que ya tiene resultado; null si todavía no hay ninguno. */
    cumplimientoPct: number | null;
    porEntidad: { entidadId: number; nombre: string; total: number; aTiempo: number; atrasadas: number; rechazadas: number; pendientes: number }[];
    /** Pedidos a nombre de entidades sin registrar (ya sumados en los totales); null si no hay. */
    otras: { total: number; aTiempo: number; atrasadas: number; rechazadas: number; pendientes: number } | null;
  };
  /** Por sector de la entidad: cuántas entidades, contratos vigentes y su valor (2026-12-09). */
  porSector: { sector: string; entidades: number; contratosVigentes: number; valor: number }[];
  /** Puestos y guardias requeridos por tipo de turno, de contratos activos. */
  turnos: ResumenTurnos;
  mapa: { sinProvincia: number; provincias: { provincia: string; lat: number; lng: number; entidades: number; publicas: number; privadas: number; puestos: number; valor: number }[] };
  operaciones: null | {
    bitacoras: { total: number; conErrores: number; hallazgosAbiertos: number; porEntidad: { entidadId: number; nombre: string; hojas: number; conErrores: number; hallazgosAbiertos: number }[] };
    faltas: { total: number; cubiertas: number; sinCubrir: number; visitas: number; porEntidad: { entidadId: number; nombre: string; faltas: number; cubiertas: number; sinCubrir: number; visitas: number; contratoIds?: number[] }[] };
  };
}

/** Puestos y guardias requeridos de contratos activos por tipo de turno (8, 12 y 24 h): Resumen de Operaciones. */
/** Un puesto de los que cuenta el reparto por jornada. */
export interface PuestoDeJornada { id: number; nombre: string; jornada: string; guardias: number; contratoId: number; contratoNumero: string; entidadNombre: string }

export const getPuestosPorTurno = (): Promise<ResumenTurnos & { contratos: number; contratosConPuestos: number; puestosPorIniciar?: number; lista?: PuestoDeJornada[] }> =>
  api.get(`${BASE}/puestos/por-turno`).then((r) => r.data);

/** Tabla dinámica de contratos (solo ADMIN y MANAGER). Misma forma que la de Ventas. */
export const getTablaDinamicaCP = (p: { filas: string; columna: string; medidas: string; filtros: string }): Promise<unknown> =>
  api.get(`${BASE}/tabla-dinamica`, { params: p }).then((r) => r.data);

export const getDashboardCP = (params: { tipo?: 'PUBLICA' | 'PRIVADA'; desde: string; hasta: string }): Promise<DashboardCP> =>
  api.get(`${BASE}/dashboard`, { params }).then((r) => r.data);

// ---------------------------------------------------------------------------
// Informe mensual para Gerencia / Economista y evolución mes a mes (2026-12-15)
// ---------------------------------------------------------------------------
export interface FiltrosEconomista {
  mes?: string;
  corte?: string;
  tipo?: 'PUBLICA' | 'PRIVADA' | '';
  region?: string;
  horas?: string;
  armamento?: string;
  meses?: number;
  /** AAAA-MM: primer mes de la evolución (con `mes` como último). */
  desde?: string;
}
export interface PuntoEvolucion {
  mes: string;
  etiqueta: string;
  contratos: number;
  entidades: number;
  puestos: number;
  puestos24: number;
  mensual: number;
  prorrateado: number;
  nuevos: number;
  finalizan: number;
  porRegion: Record<string, { contratos: number; puestos: number; prorrateado: number }>;
  porHoras: Record<string, { contratos: number; puestos: number; prorrateado: number }>;
  origen: 'foto' | 'reconstruido';
  facturadoArea: number | null;
  /** $ del mes (la misma cifra que «Facturación mes a mes»): facturado en meses cerrados (null = sin dato cargado), cálculo con
   *  las órdenes si hay filtros, y proyección en el mes en curso (`estimado`). */
  valor: number | null;
  cifra?: OrigenCifraCP;
  estimado: boolean;
}
/** De dónde sale la cifra de un mes: real = lo facturado; calculado = con las órdenes (hay filtros); estimado = proyección del mes en
 *  curso; sin_dato = mes cerrado sin cifra cargada. */
export type OrigenCifraCP = 'real' | 'calculado' | 'estimado' | 'sin_dato';
export interface EvolucionEconomista {
  hasta: string;
  meses: string[];
  puntos: PuntoEvolucion[];
  fotosGuardadas?: number;
  primeraFoto?: string | null;
  notas: string[];
}
export interface FilaActivaEco {
  id: number; entidadId: number; entidad: string; numero: string; region: string | null; lugar: string | null;
  horas: number | null; armamento: string | null; puestos: number; inicio: string; fin: string;
  dias: number; diasMes: number; parcial: boolean; mensual: number; prorrateado: number; pct: number; estado: string;
  provincia: string | null; tipoEntidad: string;
}
export interface RegionEco { region: string; etiqueta: string; contratos: number; entidades: number; puestos: number; mensual: number; prorrateado: number; pct: number; ids: number[] }
export interface HorasEco { horas: string; etiqueta: string; contratos: number; puestos: number; mensual: number; prorrateado: number }
export interface OrdenEco {
  id: number; entidadId: number; entidad: string; numero: string; region: string | null; lugar: string | null; puestos: number;
  horas: number | null; armamento: string | null; tiposArma: string[]; ciudad: string | null; valorTotal: number | null; valorMensual: number | null; duracionMeses: number | null;
  inicio: string | null; fin: string | null; curDevengado: number | null; curPendiente: number | null; estado: string;
  observacion: string | null; supervisor: string | null; alerta: string | null; provincia: string | null;
  armasPorTipo: { letal: number | null; movil: number | null; fogueo: number | null; traumatica: number | null; sinArma: number | null; decomiso: number | null } | null;
  facturaMensualArea: number | null; variacionEmisionCur: number | null; variacionDesembolso: number | null; estadoArea: string | null;
}
/** Órdenes y puestos VIGENTES al día de corte: la única cuenta de puestos del Dashboard (v3, 2026-12-15). */
export interface ServicioEco {
  corte: string; ordenes: number; puestos: number; mensual: number; prorrateadoMes: number; fueraDelCorte: number;
  porRegion: { region: string; etiqueta: string; ordenes: number; puestos: number; mensual: number; prorrateado: number; pct: number; ids: number[] }[];
  porHoras: { horas: string; etiqueta: string; ordenes: number; puestos: number; mensual: number; ids: number[] }[];
  porProvincia: { provincia: string; ordenes: number; puestos: number; ids: number[] }[];
  /** Provincia → ciudades, con órdenes y puestos vigentes y valor mensual. «Sin ciudad» / «Sin provincia» cuando la orden no trae el dato. */
  porProvinciaCiudad: {
    provincia: string; ordenes: number; puestos: number; mensual: number; ids: number[];
    ciudades: { ciudad: string; ordenes: number; puestos: number; mensual: number; ids: number[] }[];
  }[];
  armas: { clave: string; etiqueta: string; total: number; ordenes: number }[];
}

export interface InformeEconomista {
  mes: string;
  etiquetaMes: string;
  corte: string;
  filtros: Record<string, string | undefined>;
  kpis: {
    /** Solo meses cerrados: el mes en curso va aparte en `estimado` (no se suma como real). */
    ventasAnio: { total: number; meses: number; desde: string | null; hasta: string | null; promedio: number; pico: { mes: string; valor: number } | null; estimado: { mes: string; valor: number } | null; sinDato: string[]; real: boolean };
    mes: {
      /** La cifra del mes: la misma que su columna de «Facturación mes a mes» (null = mes cerrado sin dato cargado). */
      facturado: number | null; estimado: boolean; origen: OrigenCifraCP;
      prorrateado: number; mensual: number; contratos: number; puestos: number; entidades: number;
      anterior: number | null; variacion: number | null; variacionPct: number | null; anioAnterior: number | null; variacionAnioPct: number | null;
    };
    vigencia: {
      corte: string;
      vigentes: { ordenes: number; puestos: number; mensual: number; ids: number[] };
      porIniciar: { ordenes: number; puestos: number; mensual: number; ids: number[] };
      vencenEnMes: { ordenes: number; mensual: number; ids: number[] };
      vencenEn30: { ordenes: number; mensual: number; ids: number[] };
      finalizadas: number;
    };
    /** Meses detenidos en factura, CUR o pago (el mismo cálculo del Dashboard «CUR y cobros»; situación de hoy). */
    cobrosDetenidos: { casos: number; valor: number; porPaso: Record<PasoCobro, TotalPasoCobro> };
  };
  /** Casos y valor de cobros detenidos mes a mes, de las fotos guardadas (crece sola desde 2026-12). */
  curHistorial: { mes: string; casos: number; valor: number }[];
  resumenMes: { contratos: number; entidades: number; puestos: number; prorrateado: number; porRegion: RegionEco[]; porHoras: HorasEco[]; activos: FilaActivaEco[]; regionLider: { etiqueta: string; pct: number; prorrateado: number } | null; sinMonto: number };
  /** El mes anterior con los mismos filtros (para comparar). */
  anterior: { mes: string; contratos: number; entidades: number; puestos: number; prorrateado: number; porRegion: RegionEco[]; lista: { entidadId: number; entidad: string }[] };
  /** Tipo y sector de cada entidad (por id). */
  entidadesInfo: Record<number, { tipo: string; sector: string | null }>;
  serie: PuntoEvolucion[];
  ventasMes: { mes: string; etiqueta: string; valor: number | null; origen: OrigenCifraCP }[];
  enCurso: boolean;
  conciliacion: { meses: number; desde: string; hasta: string; area: number; plataforma: number; diferencia: number; pct: number } | null;
  servicio: ServicioEco;
  vencimientos: {
    meses: { mes: string; etiqueta: string; ordenes: number; puestos: number; mensual: number; ids: number[] }[];
    despues: number;
    en90: { ordenes: number; de: number; mensual: number; ids: number[] };
    lista: { id: number; entidad: string; numero: string; fin: string; dias: number; puestos: number; mensual: number }[];
  };
  entidadesMes: { entidadId: number; entidad: string; ordenes: number; prorrateado: number; pct: number }[];
  concentracion: { meses: number; desde: string | null; hasta: string | null; total: number; top3Pct: number; publicas: number; privadas: number; filas: { entidadId: number; entidad: string; tipo: string; valor: number; pct: number; acumulado: number }[] };
  serieVigentes: { mes: string; etiqueta: string; ordenes: number; puestos: number }[];
  /** Los meses detenidos, uno por fila (los mismos del PDF y la hoja de cálculo). */
  cobros: ItemCobro[];
  matriz: { meses: string[]; filas: { entidad: string; region: string | null; celdas: Record<string, { monto: number; puestos: number; parcial: boolean }>; total: number }[] };
  ordenes: OrdenEco[];
  datosFaltantes: { sinMonto: number; sinRegion: number; sinHoras: number; porCompletar: number; porCompletarIds: number[]; sinFechas?: { id: number; numero: string; entidad: string; baja: boolean; finalizada?: boolean }[] };
  armas: { total: number; porCategoria: { categoria: string; total: number; enBodega: number }[] } | null;
  /** Avisos del Dashboard: provincias con tantos contratos vigentes o más como dice la Configuración (sin filtros de pantalla). */
  alertas: { umbralProvincia: number; provincias: { provincia: string; contratos: number; puestos: number; ids: number[] }[] };
}

export interface ConfigDashboardCP { umbralContratosProvincia: number; porDefecto: number }
export const getConfigDashboardCP = (): Promise<ConfigDashboardCP> => api.get(`${BASE}/dashboard-config`).then((r) => r.data);
export const guardarConfigDashboardCP = (umbralContratosProvincia: number): Promise<ConfigDashboardCP> =>
  api.put(`${BASE}/dashboard-config`, { umbralContratosProvincia }).then((r) => r.data);

const limpiarFiltros = (p: FiltrosEconomista) => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== '' && v != null));
export const getInformeEconomista = (p: FiltrosEconomista): Promise<InformeEconomista> =>
  api.get(`${BASE}/informe-economista`, { params: limpiarFiltros(p) }).then((r) => r.data);
export const getEvolucionEconomista = (p: FiltrosEconomista): Promise<EvolucionEconomista> =>
  api.get(`${BASE}/informe-economista/evolucion`, { params: limpiarFiltros(p) }).then((r) => r.data);
export const descargarInformeEconomista = (formato: 'excel' | 'pdf', p: FiltrosEconomista): Promise<Blob> =>
  api.get(`${BASE}/informe-economista/${formato}`, { params: limpiarFiltros(p), responseType: 'blob' }).then((r) => r.data);

export interface EconomiaContrato {
  contratoId: number;
  lugarServicio: string | null;
  provincia: string | null;
  region: string | null;
  puestosContratados: number | null;
  horasServicio: number | null;
  armamento: string | null;
  supervisor: string | null;
  duracionMeses: number | null;
  curDevengado: number | null;
  observacion: string | null;
  baja: boolean;
  armaLetal: number | null;
  armaMovil: number | null;
  armaFogueo: number | null;
  armaTraumatica: number | null;
  sinArma: number | null;
  decomiso: number | null;
  facturaMensualArea: number | null;
  variacionEmisionCur: number | null;
  variacionDesembolso: number | null;
  estadoArea: string | null;
  /** Solo lectura: armas del inventario de Operaciones asignadas a los puestos de la orden. */
  armasAsignadas?: ArmasAsignadas;
}
export interface ArmasAsignadas {
  puestos: number;
  puestosConArma: number;
  total: number;
  porTipo: Record<string, number>;
  porClase: Record<string, number>;
}
export const getEconomiaContrato = (id: number): Promise<EconomiaContrato> => api.get(`${BASE}/contratos/${id}/economia`).then((r) => r.data);
export const guardarEconomiaContrato = (id: number, datos: Partial<EconomiaContrato>): Promise<EconomiaContrato> => api.put(`${BASE}/contratos/${id}/economia`, datos).then((r) => r.data);

// ---------------------------------------------------------------- Cobros mes a mes de cada orden (2026-12-17)
// Factura (Contabilidad) → CUR (Contratación Pública) → Pago (sale del cobro de Contabilidad). El servidor decide el paso de cada mes.

export type PasoDinero = 'SIN_FACTURA' | 'SIN_CUR' | 'SIN_PAGO';
/** Los tres pasos del dinero más el aviso aparte de un CUR por confirmar (falta su número o su fecha; lo completa Contratación Pública). */
export type PasoCobro = PasoDinero | 'CUR_POR_CONFIRMAR';
export type EstadoMesCobro = PasoDinero | 'PAGADO' | 'EN_CURSO' | 'FACTURA_SIN_LIGAR';

export interface ConfigCobros {
  diasSinFactura: number;
  diasSinCur: number;
  diasSinPago: number;
  /** AAAA-MM: los meses anteriores no se cuentan como detenidos. */
  contarDesde: string;
  ultimaRevision: string | null;
}

export interface MesCobro {
  mes: string;
  etiqueta: string;
  desde: string;
  hasta: string;
  cerrado: boolean;
  enCurso: boolean;
  estado: EstadoMesCobro;
  dias: number | null;
  detenido: boolean;
  anteriorAlSeguimiento: boolean;
  valorEsperado: number | null;
  factura: { ids: number[]; numeros: string[]; total: number; saldo: number; fechaEmision: string | null; emitidas: number; borradores: number } | null;
  cur: { numero: string | null; fecha: string | null; porConfirmar: boolean } | null;
  pago: { fecha: string | null; monto: number; completo: boolean } | null;
}

export interface ExplicacionPaso { paso: PasoCobro; etiqueta: string; texto: string; area?: string }

export interface CobrosDeOrden {
  contratoId: number;
  numero: string;
  entidad: string;
  valorMensual: number | null;
  hoy: string;
  config: ConfigCobros;
  aviso: string | null;
  meses: MesCobro[];
  explicacion: ExplicacionPaso[];
}

export interface ItemCobro {
  contratoId: number;
  numero: string;
  entidadId: number;
  entidad: string;
  tipoEntidad: string;
  region: string | null;
  mes: string;
  etiquetaMes: string;
  paso: PasoCobro;
  etiquetaPaso: string;
  area: string;
  dias: number | null;
  plazo: number;
  detenido: boolean;
  valor: number;
  facturas: string[];
  curNumero: string | null;
}

export interface TotalPasoCobro { meses: number; valor: number; detenidos: number; valorDetenido: number; ordenes: number }

export interface CobrosPendientes {
  hoy: string;
  config: ConfigCobros;
  totales: Record<PasoCobro, TotalPasoCobro>;
  items: ItemCobro[];
  explicacion: ExplicacionPaso[];
}

export type PorCobrarEntidades = Omit<CobrosPendientes, 'items' | 'totales'> & {
  totales: Record<PasoDinero, TotalPasoCobro>;
  entidades: {
    entidadId: number;
    entidad: string;
    ordenes: number;
    sinFactura: { meses: number; valor: number; detenidos: number };
    sinCur: { meses: number; valor: number; detenidos: number };
    sinPago: { meses: number; valor: number; detenidos: number };
    total: number;
    detenidos: number;
    items: ItemCobro[];
  }[];
};

export const getCobrosDeOrden = (contratoId: number): Promise<CobrosDeOrden> => api.get(`${BASE}/contratos/${contratoId}/cobros`).then((r) => r.data);
export const guardarCurMes = (contratoId: number, mes: string, data: { numero: string; fecha?: string }): Promise<CobrosDeOrden> =>
  api.put(`${BASE}/contratos/${contratoId}/cobros/${mes}/cur`, data).then((r) => r.data);
export const quitarCurMes = (contratoId: number, mes: string): Promise<CobrosDeOrden> => api.delete(`${BASE}/contratos/${contratoId}/cobros/${mes}/cur`).then((r) => r.data);
export const getCobrosDetenidos = (p: { tipo?: string; region?: string }): Promise<CobrosPendientes> =>
  api.get(`${BASE}/cobros/detenidos`, { params: limpiarFiltros(p as FiltrosEconomista) }).then((r) => r.data);
export const getConfigCobros = (): Promise<ConfigCobros> => api.get(`${BASE}/cobros/config`).then((r) => r.data);
export const guardarConfigCobros = (data: Partial<ConfigCobros>): Promise<ConfigCobros> => api.put(`${BASE}/cobros/config`, data).then((r) => r.data);
export const revisarAvisosCobros = (): Promise<{ avisos: { paso: PasoCobro; area: string; nuevos: number; personas: number }[] }> => api.post(`${BASE}/cobros/avisos/revisar`).then((r) => r.data);
export const getPorCobrarEntidades = (): Promise<PorCobrarEntidades> => api.get('/contabilidad/por-cobrar-entidades').then((r) => r.data);
