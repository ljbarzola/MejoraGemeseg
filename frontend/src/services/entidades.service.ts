import { api } from './auth.service';

export type EntidadTipo = 'PUBLICA' | 'PRIVADA';

export interface Entidad {
  id: number;
  nombre: string;
  tipo: EntidadTipo;
  activo: boolean;
  companyId: number;
  createdAt: string;
  updatedAt: string;
  // Calculado en el backend (nunca persistido) — false si el nombre no sigue
  // el formato recomendado "Provincia - Entidad". El espacio alrededor del
  // guion no importa. Solo viene en
  // la respuesta de getEntidades(); puramente informativo.
  formatoValido?: boolean;
  /** Catálogo único (2026-12-11): true = es una entidad del catálogo de Contratación Pública (nombre, tipo y estado salen de allí). false = entidad vieja de RRHH sin enlazar. */
  enlazada?: boolean;
  cpEntidadId?: number | null;
  /** Nombre con el que RRHH la tenía (carpeta de Drive), solo si es distinto del oficial. */
  nombreRrhh?: string | null;
}

export interface EntidadCpOpcion { id: number; nombre: string; tipo: EntidadTipo; archivada: boolean; libre: boolean }

export type RequisitoAplicaA = 'GLOBAL' | 'PUBLICA' | 'PRIVADA' | 'ENTIDAD';
export type DuracionUnidad = 'DIAS' | 'MESES' | 'ANIOS';
export type AnticipacionUnidad = 'DIAS' | 'SEMANAS' | 'MESES';

export interface RequisitoDocumento {
  id: number;
  nombre: string;
  aplicaA: RequisitoAplicaA;
  entidadId: number | null;
  entidad?: Entidad | null;
  // Cada cuánto vence este tipo de documento. null = no vence / no aplica.
  duracionValor: number | null;
  duracionUnidad: DuracionUnidad | null;
  // Con cuánta anticipación avisar antes del vencimiento.
  anticipacionValor: number;
  anticipacionUnidad: AnticipacionUnidad;
  companyId: number;
  createdAt: string;
}

// Historial de solo lectura: lo genera el sync de Drive (Listado de
// Guardias → "Sincronizar Drive"), nunca se crea a mano.
export interface AsignacionGuardia {
  id: number;
  cedula: string;
  /** Cédula real según el padrón (la misma que ve Guardias); `cedula` es la clave interna. */
  cedulaReal?: string | null;
  nombreGuardia: string;
  entidadId: number;
  entidad?: Entidad;
  fechaInicio: string;
  fechaFin: string | null;
  companyId: number;
  createdBy: number;
  createdAt: string;
}

export type RequisitoEstado = 'CUMPLIDO' | 'FALTANTE' | 'VENCIDO' | 'POR_VENCER';

export interface DocumentoCumplimiento {
  id: number;
  fileName: string;
  fileUrl: string;
  driveFileId: string;
  issueDate: string | null;
  expiryDate: string | null;
}

export interface RequisitoConEstado {
  requisito: RequisitoDocumento;
  estado: RequisitoEstado;
  documento?: DocumentoCumplimiento;
}

export interface ComplianceGuardiaDetail {
  cedula: string;
  tieneAsignacion: boolean;
  mensaje: string | null;
  asignacion: AsignacionGuardia | null;
  entidad: Entidad | null;
  requisitos: RequisitoConEstado[];
}

export interface ComplianceOverviewItem {
  asignacion: AsignacionGuardia;
  entidad: Entidad;
  requisitosFaltantes: RequisitoConEstado[];
  requisitosVencidos: RequisitoConEstado[];
  requisitosPorVencer: RequisitoConEstado[];
  totalRequisitos: number;
  cumplidos: number;
}

// ENTIDADES

export const getEntidades = (): Promise<Entidad[]> =>
  api.get('/personal/entidades').then((r) => r.data);

/** Entidades de Contratación Pública a las que se puede enlazar una entidad vieja de RRHH. */
export const getEntidadesCpParaEnlazar = (): Promise<EntidadCpOpcion[]> =>
  api.get('/personal/entidades/catalogo-cp').then((r) => r.data);

export const enlazarEntidad = (id: number, cpEntidadId: number): Promise<{ ok: true }> =>
  api.post(`/personal/entidades/${id}/enlazar`, { cpEntidadId }).then((r) => r.data);

export const updateEntidad = (
  id: number,
  data: Partial<{ nombre: string; tipo: EntidadTipo; activo: boolean }>,
): Promise<Entidad> => api.patch(`/personal/entidades/${id}`, data).then((r) => r.data);

// FUSIÓN DE CÉDULAS DUPLICADAS (solo ADMIN — ver AGENTS.md, operación
// irreversible sobre datos reales; siempre revisar preview() antes de mergeCedulas()).

export interface CedulaMergePreview {
  folderOrigen: { employeeName: string; cedula: string; folderUrl: string } | null;
  folderDestino: { employeeName: string; cedula: string; folderUrl: string } | null;
  conteos: Record<string, number>;
  colisiones: Record<string, boolean>;
  puedeFusionar: boolean;
}

export interface CedulaMergeResult {
  cedulaOrigen: string;
  cedulaDestino: string;
  nombreDestino: string;
  resumen: Record<string, number>;
}

export interface CedulaMergeLog {
  id: number;
  cedulaOrigen: string;
  cedulaDestino: string;
  nombreDestino: string;
  resumen: Record<string, number>;
  mergedAt: string;
  merger: { id: number; fullName: string };
}

export const previewCedulaMerge = (cedulaOrigen: string, cedulaDestino: string): Promise<CedulaMergePreview> =>
  api.get('/personal/cedula-merge/preview', { params: { cedulaOrigen, cedulaDestino } }).then((r) => r.data);

export const mergeCedulas = (cedulaOrigen: string, cedulaDestino: string): Promise<CedulaMergeResult> =>
  api.post('/personal/cedula-merge', { cedulaOrigen, cedulaDestino }).then((r) => r.data);

export const getCedulaMergeHistorial = (): Promise<CedulaMergeLog[]> =>
  api.get('/personal/cedula-merge/historial').then((r) => r.data);

export const deleteEntidad = (id: number) => api.delete(`/personal/entidades/${id}`);

// REQUISITOS DE DOCUMENTO

export const getRequisitos = (params?: { aplicaA?: string; entidadId?: number }): Promise<RequisitoDocumento[]> =>
  api.get('/personal/requisitos-documento', { params }).then((r) => r.data);

export const createRequisito = (data: {
  nombre: string;
  aplicaA: RequisitoAplicaA;
  entidadId?: number;
  duracionValor?: number | null;
  duracionUnidad?: DuracionUnidad | null;
  anticipacionValor?: number;
  anticipacionUnidad?: AnticipacionUnidad;
}): Promise<RequisitoDocumento> => api.post('/personal/requisitos-documento', data).then((r) => r.data);

export const updateRequisito = (
  id: number,
  data: Partial<{
    nombre: string;
    aplicaA: RequisitoAplicaA;
    entidadId: number;
    duracionValor: number | null;
    duracionUnidad: DuracionUnidad | null;
    anticipacionValor: number;
    anticipacionUnidad: AnticipacionUnidad;
  }>,
): Promise<RequisitoDocumento> => api.patch(`/personal/requisitos-documento/${id}`, data).then((r) => r.data);

export const deleteRequisito = (id: number) => api.delete(`/personal/requisitos-documento/${id}`);

// PADRÓN DE GUARDIAS

export interface GuardiaPadron {
  /** Nombre completo tal como está la carpeta en Drive ("APELLIDOS NOMBRES"). */
  name: string;
  apellidos: string;
  nombres: string;
  /**
   * false = la separación se dedujo del nombre completo (se asumieron dos
   * apellidos) porque esa persona no tiene el formulario de postulación
   * guardado. La interfaz lo advierte en vez de darlo por cierto.
   */
  nombreSeparadoExacto: boolean;
  cedula: string;
  /** Cédula de verdad: `cedula` es la clave interna con la que RRHH guarda su ficha (puede ser «ID-…») y no se muestra. */
  cedulaReal?: string | null;
  lastSyncAt: string | null;
  /** true = la creó Operaciones desde un viaje y todavía no tiene carpeta en Drive. */
  sinCarpeta?: boolean;
  /** Día de ingreso (AAAA-MM-DD) guardado en su ficha; null si nadie lo ha puesto. */
  fechaIngreso?: string | null;
  /** true = ya salió (su movimiento más reciente es una salida completada en RRHH). */
  fuera?: boolean;
}

// Vive en RRHH (/personal/guardias), no en Custodias: esta pantalla es de
// RRHH y no debe fallar con "No tienes acceso a CUSTODIAS" en una empresa
// que no tiene contratado ese módulo.
export const getGuardias = (): Promise<GuardiaPadron[]> =>
  api.get('/personal/guardias').then((r) => r.data);

/** Corrige SOLO la fecha de ingreso (AAAA-MM-DD; null la borra). Pueden RRHH y Operaciones. El estado no se cambia aquí. */
export const setFechaIngresoGuardia = (cedula: string, fechaIngreso: string | null) =>
  api
    .patch(`/personal/guardias/${encodeURIComponent(cedula)}/fecha-ingreso`, { fechaIngreso })
    .then((r) => r.data as { cedula: string; fechaIngreso: string | null });

// ASIGNACIONES DE GUARDIAS (historial de solo lectura, generado por el sync
// de Drive — ver syncEntidadesFolder más abajo)

export const getAsignaciones = (params?: {
  cedula?: string;
  entidadId?: number;
  activasOnly?: boolean;
}): Promise<AsignacionGuardia[]> => api.get('/personal/asignaciones', { params }).then((r) => r.data);

export const getHistorialAsignaciones = (cedula: string): Promise<AsignacionGuardia[]> =>
  api.get(`/personal/asignaciones/guardia/${cedula}/historial`).then((r) => r.data);

// Válvula de seguridad: elimina una fila del historial si el sync generó
// algo erróneo por una mala configuración temporal de Drive. No es el flujo
// normal — el historial se mantiene solo con cada sincronización.
export const deleteAsignacion = (id: number) => api.delete(`/personal/asignaciones/${id}`);

// CUMPLIMIENTO POR ENTIDAD

export const getComplianceOverview = (): Promise<ComplianceOverviewItem[]> =>
  api.get('/personal/cumplimiento-entidades').then((r) => r.data);

export const getComplianceForGuardia = (cedula: string): Promise<ComplianceGuardiaDetail> =>
  api.get(`/personal/cumplimiento-entidades/${cedula}`).then((r) => r.data);

// VENCIMIENTO DE DOCUMENTOS (Fase A: carga manual por RRHH)

export const updateDocumentExpiry = (
  driveFileId: string,
  data: { issueDate?: string; expiryDate?: string },
) => api.patch(`/personal/drive/documents/${driveFileId}/expiry`, data).then((r) => r.data);

// LECTURA DE FECHA POR IA (Fase B: solo propone, RRHH confirma/corrige y
// guarda con updateDocumentExpiry de arriba — este endpoint nunca persiste).

export type ExtractExpiryReason = 'SIN_TEXTO' | 'RESPUESTA_INVALIDA' | 'ERROR_DRIVE' | 'ERROR_IA';

export interface ExtractExpiryResult {
  success: boolean;
  reason?: ExtractExpiryReason;
  message?: string;
  fechaEmision?: string | null;
  fechaVencimiento?: string | null;
  confianza?: 'alta' | 'media' | 'baja';
  notas?: string | null;
  textoExtraido?: string;
}

export const extractDocumentExpiry = (driveFileId: string): Promise<ExtractExpiryResult> =>
  api.post(`/personal/drive/documents/${driveFileId}/extract-expiry`).then((r) => r.data);

// RECORDATORIOS DE VENCIMIENTO (envío manual y personalizado por guardia —
// sin cron automático: RRHH decide a quién y cuándo notificar).

export type MedioRecordatorio = 'EMAIL' | 'WHATSAPP';

export interface RecordatorioResult {
  enviado: boolean;
  cantidadNotificada: number;
  message?: string;
}

export const enviarRecordatorio = (cedula: string, medio: MedioRecordatorio): Promise<RecordatorioResult> =>
  api.post(`/personal/cumplimiento-entidades/guardia/${cedula}/enviar-recordatorio`, { medio }).then((r) => r.data);

// CONTACTO DEL GUARDIA (correo para recordatorios, independiente de la
// entidad en la que esté hoy — sobrevive a que rote de entidad)

export interface GuardiaContacto {
  id: number;
  cedula: string;
  email: string;
  companyId: number;
  updatedAt: string;
}

export const getGuardiaContacto = (cedula: string): Promise<GuardiaContacto | null> =>
  api.get(`/personal/guardia-contacto/${cedula}`).then((r) => r.data);

export const setGuardiaContacto = (cedula: string, email: string): Promise<GuardiaContacto> =>
  api.patch(`/personal/guardia-contacto/${cedula}`, { email }).then((r) => r.data);

// FICHA PERSONAL (datos editables desde la app — nunca desde Drive. Es la
// fuente de la verdad de la ficha.)

export interface GuardiaFichaPersonal {
  cedula: string;
  // Vacía cuando la persona todavía no tiene cédula de 10 dígitos.
  cedulaVisible?: string;
  telefono: string | null;
  email: string | null;
  direccion: string | null;
  fechaNacimiento: string | null;
  contactoEmergenciaNombre: string | null;
  contactoEmergenciaTelefono: string | null;
  horario: string | null;
  puestoFormal: string | null;
  salarioAcordado: number | null;
  camposPersonalizados: Record<string, string>;
  // Calculado desde el último MovimientoPersonal del guardia (ver
  // MovimientoPersonalService.isActivo) — no depende de que exista fila de
  // ficha, siempre viene presente.
  activo: boolean;
  updatedAt?: string;
}

export interface UpdateGuardiaFichaPersonalInput {
  telefono?: string | null;
  email?: string | null;
  direccion?: string | null;
  fechaNacimiento?: string | null;
  contactoEmergenciaNombre?: string | null;
  contactoEmergenciaTelefono?: string | null;
  horario?: string | null;
  puestoFormal?: string | null;
  salarioAcordado?: number | null;
  camposPersonalizados?: Record<string, string>;
  cedulaIngresada?: string | null;
}

export const getGuardiaFicha = (cedula: string): Promise<GuardiaFichaPersonal> =>
  api.get(`/personal/guardia-ficha/${cedula}`).then((r) => r.data);

// Para la exportación configurable del listado de guardias — trae todas las
// fichas de la empresa de una sola vez.
export const getAllGuardiaFichas = (): Promise<GuardiaFichaPersonal[]> =>
  api.get('/personal/guardia-ficha').then((r) => r.data);

export const setGuardiaFicha = (
  cedula: string,
  data: UpdateGuardiaFichaPersonalInput,
): Promise<GuardiaFichaPersonal> => api.patch(`/personal/guardia-ficha/${cedula}`, data).then((r) => r.data);

// CAMPOS PERSONALIZADOS DE LA FICHA PERSONAL — creables desde la UI por
// cualquier usuario con acceso al módulo (ver PersonalFieldsConfigModal).

export type PersonalFieldType = 'TEXT' | 'NUMBER' | 'DATE' | 'BOOLEAN' | 'LIST';
export type PersonalFieldScope = 'GUARDIA' | 'PERSONAL_ADMIN';
/** EMERGENCIA = subsección «Contacto de emergencia» de Datos personales (2026-12-24). */
export type PersonalFieldCategory = 'PERSONAL' | 'EMERGENCIA' | 'LABORAL' | 'ENTRENAMIENTO';

export interface PersonalFieldDefinition {
  id: number;
  key: string;
  label: string;
  type: PersonalFieldType;
  category: PersonalFieldCategory;
  // Puramente informativo (asterisco rojo + insignia "N campos requeridos sin
  // completar" en la Ficha Personal) — nunca bloquea guardar, y no se mezcla
  // con compliancePercent (esa métrica mide documentos, no campos).
  required: boolean;
  /** Opciones de un campo tipo Lista (null en los demás tipos). */
  options?: string[] | null;
  order: number;
}

export const getPersonalFieldDefinitions = (scope: PersonalFieldScope = 'GUARDIA'): Promise<PersonalFieldDefinition[]> =>
  api.get('/personal/personal-field-definitions', { params: { scope } }).then((r) => r.data);

export const createPersonalFieldDefinition = (data: { label: string; type: PersonalFieldType; scope?: PersonalFieldScope; category?: PersonalFieldCategory; required?: boolean; options?: string[] }): Promise<PersonalFieldDefinition> =>
  api.post('/personal/personal-field-definitions', data).then((r) => r.data);

export const updatePersonalFieldDefinition = (id: number, data: { label?: string; order?: number; required?: boolean; type?: PersonalFieldType; options?: string[]; category?: PersonalFieldCategory }): Promise<PersonalFieldDefinition> =>
  api.patch(`/personal/personal-field-definitions/${id}`, data).then((r) => r.data);

export const deletePersonalFieldDefinition = (id: number) => api.delete(`/personal/personal-field-definitions/${id}`);

/** Nuevo orden de TODOS los campos del grupo (la posición en la lista es el orden) y la sección de cada uno. Devuelve la lista ya guardada. */
export const reordenarPersonalFieldDefinitions = (scope: PersonalFieldScope, campos: { id: number; category: PersonalFieldCategory }[]): Promise<PersonalFieldDefinition[]> =>
  api.post('/personal/personal-field-definitions/reordenar', { scope, campos }).then((r) => r.data);

/** Cuántas fichas tienen algo escrito en el campo (para avisar antes de quitarlo). */
export const getUsoPersonalFieldDefinition = (id: number): Promise<{ conDato: number }> =>
  api.get(`/personal/personal-field-definitions/${id}/uso`).then((r) => r.data);

/** Datos propios de la ficha (Sexo, Estado civil, Lugar de residencia, Notas) que la empresa ocultó. */
export const getPersonalFichaOcultos = (scope: PersonalFieldScope = 'GUARDIA'): Promise<string[]> =>
  api.get('/personal/personal-ficha-ocultos', { params: { scope } }).then((r) => r.data);

export const setPersonalFichaOculto = (scope: PersonalFieldScope, clave: string, oculto: boolean): Promise<string[]> =>
  api.put('/personal/personal-ficha-ocultos', { scope, clave, oculto }).then((r) => r.data);

// SYNC DE LA CARPETA DE ENTIDADES (Raíz → Público/Privado → Entidad →
// Guardia). Configurada desde Listado de Guardias.

export interface SyncEntidadesResult {
  entidadesCreadas: string[];
  entidadesRenombradas: string[];
  entidadesTipoDistinto: string[];
  entidadesColisionNombre: string[];
  guardiasActualizados: number;
  documentos: number;
  fichasPersonales: number;
  asignacionesAbiertas: number;
  asignacionesCerradas: number;
  carpetasNoReconocidas: string[];
  guardiasNoReconocidos: string[];
  renombresIgnorados: string[];
  // Puramente informativo — carpetas de guardia que no siguen el estándar
  // "Apellidos Nombres". Se sincronizan igual, nunca se renombra nada.
  guardiasFormatoInvalido: string[];
  guardiasFueraConCarpetaActiva: string[];
  // Puramente informativo (Fase 3.2) — nombres de carpetas de Entidad que no
  // siguen el formato "Provincia - Entidad" (espacios del guion opcionales). Nunca bloquea nada.
  entidadesFormatoInvalido: string[];
  errors: string[];
}

export const syncEntidadesFolder = (): Promise<SyncEntidadesResult> =>
  api.post('/personal/drive/sync-entidades').then((r) => r.data);

// ASIGNAR/MOVER GUARDIA A ENTIDAD — mueve la carpeta del guardia en Drive a
// Público/Privado/<entidad destino> y sincroniza de inmediato (ver
// DriveService.moverGuardiaAEntidad). Drive sigue siendo la fuente de la
// verdad: esto no crea la AsignacionGuardia directamente, la deja abierta
// el sync que corre justo después, en el mismo request.
export interface MoverGuardiaEntidadResult {
  movimiento: { cedula: string; folderId: string; movidoA: string };
  sync: SyncEntidadesResult;
}

// Cuando la entidad destino todavía no tiene carpeta de Drive vinculada y no
// se encontró ninguna carpeta parecida bajo Público/Privado, el backend no
// mueve nada ni crea la carpeta sola: devuelve esto para que el frontend
// confirme con RRHH antes de reintentar con `confirmCrearCarpeta: true`.
export interface MoverGuardiaRequiereConfirmacion {
  requiereConfirmacion: true;
  entidadNombre: string;
  tipoLabel: string;
}

export const moverGuardiaAEntidad = (
  cedula: string,
  entidadId: number,
  confirmCrearCarpeta?: boolean,
): Promise<MoverGuardiaEntidadResult | MoverGuardiaRequiereConfirmacion> =>
  api
    .post(`/personal/drive/guardia/${cedula}/mover-entidad`, { entidadId, confirmCrearCarpeta })
    .then((r) => r.data);

// CONFIGURACION DE NOTIFICACIONES

export interface NotificationConfig {
  senderEmail: string | null;
  senderName: string | null;
  whatsappProvider: string | null;
  whatsappFrom: string | null;
}

export const getNotificationConfig = (): Promise<NotificationConfig | null> =>
  api.get('/personal/notification-config').then((r) => r.data);

// Correo de envío de toda la empresa (Mi Empresa → Correo de envío): mismo dato que la pestaña de RRHH, con el permiso de Mi Empresa.
export interface CorreoEnvioEmpresa { senderEmail: string | null; senderName: string | null }
export const getCorreoEnvioEmpresa = (): Promise<CorreoEnvioEmpresa> =>
  api.get('/personal/notification-config/empresa').then((r) => r.data);
export const updateCorreoEnvioEmpresa = (data: { senderEmail?: string; senderName?: string }): Promise<CorreoEnvioEmpresa> =>
  api.patch('/personal/notification-config/empresa', data).then((r) => r.data);

// Correo de envío de cada módulo (2026-12-09): Ventas, Operaciones (y Custodias), Contratación pública y RRHH. Si un módulo no
// tiene el suyo se usa el general de Mi Empresa, que viene en `general` para poder mostrarlo.
export type ModuloCorreo = 'VENTAS' | 'OPERACIONES' | 'CONTRATACION_PUBLICA' | 'RRHH' | 'CONTABILIDAD';
// 2026-12-10: la casilla puede ser de Google Workspace o de un servidor de correo (SMTP / DirectAdmin). La contraseña NUNCA
// llega al front: solo `tienePassword`. `GENERAL` es la casilla general de Mi Empresa (mismo endpoint).
export type TipoCorreo = 'GOOGLE' | 'SMTP';
export interface SmtpCorreo { host: string; port: number; usuario: string; tienePassword: boolean }
export interface CorreoEnvioModulo {
  senderEmail: string | null;
  senderName: string | null;
  tipo: TipoCorreo;
  smtp: SmtpCorreo | null;
  general: { senderEmail: string | null; senderName: string | null; tipo: TipoCorreo };
  /** El servidor tiene la llave para cifrar contraseñas (sin ella no se puede guardar una casilla SMTP). */
  cifradoDisponible: boolean;
}
export interface GuardarCorreoEnvio {
  tipo: TipoCorreo;
  senderEmail: string;
  senderName: string;
  /** Servidor y puerto vacíos = automáticos (MX del dominio; 465 y luego 587). */
  smtp?: { host?: string; port?: number; usuario?: string; password?: string };
}
export const getCorreoEnvioModulo = (modulo: ModuloCorreo | 'GENERAL'): Promise<CorreoEnvioModulo> =>
  api.get(`/correo-envio/${modulo}`).then((r) => r.data);
export const updateCorreoEnvioModulo = (modulo: ModuloCorreo | 'GENERAL', data: GuardarCorreoEnvio): Promise<CorreoEnvioModulo> =>
  api.patch(`/correo-envio/${modulo}`, data).then((r) => r.data);
/**
 * Tipo de casilla detectado (no guarda nada): GOOGLE = usuario de nuestro Workspace (Gmail API, sin contraseña); GMAIL_PERSONAL =
 * @gmail.com (SMTP de Google con contraseña de aplicación); SMTP = servidor de correo según el MX; SIN_MX / NO_WORKSPACE = avisar.
 */
export interface DeteccionCorreoEnvio { tipo: 'GOOGLE' | 'GMAIL_PERSONAL' | 'SMTP' | 'SIN_MX' | 'NO_WORKSPACE'; host: string | null; mensaje: string | null }
export const detectarCorreoEnvio = (modulo: ModuloCorreo | 'GENERAL', email: string): Promise<DeteccionCorreoEnvio> =>
  api.post(`/correo-envio/${modulo}/detectar`, { email }).then((r) => r.data);
export const probarCorreoEnvio = (modulo: ModuloCorreo | 'GENERAL', para: string): Promise<{ ok: boolean; enviadoA: string[]; desde: string }> =>
  api.post(`/correo-envio/${modulo}/probar`, { para }).then((r) => r.data);

export const updateNotificationConfig = (data: Partial<NotificationConfig>): Promise<NotificationConfig> =>
  api.patch('/personal/notification-config', data).then((r) => r.data);

// Vigilante de vencimientos: aviso diario en la campana de RRHH cuando un documento de un guardia
// cruza un plazo. Se configura aquí; el correo al guardia sigue siendo manual (botón «Enviar recordatorio»).
export interface VigilanteConfig {
  activo: boolean;
  /** Se avisa cuando faltan exactamente estos días (0 = el día que vence). */
  avisarDias: number[];
  /** Mientras siga vencido, repetir el aviso cada N días (0 = no repetir). */
  repetirVencidoDias: number;
  /** Cada lunes, resumen de todo lo pendiente. */
  resumenLunes: boolean;
}

/** Resultado de «Probar ahora»: el aviso de prueba que se dejó en la campana de quien lo pulsó. */
export interface VigilantePrueba {
  revisados: number;
  vencidos: number;
  porVencer: number;
  sinFecha: number;
  faltantes: number;
  mensaje: string;
}

export const getVigilanteConfig = (): Promise<VigilanteConfig> =>
  api.get('/personal/vigilante-vencimientos/config').then((r) => r.data);

export const saveVigilanteConfig = (data: Partial<VigilanteConfig>): Promise<VigilanteConfig> =>
  api.put('/personal/vigilante-vencimientos/config', data).then((r) => r.data);

export const probarVigilante = (): Promise<VigilantePrueba> =>
  api.post('/personal/vigilante-vencimientos/probar').then((r) => r.data);

export interface ContratoVigencia { id: number; numero: string; objeto: string | null; estado: string; fechaInicio: string; fechaFin: string }
/** Vigencias de los contratos de la entidad enlazada (solo lectura). */
export const getContratosDeEntidad = (id: number): Promise<ContratoVigencia[]> =>
  api.get(`/personal/entidades/${id}/contratos`).then((r) => r.data);

export interface SugerenciaEnlace { id: number; nombre: string; motivo: string; libre: boolean }
/** A qué entidad de Contratación Pública se parece una sin enlazar. Solo sugiere. */
export const getSugerenciasEnlace = (id: number): Promise<{ sugerencias: SugerenciaEnlace[]; noParece: string | null }> =>
  api.get(`/personal/entidades/${id}/sugerencias`).then((r) => r.data);
