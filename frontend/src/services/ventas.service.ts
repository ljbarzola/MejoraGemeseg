import { api } from './auth.service';

// ==================== TYPES ====================
export interface TableColumn {
  key: string;
  label: string;
  type: 'TEXT' | 'NUMBER' | 'DATE';
}

export interface TableFieldConfig {
  columns: TableColumn[];
  maxRows: number;
}

export interface SalesTemplateField {
  id: number;
  templateId: number;
  variableName: string;
  label: string;
  fieldType: string;
  isRequired: boolean;
  isClientField: boolean;
  defaultValue?: string;
  dropdownOptions: string[];
  allowMultiple?: boolean;
  allowOther?: boolean;
  tableConfig?: TableFieldConfig | null;
  clientPrompt?: string | null;
  clientFieldKey?: string | null;
  order: number;
}

export interface SalesTemplate {
  id: number;
  name: string;
  description?: string;
  driveUrl?: string;
  docxPath?: string;
  generatedPdfPath?: string;
  emailSubject?: string;
  emailBody?: string;
  numberingPrefix?: string | null;
  numberingDigits: number;
  numberingNext: number;
  driveFolderId?: string | null;
  documentType?: string | null;
  // Sucursales de la numeración (solo viene al abrir una plantilla). Vacío = usa el prefijo único.
  numberingBranches?: SucursalNumeracion[];
  companyId: number;
  createdBy: number;
  createdAt: string;
  fields?: SalesTemplateField[];
  _count?: { fields: number; contracts: number };
}

export interface SalesContractDocument {
  id: number;
  contractId: number;
  type: 'GENERADO' | 'ENVIADO' | 'FIRMADO';
  filePath: string;
  createdAt: string;
}

export interface SalesContract {
  id: number;
  // null = documento subido ya hecho (sin plantilla): no se genera ni se envía a firma desde el sistema.
  templateId?: number | null;
  template?: SalesTemplate;
  clientName: string;
  clientEmail: string;
  clientPhone?: string;
  clientCompany?: string;
  clientRuc?: string;
  clientAddress?: string;
  fieldValues: Record<string, any>;
  annexA?: any;
  annexB?: any;
  annexC?: any;
  contractNumber?: string | null;
  generatedPdfPath?: string;
  signwellDocumentId?: string;
  signwellStatus?: string;
  status: string;
  sentAt?: string;
  signedAt?: string;
  clientFillToken?: string | null;
  clientFilledAt?: string | null;
  salesClientId?: number | null;
  salesClient?: { id: number; name: string } | null;
  // Tipo de documento (Contrato, Garantía...); «Otro» trae su nombre en documentTypeOther. null = sin tipo.
  documentType?: string | null;
  documentTypeOther?: string | null;
  // Contrato al que pertenece, si está colgado de uno.
  agreementLink?: { agreement: { id: number; title?: string | null } } | null;
  companyId: number;
  createdBy: number;
  createdAt: string;
}

export interface PublicFillField {
  variableName: string;
  label: string;
  tableConfig: TableFieldConfig;
  value: Record<string, string>[];
}

export interface PublicContractFill {
  clientName: string;
  alreadySubmitted: boolean;
  // Contexto para quien abre el enlace: quién envía, qué documento es y para qué se pide la información.
  empresa: { nombre: string; logoUrl: string | null };
  documento: { nombre: string; plantilla: string | null; numero: string | null };
  servicios: string[];
  vigencia: string | null;
  proposito: string;
  porCompletar: string[]; // tablas que llena aquí
  alFirmar: string[]; // campos que completará al firmar
  fields: PublicFillField[];
}

// ==================== TEMPLATES ====================
export const getTemplates = () =>
  api.get('/ventas/templates').then(r => r.data);

export const getTemplate = (id: number) =>
  api.get(`/ventas/templates/${id}`).then(r => r.data);

export const createTemplate = (data: { name: string; description?: string; driveUrl?: string; emailSubject?: string; emailBody?: string }) =>
  api.post('/ventas/templates', data).then(r => r.data);

export const updateTemplate = (id: number, data: any) =>
  api.patch(`/ventas/templates/${id}`, data).then(r => r.data);

export const deleteTemplate = (id: number) =>
  api.delete(`/ventas/templates/${id}`).then(r => r.data);

export const downloadFromDrive = (templateId: number) =>
  api.post(`/ventas/templates/${templateId}/download-drive`).then(r => r.data);

export const uploadTemplateDocx = (templateId: number, file: File) => {
  const formData = new FormData();
  formData.append('file', file);
  return api.post(`/ventas/templates/${templateId}/upload-docx`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }).then(r => r.data);
};

export const detectVariables = (templateId: number) =>
  api.post(`/ventas/templates/${templateId}/detect-variables`).then(r => r.data);

export const saveTemplateFields = (templateId: number, fields: any[]) =>
  api.post(`/ventas/templates/${templateId}/fields`, { fields }).then(r => r.data);

// ==================== CONTRACTS ====================
export const getContracts = (params?: { status?: string; templateId?: number; sinCliente?: boolean }) =>
  api.get('/ventas/contratos', { params }).then(r => r.data);

export const getContract = (id: number) =>
  api.get(`/ventas/contratos/${id}`).then(r => r.data);

export const createContract = (data: any) =>
  api.post('/ventas/contratos', data).then(r => r.data);

export const updateContract = (id: number, data: any) =>
  api.patch(`/ventas/contratos/${id}`, data).then(r => r.data);

export interface GenerateContractPdfResult {
  success: boolean;
  pdfUrl: string;
  // Presente solo si el respaldo en Google Drive falló — el PDF se generó
  // igual (ver uploadToDriveIfConfigured en el backend).
  driveWarning?: string;
}

export const generateContractPdf = (contractId: number): Promise<GenerateContractPdfResult> =>
  api.post(`/ventas/contratos/${contractId}/generate`).then(r => r.data);

export interface SendContractResult {
  success: boolean;
  documentId: string;
  // Link directo de la sesión de firma en SignWell para el destinatario del
  // contrato — se puede copiar y abrir sin depender de que el correo llegue
  // (útil en pruebas, con SIGNWELL_TEST_MODE). No es exclusivo de ninguna
  // plantilla: SignWell lo genera para cualquier documento enviado.
  signingUrl: string | null;
  // Presente solo si el respaldo en Google Drive falló — el envío en sí ya
  // se completó igual (ver uploadToDriveIfConfigured en el backend).
  driveWarning?: string;
}

// `email`: lo que la ficha muestra en "Envío de correo" (Para/Asunto/Mensaje).
export const sendContract = (
  contractId: number,
  email?: { email?: string; subject?: string; message?: string },
): Promise<SendContractResult> =>
  api.post(`/ventas/contratos/${contractId}/send`, email ?? {}).then(r => r.data);

export interface SignatureStatus {
  documentId: string;
  status: string;
  contractStatus: string;
  recipients: Array<{
    name: string | null;
    email: string | null;
    status: string | null;
    bounced: boolean;
    bouncedDetails: string | null;
    signingUrl: string | null;
  }>;
  // Presente solo si, al detectar que el documento ya se firmó, el respaldo
  // en Google Drive del PDF firmado falló (ver uploadToDriveIfConfigured).
  driveWarning?: string;
}

export const getContractSignatureStatus = (contractId: number): Promise<SignatureStatus> =>
  api.get(`/ventas/contratos/${contractId}/signature-status`).then(r => r.data);

export const deleteContract = (id: number) =>
  api.delete(`/ventas/contratos/${id}`).then(r => r.data);

// Público (sin sesión) — para el link que completa el cliente
export const getPublicContractFill = (token: string): Promise<PublicContractFill> =>
  api.get(`/ventas/contratos/public/${token}`).then(r => r.data);

// El servidor guarda y responde de inmediato; el PDF y el envío a firma son un segundo paso
// (`procesarPublicContractFill`) y la persona firma desde el correo de SignWell. `alreadySubmitted` = ya había enviado antes (no es un error).
export interface PublicContractProcesarResult {
  success: true;
  enviado: boolean; // true = ya salió a firma (le llega el correo de SignWell); false = el equipo lo termina
}

// Segundo paso: genera el PDF y lo manda a firma (la respuesta tarda unos segundos). Idempotente.
export const procesarPublicContractFill = (token: string): Promise<PublicContractProcesarResult> =>
  api.post(`/ventas/contratos/public/${token}/procesar`).then(r => r.data);

// «Generar y enviar» desde la app (respaldo cuando el envío automático no salió).
export const generarYEnviarContrato = (contractId: number) =>
  api.post(`/ventas/contratos/${contractId}/generar-y-enviar`).then(r => r.data);

export interface PublicContractFillResult {
  success: true;
  alreadySubmitted?: boolean;
}

// Manda por correo el enlace para que el cliente complete su información.
export const enviarEnlaceCliente = (contractId: number, email?: string): Promise<{ success: true; enviadoA: string }> =>
  api.post(`/ventas/contratos/${contractId}/enviar-enlace`, { email }).then(r => r.data);

export const submitPublicContractFill = (token: string, values: Record<string, any>): Promise<PublicContractFillResult> =>
  api.post(`/ventas/contratos/public/${token}/submit`, { values }).then(r => r.data);

export const getContractDocuments = (contractId: number): Promise<SalesContractDocument[]> =>
  api.get(`/ventas/contratos/${contractId}/documents`).then(r => r.data);

export interface UploadSignedContractResult {
  success: boolean;
  filePath: string;
  // Presente solo si el respaldo en Google Drive falló — la subida en sí ya
  // se completó igual (ver uploadToDriveIfConfigured en el backend).
  driveWarning?: string;
}

// Sube a mano el PDF ya firmado — respaldo para cuando el webhook de
// SignWell no está configurado en este entorno (ver ventas-contratos.md).
export const uploadSignedContract = (contractId: number, file: File): Promise<UploadSignedContractResult> => {
  const formData = new FormData();
  formData.append('file', file);
  return api.post(`/ventas/contratos/${contractId}/documents/signed`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }).then(r => r.data);
};

export interface SubirDocumentoInput {
  salesClientId: number;
  agreementId?: number;
  titulo?: string;
  firmado: boolean;
  // Tipo de documento (obligatorio); con 'OTRO' hay que dar su nombre en tipoOtro.
  tipo: string;
  tipoOtro?: string;
}

// Sube un documento que ya existe (p. ej. el contrato firmado en PDF) sin plantilla ni firma
// electrónica: crea el documento del cliente y, si se indica, lo cuelga de uno de sus contratos.
export const subirDocumentoHecho = (file: File, data: SubirDocumentoInput): Promise<SalesContract> => {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('salesClientId', String(data.salesClientId));
  if (data.agreementId) formData.append('agreementId', String(data.agreementId));
  if (data.titulo?.trim()) formData.append('titulo', data.titulo.trim());
  formData.append('firmado', String(data.firmado));
  formData.append('tipo', data.tipo);
  if (data.tipo === 'OTRO' && data.tipoOtro?.trim()) formData.append('tipoOtro', data.tipoOtro.trim());
  return api.post('/ventas/contratos/subir', formData, { headers: { 'Content-Type': 'multipart/form-data' } }).then(r => r.data);
};

// Cambia el tipo de un documento ya guardado (p. ej. uno subido antes de que existieran los tipos).
export const cambiarTipoDocumento = (id: number, tipo: string, tipoOtro?: string): Promise<SalesContract> =>
  api.patch(`/ventas/contratos/${id}/tipo`, { tipo, tipoOtro }).then(r => r.data);

// ¿Está conectada la firma electrónica (SignWell)? Mientras no lo esté, enviar a firma no funciona.
// `modoPrueba`: lo que se envíe no tiene validez legal. `permitidosEnPruebas`: únicos correos a los que se puede enviar fuera de producción.
export interface EstadoFirmaElectronica { signwellConfigurado: boolean; modoPrueba: boolean; permitidosEnPruebas: string[] }
export const getEstadoFirmaElectronica = (): Promise<EstadoFirmaElectronica> =>
  api.get('/ventas/contratos/estado-firma').then(r => r.data);

// Carpeta raíz de Drive para los documentos de Contratos: ID fijo en
// backend `HARDCODED_DRIVE_FOLDERS.VENTAS_CONTRATOS` (no se configura en la UI).
export const getVentasDriveConfig = () =>
  api.get('/personal/drive/config', { params: { type: 'VENTAS_CONTRATOS' } }).then(r => r.data);

// Los PDFs de contratos requieren sesión iniciada; se descargan con la
// instancia de axios autenticada (no un <iframe>/<a> directo) y se muestran
// como blob. `apiPath` viene de la BD con el prefijo "/api/..." incluido,
// que ya forma parte del baseURL de `api`, por eso se recorta aquí.
export const fetchProtectedFile = (apiPath: string): Promise<Blob> =>
  api.get(apiPath.replace(/^\/api/, ''), { responseType: 'blob' }).then(r => r.data);

// ==================== LEGACY: VISITS ====================
export interface ClientVisit {
  id: number; clientName: string; clientEmail?: string; clientPhone?: string;
  clientAddress?: string; location?: string; notes?: string; status: string;
  // Por qué no se cumplió (visitas canceladas desde 2026-11-17).
  cancelMotivo?: string | null;
  scheduledDate?: string; checkInTime?: string; checkOutTime?: string;
  checkInLat?: number; checkInLng?: number;
  visitDate?: string; isVerified?: boolean;
  // Check-in comparado con el lugar de la visita (2026-10-20). Nulo en los check-in de antes, que no se comprobaban.
  checkInResult?: ResultadoCheckIn | null; checkInDistanceM?: number | null;
  commercialOffer?: string; quotedAmount?: number; outcome?: string;
  user?: any; companyId: number; createdBy: number; createdAt: string;
  // Conexión con el CRM (2026-10-19): vacíos en las visitas de antes.
  salesClientId?: number | null; opportunityId?: number | null;
  cliente?: { id: number; name: string } | null;
  oportunidad?: { id: number; title: string | null } | null;
  ubicacion?: UbicacionOportunidad | null;
}
export interface VisitaInput {
  salesClientId?: number | null;
  opportunityId?: number | null;
  visitDate?: string;
  notes?: string | null;
  // Sin enviar no se toca; null la quita.
  ubicacion?: UbicacionOportunidad | null;
}
// El servidor decide el alcance: un vendedor recibe solo sus visitas; ADMIN/MANAGER las de todo su equipo
// (y pueden acotar a uno con `userId`).
export const getVisits = (params?: any) => api.get('/ventas/visits', { params }).then(r => r.data);
/** Opciones del filtro «Vendedor» de Planificación y Campo (gerencia: el equipo; un vendedor: solo él). */
export const getVendedoresVisitas = (): Promise<{ id: number; nombre: string }[]> =>
  api.get('/ventas/visits/vendedores').then(r => r.data);
export const createVisit = (data: VisitaInput): Promise<ClientVisit> => api.post('/ventas/visits', data).then(r => r.data);
export const updateVisit = (id: number, data: VisitaInput): Promise<ClientVisit> => api.patch(`/ventas/visits/${id}`, data).then(r => r.data);
// EN_SITIO = a menos de 500 m del lugar (única que cuenta como verificada); FUERA_DEL_SITIO = más lejos;
// SIN_GPS = el navegador no dio la ubicación; SIN_UBICACION = la visita no tiene lugar para comparar.
export type ResultadoCheckIn = 'EN_SITIO' | 'FUERA_DEL_SITIO' | 'SIN_GPS' | 'SIN_UBICACION';
// Respuesta cuando no se puede comprobar el lugar: no se guardó nada; hay que preguntar y reenviar con `confirmado`.
export interface CheckInPorConfirmar {
  requiereConfirmacion: true;
  resultado: 'FUERA_DEL_SITIO' | 'SIN_GPS';
  distanciaM: number | null;
  maximoM: number;
  lugar: string | null;
}
export const checkInVisit = (
  id: number,
  data?: { lat?: number; lng?: number; confirmado?: boolean },
): Promise<ClientVisit | CheckInPorConfirmar> => api.post(`/ventas/visits/${id}/checkin`, data).then(r => r.data);
// Cierra la visita con su oferta (productos y servicios del catálogo, monto y resultado). Si la visita tiene una
// oportunidad abierta, el servidor le suma los servicios y el monto (`oportunidadActualizada`); la etapa no.
export interface CierreVisitaInput {
  serviceIds?: number[]; quotedAmount?: number; outcome?: string; notes?: string; commercialOffer?: string;
}
export const completeVisit = (id: number, data?: CierreVisitaInput): Promise<ClientVisit & { oportunidadActualizada: boolean }> =>
  api.post(`/ventas/visits/${id}/complete`, data).then(r => r.data);
// `motivo`: por qué no se cumplió (obligatorio, 2026-11-17); `detalle`: nota opcional.
export const cancelVisit = (id: number, motivo: string, detalle?: string) =>
  api.post(`/ventas/visits/${id}/cancel`, { motivo, notes: detalle }).then(r => r.data);
export const deleteVisit = (id: number) => api.delete(`/ventas/visits/${id}`).then(r => r.data);

// ── Agente Planificador de Visitas (semana propuesta) ──
export interface PropuestaVisita {
  id: number;
  userId: number;
  /** De quién es la idea (la pantalla de gerencia la muestra en cada tarjeta). */
  vendedorNombre?: string | null;
  semanaInicio: string;
  visitaDia: string;
  salesClientId: number | null;
  opportunityId: number | null;
  clienteNombre: string;
  /** NUEVO = negocio verificado en el mapa, aún sin ficha en el Directorio de Clientes. */
  tipo?: 'CLIENTE' | 'NUEVO';
  perfil?: string | null;
  /** Lo que la IA encontró en internet de un negocio nuevo (información generada: hay que verificarla). */
  datosWeb?: { direccion: string | null; telefono: string | null; sitioWeb: string | null; detalle: string | null; fuente: string | null; confirmado: boolean } | null;
  motivo: string;
  ofrecer: string | null;
  preguntar: string | null;
  ubicacion: { name: string | null; address: string | null; lat: number; lng: number; city: string | null; province: string | null } | null;
  direccion: string | null;
  ciudad: string | null;
  origen: 'IA' | 'REGLAS' | 'MANUAL';
  estado: 'PENDIENTE' | 'ACEPTADA' | 'RECHAZADA' | 'VENCIDA';
  motivoRechazo: string | null;
  visitId: number | null;
}
export interface SemanaPropuesta {
  semanaInicio: string;
  semanaFin: string;
  propuestas: PropuestaVisita[];
  creadas?: number;
  yaExistia?: boolean;
  sinCandidatos?: boolean;
  /** Había clientes asignados pero todos quedaron lejos de la ubicación de la persona. */
  todosLejos?: boolean;
  /** Quién armó la semana en esta corrida: la IA o las reglas fijas (la lista puede traer ideas viejas de otro origen). */
  origenGeneracion?: 'IA' | 'REGLAS' | null;
  /** Por qué faltan ideas: el agente no respondió, o sus negocios nuevos no se encontraron en el mapa. */
  planB?: 'SIN_RESPUESTA' | 'NUEVOS_NO_CONFIRMADOS' | null;
  /** Negocios nuevos que propuso el agente y no se encontraron en el mapa. */
  nuevosDescartados?: string[];
  /** Cuántos clientes se dejaron fuera por estar lejos de la ubicación de la persona. */
  fuera?: number;
  /** Cuántos clientes no se incluyeron porque no tienen dirección ni punto en el mapa que permita ubicarlos. */
  sinUbicacion?: number;
  /** Desde dónde se planificó (null = no se pudo ubicar a la persona). */
  base?: { ciudad: string | null; provincia: string | null; fuente: 'PERFIL' | 'ULTIMA_VISITA' } | null;
}
/** `userId`: solo lo respeta el servidor para ADMIN/MANAGER ('todos' = todo el equipo; un número = esa persona). */
export const getSemanaPropuesta = (semana?: string, userId?: number | 'todos'): Promise<SemanaPropuesta> =>
  api.get('/ventas/planificador', { params: { semana, userId } }).then(r => r.data);
/** Lo que quedó fuera de la semana por la zona de la persona (lejos de su Ubicación o sin forma de ubicarlo). */
export interface FueraDeZonaItem {
  salesClientId: number;
  opportunityId: number | null;
  tipoOrigen: 'OPORTUNIDAD' | 'CLIENTE';
  clienteNombre: string;
  titulo: string | null;
  etapa: string | null;
  montoCotizado: number | null;
  ciudad: string | null;
  provincia: string | null;
  direccion: string | null;
  distanciaKm: number | null;
}
export interface FueraDeZona {
  base: { ciudad: string | null; provincia: string | null } | null;
  lejos: FueraDeZonaItem[];
  sinUbicacion: FueraDeZonaItem[];
}
export const getFueraDeZona = (): Promise<FueraDeZona> => api.get('/ventas/planificador/fuera').then(r => r.data);
export const incluirEnSemana = (salesClientId: number): Promise<SemanaPropuesta> =>
  api.post('/ventas/planificador/incluir', { salesClientId }).then(r => r.data);
export const generarSemanaPropuesta = (
  data: { regenerar?: boolean; ajuste?: string },
): Promise<SemanaPropuesta> =>
  api.post('/ventas/planificador/generar', data).then(r => r.data);
export const aceptarPropuestaVisita = (id: number, dia?: string) =>
  api.post(`/ventas/planificador/${id}/aceptar`, { dia }).then(r => r.data);
export const rechazarPropuestaVisita = (id: number, motivo: string) =>
  api.post(`/ventas/planificador/${id}/rechazar`, { motivo }).then(r => r.data);

// ==================== LEGACY: LEADS ====================
export interface Lead {
  id: number; name: string; fullName?: string; email?: string; phone?: string;
  company?: string; companyName?: string; campaignName?: string;
  source?: string; status: string; notes?: string;
  estimatedValue?: number; closedValue?: number;
  assignedTo?: number; assignedUserId?: number;
  companyId: number; createdBy: number; createdAt: string;
}
export const getLeads = (params?: any) => api.get('/ventas/leads', { params }).then(r => r.data);
export const createLead = (data: any) => api.post('/ventas/leads', data).then(r => r.data);
export const assignLead = (id: number, userId: number) => api.post(`/ventas/leads/${id}/assign`, { userId }).then(r => r.data);
export const updateLeadStatus = (id: number, status: string, closedValue?: number) => api.patch(`/ventas/leads/${id}`, { status, closedValue }).then(r => r.data);
export const deleteLead = (id: number) => api.delete(`/ventas/leads/${id}`).then(r => r.data);

// ==================== LEGACY: DASHBOARD ====================
export interface SalesGoalSeller {
  id: number; sellerId: number; sellerName: string; fullName?: string;
  month: string; goal: number; achieved: number;
  completedVisits?: number; plannedVisits?: number;
  progressPct?: number; statusColor?: string;
}
export const getVentasDashboard = () => api.get('/ventas/dashboard').then(r => r.data);
export const setGoal = (data: any) => api.post('/ventas/goals', data).then(r => r.data);

// ==================== LEGACY: WEBHOOK ====================
export interface SalesApiKey {
  id: number; name: string; key: string; apiKey?: string; isActive: boolean; createdAt: string;
}
export const getSalesApiKeys = () => api.get('/ventas/api-keys').then(r => r.data);
export const createSalesApiKey = (data: any) => api.post('/ventas/api-keys', data).then(r => r.data);
export const deleteSalesApiKey = (id: number) => api.delete(`/ventas/api-keys/${id}`).then(r => r.data);

export interface SalesClientFieldOption {
  key: string;
  label: string;
  // Hijos de la opción: sub-servicios de `servicio_requerido`, o casillas de
  // un campo LISTA_SUBOPCIONES.
  children?: { key: string; label: string }[];
}

// Keys de los campos núcleo "Servicio requerido" y "Sub-servicios" (este
// último guarda en extra las keys marcadas, separadas por coma).
export const SERVICIO_KEY = 'servicio_requerido';
export const SUBSERVICIOS_KEY = 'subservicios_requeridos';
export const FUENTE_KEY = 'fuente';
// Lista con casillas por opción. La opción va en extra[key]; las casillas, en extra[key__sub].
export const LISTA_SUBOPCIONES = 'LISTA_SUBOPCIONES';

export function subopcionesKey(fieldKey: string): string {
  return `${fieldKey}__sub`;
}

export interface SalesClientField {
  id: number;
  companyId: number;
  key: string;
  label: string;
  fieldType: string;
  // Relevante si fieldType === 'SELECT' o 'LISTA_SUBOPCIONES'.
  options: SalesClientFieldOption[];
  // Relevante si fieldType === 'SELECT' o 'LISTA_SUBOPCIONES': agrega una
  // opción "Otro" con texto libre (mismo patrón que SalesTemplateField.allowOther).
  allowOther: boolean;
  isCore: boolean;
  order: number;
}

export interface SalesClientStage {
  id: number;
  key: string;
  label: string;
  color: string;
  order: number;
  isInitial: boolean;
  isFinal: boolean;
}

export interface MiReferidoCliente {
  id: number;
  name: string;
  status: string | null;
  createdAt: string;
  updatedAt: string;
  stage: SalesClientStage | null;
}

export interface SalesClient {
  /** Solo en la lista del Directorio: suma de sus oportunidades ganadas. */
  totalVendido?: number;
  id: number;
  companyId: number;
  name: string;
  email?: string | null;
  phone?: string | null;
  ruc?: string | null;
  address?: string | null;
  // Datos fiscales para facturar (2026-11-27).
  tipoIdentificacion?: string | null;
  razonSocial?: string | null;
  emailFacturacion?: string | null;
  observaciones?: string | null;
  extra?: Record<string, string>;
  // A quién se le da crédito/se notifica si vino de un referido — nunca
  // editable desde el formulario normal, solo lo fija el servidor al crear
  // el registro vía /referir.
  referredByUserId?: number | null;
  referredBy?: { id: number; fullName: string } | null;
  // Quién de Ventas atiende la venta — distinto de `creator` (quién creó el
  // registro) y de `referredBy` (quién lo refirió). Se asigna/desasigna con
  // asignarSalesClienteAMi/quitarSalesClienteAMi, nunca por PATCH normal.
  assignedUserId?: number | null;
  assignedUser?: { id: number; fullName: string } | null;
  status?: string | null;
  stage?: SalesClientStage | null;
  // Ciclo de vida CALCULADO (nunca se teclea): lo da el listado de clientes.
  ciclo?: CicloVida | null;
  cicloRazones?: string[];
  // Aceptó (oportunidad ganada) pero todavía no tiene contrato: «Por contratar».
  contratoPendiente?: boolean;
  // Negociaciones abiertas (un cliente con una abierta sigue siendo un
  // prospecto en el sentido de que su seguimiento se hace en Oportunidades).
  oportunidadesAbiertas?: number;
  // Siguiente paso con este cliente (vista "Hoy"). La fecha llega como ISO a
  // medianoche UTC: para compararla con "hoy" usar solo los primeros 10
  // caracteres ('YYYY-MM-DD'), nunca new Date(), que la correría de día.
  nextActionText?: string | null;
  nextActionDate?: string | null;
  createdAt: string;
  creator?: { id: number; fullName: string } | null;
  // Solo en la respuesta de crear: otros clientes con un nombre parecido
  // (aviso blando, no bloquea — Fase 2 del CRM).
  posiblesDuplicados?: { id: number; name: string }[];
}

// Fase 2 del CRM (2026-10-18): personas de contacto de un cliente, cada una
// con varios teléfonos/correos etiquetados.
export interface SalesContactValue {
  label: string;
  value: string;
}
export interface SalesContact {
  id: number;
  salesClientId: number;
  name: string;
  role?: string | null;
  phones: SalesContactValue[];
  emails: SalesContactValue[];
  notes?: string | null;
  createdAt: string;
}
export const getSalesContacts = (clientId: number): Promise<SalesContact[]> =>
  api.get(`/ventas/clientes/${clientId}/contactos`).then(r => r.data);
export const createSalesContact = (
  clientId: number,
  data: { name: string; role?: string; phones?: SalesContactValue[]; emails?: SalesContactValue[]; notes?: string },
): Promise<SalesContact> =>
  api.post(`/ventas/clientes/${clientId}/contactos`, data).then(r => r.data);
export const updateSalesContact = (
  contactId: number,
  data: Partial<{ name: string; role: string; phones: SalesContactValue[]; emails: SalesContactValue[]; notes: string }>,
): Promise<SalesContact> =>
  api.patch(`/ventas/clientes/contactos/${contactId}`, data).then(r => r.data);
export const deleteSalesContact = (contactId: number) =>
  api.delete(`/ventas/clientes/contactos/${contactId}`).then(r => r.data);

export const getSalesClientFields = () =>
  api.get('/ventas/clientes/fields').then(r => r.data as SalesClientField[]);
export const addSalesClientField = (data: { label: string; key?: string; fieldType?: string; options?: SalesClientFieldOption[]; allowOther?: boolean }) =>
  api.post('/ventas/clientes/fields', data).then(r => r.data as SalesClientField);
export const updateSalesClientField = (id: number, data: Partial<{ label: string; options: SalesClientFieldOption[]; allowOther: boolean; order: number }>) =>
  api.patch(`/ventas/clientes/fields/${id}`, data).then(r => r.data as SalesClientField);
export const deleteSalesClientField = (id: number) =>
  api.delete(`/ventas/clientes/fields/${id}`).then(r => r.data);

export const getSalesClientStages = () =>
  api.get('/ventas/clientes/stages').then(r => r.data as SalesClientStage[]);
export const createSalesClientStage = (data: { key: string; label: string; color?: string; order?: number; isInitial?: boolean; isFinal?: boolean }) =>
  api.post('/ventas/clientes/stages', data).then(r => r.data as SalesClientStage);
export const updateSalesClientStage = (id: number, data: Partial<{ label: string; color: string; order: number; isInitial: boolean; isFinal: boolean }>) =>
  api.patch(`/ventas/clientes/stages/${id}`, data).then(r => r.data as SalesClientStage);
export const deleteSalesClientStage = (id: number) =>
  api.delete(`/ventas/clientes/stages/${id}`);
// Cambia la etapa de la oportunidad PRINCIPAL del cliente. Pasar a una etapa de
// pérdida exige `extra.motivo`; al cotizar se puede mandar `extra.quotedAmount`.
export const changeSalesClientStage = (
  id: number,
  toStatus: string,
  notes?: string,
  siguientePaso?: { text: string; date: string },
  extra?: { motivo?: MotivoInput; quotedAmount?: number | null },
) =>
  api.patch(`/ventas/clientes/${id}/stage`, {
    toStatus,
    notes,
    ...(siguientePaso ? { nextActionText: siguientePaso.text, nextActionDate: siguientePaso.date } : {}),
    ...(extra?.motivo ? { motivo: extra.motivo } : {}),
    ...(extra?.quotedAmount !== undefined ? { quotedAmount: extra.quotedAmount } : {}),
  }).then(r => r.data as SalesClient);
// ---------- Dashboard de Ventas (a partir de Clientes) ----------

export interface DashboardClientes {
  alcance: { responsable: string; desde: string; hasta: string; hoy: string; esManager: boolean };
  responsables: { id: number; nombre: string }[];
  seguimientos: { vencidos: number; hoy: number; sinFecha: number; activos: number };
  embudo: { key: string | null; label: string; color: string; isFinal: boolean; count: number }[];
  porResponsable: { userId: number | null; nombre: string; activos: number; vencidos: number; aceptados: number; vendido: number }[];
  nuevos: { total: number; referidos: number; porSemana: { inicio: string; total: number }[] };
  referidos: {
    recibidos: number; enCurso: number; aceptados: number; rechazados: number;
    top: { userId: number; nombre: string; total: number }[];
  };
  estancados: {
    dias: number; total: number;
    lista: { id: number; salesClientId: number; name: string; etapa: string; color: string; dias: number; responsable: string | null }[];
  };
  aceptacion: { aceptados: number; rechazados: number; tasa: number | null };
  contratos: { borrador: number; enFirma: number; firmados: number; aceptadosSinContrato: number; sinClienteVinculado: number };
}

// `hoy` es el día local de quien mira (nextActionDate es solo-día).
export const getDashboardClientes = (params: { desde?: string; hasta?: string; responsable?: string; hoy: string }) =>
  api.get('/ventas/clientes/dashboard', { params: { ...params, ...filtrosDashboardActuales() } }).then(r => r.data as DashboardClientes);

// ---------- Ficha del cliente: línea de tiempo y actividades ----------

export type SalesActivityType =
  | 'NOTA' | 'LLAMADA' | 'REUNION' | 'CORREO'
  | 'COTIZACION_ENVIADA' | 'QUEJA' | 'INCIDENTE_SERVICIO' | 'CONVERSACION_SALIDA'
  | 'OTRO';

// Lo que se puede anotar hoy en el Historial. «Incidente del servicio» y «Conversación de salida»
// se movieron al contrato (2026-10-18; ver IncidentesContrato): ya no se ofrecen aquí, pero los
// registros viejos se siguen mostrando con su nombre (SALES_ACTIVITY_TYPES_TODOS).
export const SALES_ACTIVITY_TYPES: { value: SalesActivityType; label: string }[] = [
  { value: 'NOTA', label: 'Nota' },
  { value: 'LLAMADA', label: 'Llamada' },
  { value: 'REUNION', label: 'Reunión' },
  { value: 'CORREO', label: 'Correo' },
  { value: 'COTIZACION_ENVIADA', label: 'Cotización enviada' },
  { value: 'QUEJA', label: 'Queja' },
  { value: 'OTRO', label: 'Otro' },
];

export const SALES_ACTIVITY_TYPES_TODOS: { value: SalesActivityType; label: string }[] = [
  ...SALES_ACTIVITY_TYPES,
  { value: 'INCIDENTE_SERVICIO', label: 'Incidente del servicio' },
  { value: 'CONVERSACION_SALIDA', label: 'Conversación de salida' },
];

export interface TimelineStageInfo { label: string; color: string }

export type TimelineEvent =
  | {
      kind: 'creado'; id: string; at: string; authorName: string | null; referredByName: string | null;
      // Servicio por el que llegó (lo elegido en la ficha/formulario o los de su primera oportunidad) y la fuente.
      servicios?: string[]; fuente?: string | null;
    }
  | {
      kind: 'etapa'; id: string; at: string; authorName: string | null; from: TimelineStageInfo | null; to: TimelineStageInfo | null; notes: string | null;
      // Solo en el cambio a «Perdida», si se registró el motivo.
      motivo?: MotivoDePerdida | null;
      // De qué negociación es el cambio (no viene en los registros viejos del cliente).
      opportunityId?: number; opportunityName?: string;
    }
  | {
      kind: 'cotizacion'; id: string; at: string; authorName: string | null; quoteId: number; quoteNumber: string;
      total: number; status: string; step: 'creada' | 'enviada'; opportunityName: string; puedeAbrir: boolean;
    }
  | {
      kind: 'oportunidad'; id: string; at: string; authorName: string | null; opportunityId: number; nombre: string;
      servicios: string[]; originType: string; source: string | null;
    }
  | {
      kind: 'acuerdo'; id: string; at: string; agreementId: number; title: string | null; producto?: boolean; servicios: string[];
      step: 'creado' | 'renovado' | 'cancelado'; authorName?: string | null; startDate?: string; endDate?: string | null;
    }
  | {
      kind: 'actividad'; id: string; activityId: number; at: string; authorId: number | null; authorName: string | null;
      type: SalesActivityType; otherLabel: string | null; text: string; edited: boolean;
    }
  | {
      kind: 'contrato'; id: string; at: string; contractId: number; contractNumber: string | null;
      templateName: string | null; step: 'creado' | 'enviado' | 'firmado'; authorName?: string | null;
    };

export const getSalesClientTimeline = (id: number) =>
  api.get(`/ventas/clientes/${id}/timeline`).then(r => r.data as TimelineEvent[]);
export const addSalesClientActivity = (id: number, data: { type: SalesActivityType; otherLabel?: string; text: string }) =>
  api.post(`/ventas/clientes/${id}/activities`, data).then(r => r.data);
export const updateSalesClientActivity = (activityId: number, data: Partial<{ type: SalesActivityType; otherLabel: string; text: string }>) =>
  api.patch(`/ventas/clientes/activities/${activityId}`, data).then(r => r.data);
export const deleteSalesClientActivity = (activityId: number) =>
  api.delete(`/ventas/clientes/activities/${activityId}`).then(r => r.data);
// "Hecho" de la vista Hoy: lo que se hizo (opcional) + el nuevo siguiente paso.
export const markSalesClientDone = (
  id: number,
  data: { text?: string; type?: SalesActivityType; otherLabel?: string; nextActionText: string; nextActionDate: string },
) => api.post(`/ventas/clientes/${id}/hecho`, data).then(r => r.data as SalesClient);

// Texto y fecha vacíos ('') quitan el siguiente paso.
export const setSalesClientNextAction = (id: number, text: string, date: string) =>
  api.patch(`/ventas/clientes/${id}`, { nextActionText: text, nextActionDate: date }).then(r => r.data as SalesClient);

// Formulario abierto "Referir un cliente" — cualquier autenticado.
// `serviceIds` = servicios del catálogo de Configuración → Servicios (solo activos; los valida el servidor).
export const referirCliente = (data: { nombre: string; celular?: string; correo?: string; serviceIds?: number[]; nota?: string }) =>
  api.post('/ventas/clientes/referir', data).then(r => r.data as SalesClient);
// Servicios activos del catálogo para el formulario «Referir un cliente» (no pide acceso a Ventas).
export const getServiciosParaReferir = (): Promise<SalesServicio[]> =>
  api.get('/ventas/clientes/servicios-referir').then(r => r.data);
export const misReferidosClientes = () =>
  api.get('/ventas/clientes/mis-referidos').then(r => r.data as MiReferidoCliente[]);

export const getSalesClients = () =>
  api.get('/ventas/clientes').then(r => r.data as SalesClient[]);
export const getSalesClient = (id: number) =>
  api.get(`/ventas/clientes/${id}`).then(r => r.data as SalesClient);
// `fechaIngreso` ('YYYY-MM-DD') es la fecha de creación editable: permite
// registrar prospectos de meses anteriores. No puede ser futura.
// `yaEsCliente`: ya venía contratando antes de usar el sistema (queda como Cliente, «Por contratar»).
export const createSalesClient = (data: Partial<SalesClient> & { name: string; fechaIngreso?: string; yaEsCliente?: boolean; soloDatos?: boolean }) =>
  api.post('/ventas/clientes', data).then(r => r.data as SalesClient);
export const updateSalesClient = (id: number, data: Partial<SalesClient> & { fechaIngreso?: string }) =>
  api.patch(`/ventas/clientes/${id}`, data).then(r => r.data as SalesClient);
export const deleteSalesClient = (id: number) =>
  api.delete(`/ventas/clientes/${id}`).then(r => r.data);

// "Responsable" — autoasignación simple, nadie asigna el cliente de otra
// persona (ver VentasClientesService.asignarme/quitarme).
export const asignarmeSalesClient = (id: number) =>
  api.post(`/ventas/clientes/${id}/asignarme`).then(r => r.data as SalesClient);
export const quitarmeSalesClient = (id: number) =>
  api.delete(`/ventas/clientes/${id}/asignarme`).then(r => r.data as SalesClient);

export function salesClientValue(client: SalesClient | null | undefined, key: string): string {
  if (!client || !key) return '';
  if (key === 'name') return client.name || '';
  if (key === 'email') return client.email || '';
  if (key === 'phone') return client.phone || '';
  if (key === 'ruc') return client.ruc || '';
  if (key === 'address') return client.address || '';
  if (key === 'observaciones') return client.observaciones || '';
  return client.extra?.[key] != null ? String(client.extra[key]) : '';
}

// Igual que salesClientValue, pero para un campo SELECT: traduce el `key`
// guardado en extra al `label` actual de esa opción (que se puede renombrar
// sin romper el dato guardado).
export function salesClientSelectLabel(client: SalesClient | null | undefined, field: SalesClientField): string {
  const raw = salesClientValue(client, field.key);
  if (!raw) return '';
  const option = field.options?.find((o) => o.key === raw);
  return option?.label || raw;
}

// Sub-servicios disponibles para un servicio ya elegido (vacío si es "Otro",
// no está en la lista o esa opción no tiene sub-servicios).
export function subserviciosDe(servicioOptions: SalesClientFieldOption[] | undefined, servicio: string) {
  return servicioOptions?.find((o) => o.key === servicio)?.children || [];
}

// Keys guardadas ('A,B') -> lista. Tolera vacío.
export const parseSubservicios = (raw: string | undefined | null): string[] =>
  (raw || '').split(',').map((k) => k.trim()).filter(Boolean);

// "Campaña · Facebook, Instagram", o solo el nombre de la opción si no hay casillas.
// Servicio requerido antes guardaba las casillas en extra.subservicios_requeridos.
export function salesClientListaSubopcionesLabel(client: SalesClient | null | undefined, field: SalesClientField): string {
  const parent = salesClientSelectLabel(client, field);
  if (!parent) return '';
  const guardadas = salesClientValue(client, subopcionesKey(field.key));
  const keys = parseSubservicios(
    guardadas || (field.key === SERVICIO_KEY ? salesClientValue(client, SUBSERVICIOS_KEY) : ''),
  );
  if (keys.length === 0) return parent;
  const disponibles = subserviciosDe(field.options, salesClientValue(client, field.key));
  const hijos = keys.map((k) => disponibles.find((c) => c.key === k)?.label || k).join(', ');
  return hijos ? `${parent} · ${hijos}` : parent;
}


// ==================== CONTRATOS COMERCIALES Y SERVICIOS ====================
// "Contrato" en la pantalla de Ventas = el acuerdo comercial de un cliente
// (servicios, vigencia, renovaciones). El documento que se genera y firma es
// `SalesContract` (pantalla "Documentación"). En la API los contratos
// comerciales viven bajo /ventas/acuerdos para no chocar con /ventas/contratos.
export type EstadoContrato =
  | 'POR_INICIAR'
  | 'VIGENTE'
  | 'POR_VENCER'
  | 'VENCIDO'
  | 'RENOVADO'
  | 'CANCELADO'
  | 'POR_ENTREGAR'
  | 'ENTREGADO';

// SERVICIO = recurrente (vigencia, renovación, valor mensual). PRODUCTO = venta
// única (sin fin ni renovación; Por entregar → Entregado, garantía opcional).
export type TipoContrato = 'SERVICIO' | 'PRODUCTO';
export type EstadoGarantia = 'VIGENTE' | 'POR_VENCER' | 'VENCIDA';

export interface SalesServicio {
  id: number;
  name: string;
  description?: string | null;
  // Pilar (2026-11-13): GEMESEG, MEGAMONT, ADASMEG; '' o null = sin pilar.
  pilar?: string | null;
  isActive: boolean;
  order: number;
  contratos?: number;
}

export interface ContratoComercialRef {
  id: number;
  title?: string | null;
  startDate: string;
  endDate?: string | null;
}

export interface ContratoComercialDocumento {
  contractId: number;
  agreementId: number;
  createdAt: string;
  contract: {
    id: number;
    contractNumber?: string | null;
    status: string;
    createdAt: string;
    signedAt?: string | null;
    documentType?: string | null;
    documentTypeOther?: string | null;
    fieldValues?: Record<string, any> | null;
    template?: { name: string } | null;
  };
}

export type TipoIncidenteContrato = 'INCIDENTE_SERVICIO' | 'CONVERSACION_SALIDA';

export interface IncidenteContrato {
  id: number;
  agreementId: number;
  type: TipoIncidenteContrato;
  occurredAt: string;
  text: string;
  createdBy: number;
  createdByName?: string | null;
  createdAt: string;
}

export interface ContratoComercial {
  id: number;
  salesClientId: number;
  salesClient: { id: number; name: string };
  title?: string | null;
  startDate: string;
  endDate?: string | null;
  status: 'ACTIVO' | 'RENOVADO' | 'CANCELADO' | 'POR_ENTREGAR' | 'ENTREGADO';
  estado: EstadoContrato;
  kind: TipoContrato;
  // Solo producto: valor total, fecha de entrega y garantía (opcional).
  totalValue?: number | null;
  deliveredAt?: string | null;
  warrantyUntil?: string | null;
  garantia?: EstadoGarantia | null;
  notes?: string | null;
  renewedFromId?: number | null;
  // Valor mensual (null = no registrado) y días de gracia tras el vencimiento.
  monthlyValue?: number | null;
  graceDays: number;
  cancelledAt?: string | null;
  opportunityId?: number | null;
  // Motivo del último cierre registrado (cancelación o vencido sin renovar).
  motivoCierre?: string | null;
  services: { id: number; name: string }[];
  documentos: number;
  createdAt: string;
  // Solo en el detalle:
  motivos?: MotivoRegistrado[];
  incidentes?: IncidenteContrato[];
  // Fase 4: la oportunidad que gestiona la renovación de este contrato, si existe.
  renovacionOportunidad?: { id: number; status?: string | null; outcome?: 'GANADA' | 'PERDIDA' | null; closedAt?: string | null } | null;
  renewedFrom?: ContratoComercialRef | null;
  renewals?: ContratoComercialRef[];
  documents?: ContratoComercialDocumento[];
}

export interface ContratoComercialInput {
  salesClientId?: number;
  title?: string;
  startDate?: string;
  endDate?: string;
  serviceIds?: number[];
  notes?: string;
  kind?: TipoContrato;
  totalValue?: number | null;
  warrantyUntil?: string;
  deliveredAt?: string;
  // Servicio: solo ACTIVO (reactivar). Producto: POR_ENTREGAR o ENTREGADO.
  // Cancelar tiene su propia llamada, con motivo.
  status?: 'ACTIVO' | 'POR_ENTREGAR' | 'ENTREGADO';
  monthlyValue?: number | null;
  graceDays?: number;
  opportunityId?: number;
  // Obligatorio si el contrato baja servicios o valor frente al anterior.
  motivo?: MotivoInput;
}

export const getServicios = (incluirInactivos = false): Promise<SalesServicio[]> =>
  api.get('/ventas/servicios', { params: incluirInactivos ? { incluirInactivos: true } : undefined }).then(r => r.data);

export const createServicio = (data: { name: string; description?: string; pilar?: string }): Promise<SalesServicio> =>
  api.post('/ventas/servicios', data).then(r => r.data);

export const updateServicio = (id: number, data: { name?: string; description?: string; pilar?: string; isActive?: boolean }): Promise<SalesServicio> =>
  api.patch(`/ventas/servicios/${id}`, data).then(r => r.data);

export const deleteServicio = (id: number) =>
  api.delete(`/ventas/servicios/${id}`).then(r => r.data);

export const getContratosComerciales = (params?: { clienteId?: number; estado?: string; servicioId?: number; q?: string; tipo?: TipoContrato }): Promise<ContratoComercial[]> =>
  api.get('/ventas/acuerdos', { params }).then(r => r.data);

export const getContratoComercial = (id: number): Promise<ContratoComercial> =>
  api.get(`/ventas/acuerdos/${id}`).then(r => r.data);

export const createContratoComercial = (data: ContratoComercialInput): Promise<ContratoComercial> =>
  api.post('/ventas/acuerdos', data).then(r => r.data);

export const updateContratoComercial = (id: number, data: ContratoComercialInput): Promise<ContratoComercial> =>
  api.patch(`/ventas/acuerdos/${id}`, data).then(r => r.data);

export const deleteContratoComercial = (id: number) =>
  api.delete(`/ventas/acuerdos/${id}`).then(r => r.data);

export const renovarContratoComercial = (id: number, data: ContratoComercialInput): Promise<ContratoComercial> =>
  api.post(`/ventas/acuerdos/${id}/renovar`, data).then(r => r.data);

export const vincularDocumentoAContrato = (id: number, contractId: number): Promise<ContratoComercial> =>
  api.post(`/ventas/acuerdos/${id}/documentos`, { contractId }).then(r => r.data);

export const desvincularDocumentoDeContrato = (id: number, contractId: number): Promise<ContratoComercial> =>
  api.delete(`/ventas/acuerdos/${id}/documentos/${contractId}`).then(r => r.data);

export const vincularDocumentosSinCliente = (): Promise<{ revisados: number; vinculados: number; ambiguos: number; sinCoincidencia: number }> =>
  api.post('/ventas/acuerdos/documentos/vincular-clientes').then(r => r.data);

export const ESTADO_CONTRATO_LABEL: Record<EstadoContrato, string> = {
  POR_INICIAR: 'Por iniciar',
  VIGENTE: 'Vigente',
  POR_VENCER: 'Por vencer',
  VENCIDO: 'Vencido',
  RENOVADO: 'Renovado',
  CANCELADO: 'Cancelado',
  POR_ENTREGAR: 'Por entregar',
  ENTREGADO: 'Entregado',
};

export const ESTADO_CONTRATO_COLOR: Record<EstadoContrato, string> = {
  POR_INICIAR: '#3b82f6',
  VIGENTE: '#059669',
  POR_VENCER: '#d97706',
  VENCIDO: '#dc2626',
  RENOVADO: '#6b7280',
  CANCELADO: '#9ca3af',
  POR_ENTREGAR: '#d97706',
  ENTREGADO: '#059669',
};

export const GARANTIA_LABEL: Record<EstadoGarantia, string> = {
  VIGENTE: 'Garantía vigente',
  POR_VENCER: 'Garantía por vencer',
  VENCIDA: 'Garantía vencida',
};

// ==================== CICLO DE VIDA, MOTIVOS, OPORTUNIDADES, LEADS Y ANALÍTICA ====================
// (2026-10-07) Un LEAD es un contacto entrante sin calificar; solo uno de servicio
// se convierte en cliente + oportunidad. Una OPORTUNIDAD es cada negociación de un
// servicio de un cliente (su embudo, monto cotizado y motivo de pérdida). El
// cliente tiene un ciclo de vida CALCULADO (nunca se teclea) y un cliente nunca
// vuelve a ser lead. En la API los leads viven bajo /ventas/entrantes porque
// /ventas/leads lo usa el módulo viejo de prospectos.

export type CicloVida = 'SOLO_DATOS' | 'PROSPECTO' | 'CLIENTE' | 'EN_RIESGO' | 'EX_CLIENTE' | 'PERDIDO';

export const CICLO_LABEL: Record<CicloVida, string> = {
  SOLO_DATOS: 'Solo datos',
  PROSPECTO: 'Prospecto',
  CLIENTE: 'Cliente',
  EN_RIESGO: 'En riesgo',
  EX_CLIENTE: 'Inactivo',
  PERDIDO: 'Perdido',
};

export const CICLO_COLOR: Record<CicloVida, string> = {
  SOLO_DATOS: '#cbd5e0',
  PROSPECTO: '#718096',
  CLIENTE: '#2f855a',
  EN_RIESGO: '#d97706',
  EX_CLIENTE: '#c53030',
  PERDIDO: '#a0aec0',
};

// ---------- Motivos de cierre ----------
export type MotivoKind =
  | 'LEAD_DESCARTE'
  | 'OPP_PERDIDA'
  | 'CONTRATO_CANCELADO'
  | 'CONTRATO_REDUCCION'
  | 'CONTRATO_NO_RENOVADO';

export const MOTIVO_KIND_LABEL: Record<MotivoKind, string> = {
  LEAD_DESCARTE: 'Posible cliente descartado',
  OPP_PERDIDA: 'Oportunidad perdida',
  CONTRATO_CANCELADO: 'Contrato cancelado',
  CONTRATO_REDUCCION: 'Contrato renovado con menos',
  CONTRATO_NO_RENOVADO: 'Contrato vencido sin renovar',
};

export interface SalesMotivo {
  id: number;
  label: string;
  kinds: MotivoKind[];
  isActive: boolean;
  order: number;
  requiresComment: boolean;
  isNoInfo: boolean;
  isSystem: boolean;
}

// Lo que se manda al cerrar algo: qué motivo, quién lo dijo y un comentario.
export interface MotivoInput {
  reasonId?: number;
  source?: 'CLIENTE' | 'VENDEDOR';
  comment?: string;
}

export interface MotivoRegistrado {
  id: number;
  kind: MotivoKind;
  reasonLabel: string;
  comment?: string | null;
  source?: 'CLIENTE' | 'VENDEDOR' | null;
  detail?: any;
  createdAt: string;
}

export const getMotivos = (kind?: MotivoKind, incluirInactivos = false): Promise<SalesMotivo[]> =>
  api.get('/ventas/motivos', { params: { ...(kind ? { kind } : {}), ...(incluirInactivos ? { incluirInactivos: true } : {}) } }).then(r => r.data);
export const createMotivo = (data: { label: string; kinds: MotivoKind[]; requiresComment?: boolean }): Promise<SalesMotivo> =>
  api.post('/ventas/motivos', data).then(r => r.data);
export const updateMotivo = (id: number, data: Partial<{ label: string; kinds: MotivoKind[]; requiresComment: boolean; isActive: boolean }>): Promise<SalesMotivo> =>
  api.patch(`/ventas/motivos/${id}`, data).then(r => r.data);
export const deleteMotivo = (id: number) =>
  api.delete(`/ventas/motivos/${id}`).then(r => r.data);

// ---------- Oportunidades ----------
// Ubicación OPCIONAL de una oportunidad (el lugar del servicio, elegido en un mapa de OpenStreetMap).
export interface UbicacionOportunidad {
  name: string | null;
  address: string | null;
  lat: number;
  lng: number;
  city: string | null;
  province: string | null;
  osmId: string | null;
}

// Motivo con el que se perdió una oportunidad (lo que se muestra junto a la etapa «Perdida»).
export interface MotivoDePerdida {
  label: string;
  comment: string | null;
  source: 'CLIENTE' | 'VENDEDOR' | null;
}

export interface Oportunidad {
  id: number;
  salesClientId: number;
  salesClient: { id: number; name: string; email?: string | null; phone?: string | null };
  title?: string | null;
  status?: string | null;
  stage?: { key: string; label: string; color: string; isFinal: boolean; order: number } | null;
  outcome?: 'GANADA' | 'PERDIDA' | null;
  abierta: boolean;
  receivedAt: string;
  closedAt?: string | null;
  quotedAt?: string | null;
  quotedAmount?: number | null;
  assignedUserId?: number | null;
  assignedUserName?: string | null;
  // Solo en la lista: días en la etapa actual (null si está cerrada) y datos de la ficha que usan los filtros del Dashboard.
  diasEtapa?: number | null;
  tipoNegocio?: string | null;
  sector?: string | null;
  source?: string | null;
  referredByUserId?: number | null;
  // Solo en la lista y solo con origen «Referido»: nombre de quien refirió (null si no se anotó).
  referidoPor?: string | null;
  leadId?: number | null;
  // Código de seguimiento de WhatsApp (GMS-WA-XXXXXX) con su campaña y landing: viene del posible cliente que la originó
  // y la acompaña hasta que se gana o se pierde. Null si no vino de un clic de WhatsApp.
  whatsapp?: { codigo: string; campana: string | null; landing: string | null; servicio: string | null; fechaClic: string | null } | null;
  originType: string;
  // Fase 4: contrato de servicio que esta oportunidad renueva (originType RENOVACION).
  renewsAgreementId?: number | null;
  // Ubicación opcional (mapa); null si no se puso.
  ubicacion?: UbicacionOportunidad | null;
  // Sin servicios propios: el servicio que la ficha del cliente tiene guardado (o null).
  servicioDeFicha?: string | null;
  // Solo en la lista y solo si está perdida: el motivo registrado (null si no se registró).
  motivoPerdida?: MotivoDePerdida | null;
  // Si alguna vez estuvo cerrada y se reabrió: desde qué etapa, cuándo (la última vez) y cuántas veces. Null si nunca.
  reabierta?: { desde: string; desdeEtiqueta: string; fecha: string; veces: number } | null;
  notes?: string | null;
  services: { id: number; name: string }[];
  // Solo en el detalle:
  stageChanges?: { id: number; fromStatus?: string | null; toStatus: string; notes?: string | null; createdAt: string }[];
  motivos?: MotivoRegistrado[];
}

export interface OportunidadInput {
  salesClientId?: number;
  title?: string;
  serviceIds?: number[];
  quotedAmount?: number | null;
  quotedAt?: string | null;
  notes?: string;
  assignedUserId?: number | null;
  // Día en que llegó la OPORTUNIDAD ('YYYY-MM-DD', día de Ecuador, no futuro). Sin enviar: al crear = ahora; al editar no se toca.
  receivedAt?: string;
  // Sin enviar no se toca; null la quita.
  ubicacion?: UbicacionOportunidad | null;
}

// Fase 3: al ACEPTAR una oportunidad se dice qué pasa con el contrato.
// `agreementId` suma los servicios a ese contrato vigente; sin él se crea uno
// nuevo (`confirmarNuevo` cuando el cliente ya tiene contratos vigentes).
// Fase 4: datos del contrato nuevo al aceptar una renovación (lo que falte sale del anterior).
export interface RenovacionAlAceptarInput {
  title?: string;
  startDate?: string;
  endDate?: string;
  serviceIds?: number[];
  monthlyValue?: number | null;
  graceDays?: number;
  notes?: string;
  motivo?: MotivoInput;
}

export interface AceptarContratoInput {
  tipo: 'SERVICIO' | 'PRODUCTO' | 'RENOVACION';
  agreementId?: number;
  confirmarNuevo?: boolean;
  garantiaMeses?: number;
  renovacion?: RenovacionAlAceptarInput;
}

export interface ContratoResultado {
  accion: 'CREADO' | 'AGREGADO' | 'RENOVADO';
  tipo: 'SERVICIO' | 'PRODUCTO' | 'RENOVACION';
  agreementId: number;
  titulo?: string | null;
  clienteNombre: string;
  servicios: string[];
}

export interface CambioEtapaInput {
  toStatus: string;
  notes?: string;
  motivo?: MotivoInput;
  quotedAmount?: number | null;
  quotedAt?: string | null;
  nextActionText?: string | null;
  nextActionDate?: string | null;
  contrato?: AceptarContratoInput;
}

export const ORIGEN_OPORTUNIDAD_LABEL: Record<string, string> = {
  LEAD: 'Posible cliente',
  MANUAL: 'Ingreso manual',
  REFERIDO: 'Referido',
  MIGRADA: 'Sistema anterior',
  CLIENTE_EXISTENTE: 'Nuevo servicio de un cliente',
  HISTORICO: 'Ya era cliente',
  RENOVACION: 'Renovación',
};

// «Origen» de una oportunidad, en una sola lista (2026-10-22): de dónde vino el contacto
// (la misma lista de Fuentes de Posibles clientes) y, solo cuando no hay contacto que
// atribuir, «Renovación» (la crea el sistema) o «Ya era cliente» (servicio anterior al sistema).
// «Sistema anterior» y lo que no es un canal conocido se muestran como «Ingreso manual».
// `originType` sigue guardado tal cual: las estadísticas lo usan para separar lo histórico.
export const ORIGEN_OPORTUNIDAD_ESPECIALES: { clave: string; etiqueta: string }[] = [
  { clave: 'RENOVACION', etiqueta: 'Renovación' },
  { clave: 'HISTORICO', etiqueta: 'Ya era cliente' },
];

export const origenDeOportunidad = (
  o: { originType: string; source?: string | null },
  canales: { key: string; label: string }[],
): { clave: string; etiqueta: string } => {
  const especial = ORIGEN_OPORTUNIDAD_ESPECIALES.find((e) => e.clave === o.originType);
  if (especial) return especial;
  const canal = o.originType === 'MIGRADA' ? undefined : canales.find((c) => c.key === o.source);
  if (canal) return { clave: canal.key, etiqueta: canal.label };
  const manual = canales.find((c) => c.key === 'MANUAL');
  return { clave: 'MANUAL', etiqueta: manual?.label ?? 'Ingreso manual' };
};

// La «fuente» guardada puede ser la clave de un canal o la del campo «Fuente» del cliente (REFERIDO, CAMPANA, OTRO)
// o de datos anteriores (ORGANICO): nunca se muestra la clave. Un texto escrito a mano en «Otro» sale tal cual.
const FUENTE_CLIENTE_LABEL: Record<string, string> = { REFERIDO: 'Referido', CAMPANA: 'Campaña', OTRO: 'Otro', ORGANICO: 'Orgánico' };
export const etiquetaFuente = (source: string, canales: { key: string; label: string }[]): string =>
  canales.find((c) => c.key === source)?.label ?? FUENTE_CLIENTE_LABEL[source] ?? source;

export const getOportunidades = (params?: { etapa?: string; responsableId?: number; clienteId?: number; servicioId?: number; estado?: string; q?: string }): Promise<Oportunidad[]> =>
  api.get('/ventas/oportunidades', { params }).then(r => r.data);
export const getOportunidad = (id: number): Promise<Oportunidad> =>
  api.get(`/ventas/oportunidades/${id}`).then(r => r.data);
export const createOportunidad = (data: OportunidadInput): Promise<Oportunidad> =>
  api.post('/ventas/oportunidades', data).then(r => r.data);
export const updateOportunidad = (id: number, data: OportunidadInput): Promise<Oportunidad> =>
  api.patch(`/ventas/oportunidades/${id}`, data).then(r => r.data);
export const cambiarEtapaOportunidad = (id: number, data: CambioEtapaInput): Promise<Oportunidad & { contratoResultado?: ContratoResultado }> =>
  api.patch(`/ventas/oportunidades/${id}/etapa`, data).then(r => r.data);
export const deleteOportunidad = (id: number) =>
  api.delete(`/ventas/oportunidades/${id}`).then(r => r.data);

// ---------- Leads (bandeja de contactos entrantes) ----------
export type MotivoContacto = 'SERVICIO' | 'EMPLEO' | 'PROVEEDOR' | 'OTRO' | 'SPAM';

export const MOTIVO_CONTACTO_LABEL: Record<MotivoContacto, string> = {
  SERVICIO: 'Servicio',
  EMPLEO: 'Empleo',
  PROVEEDOR: 'Proveedor',
  OTRO: 'Otro',
  SPAM: 'Spam',
};

// Canal (fuente) de un lead. La lista viene del servidor (registro único de
// canales): sumar uno nuevo no pide tocar esta pantalla. `campos` son los datos
// propios de ese canal; `campaign` va a la columna de campaña y el resto a `extra`.
export interface CampoCanalLead { key: string; label: string; ayuda?: string; usuario?: boolean }
export interface CanalLeadDef {
  key: string;
  label: string;
  grupo: 'ANUNCIO' | 'WEB' | 'DIRECTO';
  campos: CampoCanalLead[];
}
export const getCanalesLead = (): Promise<CanalLeadDef[]> =>
  api.get('/ventas/entrantes/canales').then(r => r.data);

// Personas de la empresa que se pueden elegir como «quien lo refirió» al ingresar un posible cliente.
export interface ReferidorLead { id: number; fullName: string; position?: string | null }
export const getReferidoresLead = (): Promise<ReferidorLead[]> =>
  api.get('/ventas/entrantes/referidores').then(r => r.data);

// Leads recibidos por canal y cuándo llegó el último (lo real, no un estado escrito a mano).
export interface ActividadCanalLead { canal: string; total: number; ultimo: string | null }
export const getActividadCanalesLead = (): Promise<ActividadCanalLead[]> =>
  api.get('/ventas/entrantes/canales/actividad').then(r => r.data);

export interface LeadEntrante {
  id: number;
  name: string;
  email?: string | null;
  phone?: string | null;
  companyName?: string | null;
  message?: string | null;
  channel: string;
  campaign?: string | null;
  contactReason?: MotivoContacto | null;
  sugerenciaMotivo?: MotivoContacto | null;
  status: 'NUEVO' | 'EN_SEGUIMIENTO' | 'CONVERTIDO' | 'DESCARTADO';
  assignedUserId?: number | null;
  assignedUserName?: string | null;
  convertedClientId?: number | null;
  convertedOpportunityId?: number | null;
  // Lo que mandó la landing: servicio, landing, UTM, gclid, fbclid...
  extra?: Record<string, unknown> | null;
  // Servicios del catálogo que el contacto pidió en la landing (solo preselección).
  serviciosSugeridos?: number[];
  createdAt: string;
  // Parecido a un cliente que ya existe (mismo correo o teléfono).
  clienteExistente?: { id: number; name: string } | null;
  // Solo en los descartados: por qué se descartó (el último motivo registrado).
  motivoDescarte?: string | null;
  // Solo en el detalle. `contactoId`/`contactoNombre`: Fase 2, cuando lo que
  // coincide es una PERSONA de contacto (Juanito, María) y no la empresa.
  coincidencias?: {
    id: number;
    name: string;
    email?: string | null;
    phone?: string | null;
    contactoId?: number | null;
    contactoNombre?: string | null;
  }[];
  motivos?: MotivoRegistrado[];
}

export interface ConvertirLeadInput {
  salesClientId?: number;
  confirmarNuevo?: boolean;
  name?: string;
  email?: string;
  phone?: string;
  ruc?: string;
  // Dirección de la ficha de la empresa nueva (sin enviar, se usa la que trajo el posible cliente).
  address?: string;
  serviceIds?: number[];
  title?: string;
  // Fase 2: contacto reconocido en `coincidencias` (se le guarda el teléfono/
  // correo nuevo si no lo tenía) o el nombre de un contacto nuevo a registrar
  // en un cliente existente.
  contactId?: number;
  nuevoContactoNombre?: string;
  // Ubicación opcional de la oportunidad (mapa).
  ubicacion?: UbicacionOportunidad | null;
}

export const getLeadsEntrantes = (params?: { estado?: string; canal?: string; motivo?: string; q?: string }): Promise<LeadEntrante[]> =>
  api.get('/ventas/entrantes', { params }).then(r => r.data);
export const getLeadEntrante = (id: number): Promise<LeadEntrante> =>
  api.get(`/ventas/entrantes/${id}`).then(r => r.data);
export const createLeadEntrante = (data: { name?: string; email?: string; phone?: string; companyName?: string; message?: string; direccion?: string; channel?: string; campaign?: string; extra?: Record<string, string>; codigoMensaje?: string }): Promise<LeadEntrante> =>
  api.post('/ventas/entrantes', data).then(r => r.data);
export const updateLeadEntrante = (id: number, data: Partial<{ name: string; email: string | null; phone: string | null; companyName: string | null; message: string | null; direccion: string | null; contactReason: MotivoContacto | null }>): Promise<LeadEntrante> =>
  api.patch(`/ventas/entrantes/${id}`, data).then(r => r.data);
export const tomarLeadEntrante = (id: number): Promise<LeadEntrante> =>
  api.post(`/ventas/entrantes/${id}/tomar`).then(r => r.data);
export const soltarLeadEntrante = (id: number): Promise<LeadEntrante> =>
  api.post(`/ventas/entrantes/${id}/soltar`).then(r => r.data);
export const descartarLeadEntrante = (id: number, motivo: MotivoInput): Promise<LeadEntrante> =>
  api.post(`/ventas/entrantes/${id}/descartar`, { motivo }).then(r => r.data);
export const convertirLeadEntrante = (id: number, data: ConvertirLeadInput): Promise<{ clienteId: number; oportunidadId: number; sumadaAClienteExistente: boolean; posiblesDuplicados?: { id: number; name: string }[] }> =>
  api.post(`/ventas/entrantes/${id}/convertir`, data).then(r => r.data);

// Aviso a Google Ads de qué lead cotizó (CUALIFICADO) o contrató (CONVERTIDO).
export interface ResumenConversiones {
  // false mientras el envío automático a Google no esté configurado.
  conectado: boolean;
  total: number;
  porEstado: Partial<Record<'PENDIENTE' | 'ENVIADO' | 'FALLO' | 'VENCIDO' | 'RECHAZADO', number>>;
  porTipo: Partial<Record<'VALIDO' | 'CUALIFICADO' | 'CONVERTIDO', number>>;
  // Avisos que Google ya confirmó haber procesado bien (no solo «recibido»).
  confirmadosPorGoogle: number;
  // Motivo (texto corto) del último aviso que Google rechazó, o null.
  ultimoRechazo: string | null;
}
export const getResumenConversiones = (): Promise<ResumenConversiones> =>
  api.get('/ventas/conversiones/resumen').then(r => r.data);

// ---------- Configuración de Ventas y CRM (por empresa) ----------
export interface AjustesGoogleAds {
  customerId: string;
  conversionCualificado: string;
  conversionConvertido: string;
  // «Lead válido»: paso intermedio, opcional. Vacío = no se avisa (2026-10-18).
  conversionValido: string;
  activo: boolean;
  soloValidar: boolean;
}
export interface LandingConfig { slug: string; servicio: string; linea: string }
export interface ConfiguracionVentas {
  googleAds: AjustesGoogleAds;
  // Cuenta de servicio que hay que invitar como usuario en Google Ads.
  cuentaDeServicio: string;
  landings: LandingConfig[];
  // Conexiones que la empresa añadió (cada una con su clave). Las cuatro básicas no van aquí.
  conexiones: ConexionPropia[];
}
// Sucursal de la numeración de una plantilla (ML = Loja, MG = Guayaquil): solo pone el prefijo; el número sale del contador de la plantilla.
export interface SucursalNumeracion { clave: string; nombre: string; prefijo: string; ciudades: string[] }
export interface SucursalDePlantilla { clave: string; nombre: string; prefijo: string; ciudades: string[]; proximo: string }
export interface ConexionPropia { id: string; nombre: string; apiKeyId: number }
export const getSucursalesDePlantilla = (templateId: number): Promise<{ aplica: boolean; sucursales: SucursalDePlantilla[] }> =>
  api.get(`/ventas/configuracion/sucursales/plantilla/${templateId}`).then(r => r.data);
export const getConfiguracionVentas = (): Promise<ConfiguracionVentas> =>
  api.get('/ventas/configuracion').then(r => r.data);
export const guardarAjustesGoogleAds = (data: Partial<AjustesGoogleAds>): Promise<AjustesGoogleAds> =>
  api.put('/ventas/configuracion/google-ads', data).then(r => r.data);
export const guardarLandingsConfig = (landings: LandingConfig[]): Promise<LandingConfig[]> =>
  api.put('/ventas/configuracion/landings', { landings }).then(r => r.data);

// Claves de las conexiones (formulario web, Google Ads): reutiliza las
// api-keys que ya existían para los webhooks de Ventas.
export interface ClaveConexion { id: number; name: string; apiKey: string; isActive: boolean; createdAt: string }
export const getClavesConexion = (): Promise<ClaveConexion[]> =>
  api.get('/ventas/api-keys').then(r => r.data);
export const createClaveConexion = (name: string): Promise<ClaveConexion> =>
  api.post('/ventas/api-keys', { name }).then(r => r.data);
export const deleteClaveConexion = (id: number) =>
  api.delete(`/ventas/api-keys/${id}`).then(r => r.data);
export const cambiarClaveConexion = (id: number, isActive: boolean): Promise<ClaveConexion> =>
  api.put(`/ventas/configuracion/claves/${id}`, { isActive }).then(r => r.data);
export const crearConexionPropia = (nombre: string): Promise<ConexionPropia> =>
  api.post('/ventas/configuracion/conexiones', { nombre }).then(r => r.data);
export const quitarConexionPropia = (id: string) =>
  api.delete(`/ventas/configuracion/conexiones/${id}`).then(r => r.data);

// ---------- Analítica del tablero (cartera, retención, embudo, motivos, equipo) ----------
export interface ResumenMuestra { n: number; mediana: number | null; p75: number | null; pocasMuestras: boolean }

export interface AnaliticaCartera {
  hoy: string;
  ciclo: Record<CicloVida, number> & { total: number };
  contratos: { vigentes: number; porVencer: number; vencidosSinRenovar: number; cancelados: number; valorMensualVigente: number; sinValor: number };
  renovaciones: { d30: number; d60: number; d90: number; proximas: { id: number; clienteId: number; cliente: string; titulo?: string | null; fin: string; dias: number; valorMensual: number | null }[] };
  vencidos: { id: number; clienteId: number; cliente: string; titulo?: string | null; fin: string; diasVencido: number; enGracia: boolean; valorMensual: number | null; motivoCierre: string | null }[];
  servicios: { masContratados: { servicio: string; contratos: number; clientes: number }[]; clientesConUnServicio: number; clientesConVarios: number };
  reducciones: { total: number; recientes: { id: number; cliente: string; motivo: string; source?: string | null; detail?: any; fecha: string }[] };
  bajas: { total: number; clientes: { id: number; cliente: string; fin: string }[] };
}

export interface AnaliticaRetencion {
  periodo: { desde: string; hasta: string };
  clientes: { cohorte: number; retenidos: number; tasa: number | null };
  dinero: { mrrInicial: number; mrrFinal: number; retencionBruta: number | null; retencionNeta: number | null; clientesSinValor: number };
  renovacion: { contratosQueTerminan: number; renovados: number; cancelados: number; vencidosSinRenovar: number; tasa: number | null; tasaEnDinero: number | null };
}

export interface AnaliticaEmbudo {
  periodo: { desde: string; hasta: string };
  oportunidades: number;
  conversion: { etapa: string; etiqueta: string; alcanzaron: number; convirtieron: number | null; tasa: number | null }[];
  tiempoPorEtapa: ({ etapa: string; etiqueta: string } & ResumenMuestra)[];
  velocidad: { respuestaDias: ResumenMuestra; cotizacionDias: ResumenMuestra; cicloDias: ResumenMuestra };
  cobertura: { medidas: number; de: number; historialDesde: string };
}

export interface GrupoAceptacion { id: string | null; nombre: string; ganadas: number; perdidas: number; n: number; tasa: number; pocasMuestras: boolean }
export interface AnaliticaAceptacion {
  periodo: { desde: string; hasta: string };
  cerradas: number;
  porFuente: GrupoAceptacion[];
  porServicio: GrupoAceptacion[];
  porResponsable: GrupoAceptacion[];
  porReferidor: GrupoAceptacion[];
}

export interface AnaliticaMotivos {
  periodo: { desde: string; hasta: string };
  porCierre: { kind: MotivoKind; etiqueta: string; total: number; items: { label: string; count: number; pct: number }[]; sinInformacionPct: number; segunVendedorPct: number; segunClientePct: number }[];
}

export interface AnaliticaActividad {
  periodo: { desde: string; hasta: string };
  semanas: string[];
  vendedores: { id: number; nombre: string; actividades: number; cambios: number; total: number; porSemana: Record<string, number> }[];
}

type RangoParams = { desde?: string; hasta?: string; alcance?: string };

// ---- Filtros del Dashboard (2026-11-17): tipo de negocio, público/privado, servicio, provincia y ciudad ----
// Los fija la pantalla del Dashboard y viajan en la query de las pestañas que los usan (Resumen, Cartera y
// contratos, Embudo, Motivos). Se guardan aquí para no pasarlos por cada componente; el Dashboard los limpia al salir.
export interface FiltrosDashboard {
  tipoNegocio?: string;
  sector?: string;
  servicioId?: string;
  provincia?: string;
  ciudad?: string;
}
/** Valores especiales de tipo/sector (iguales a ventas-segmento.util.ts del servidor). */
export const FILTRO_OTRO = '__OTRO__';
export const FILTRO_SIN_DATO = '__SIN__';
let filtrosDashboard: FiltrosDashboard = {};
function filtrosDashboardActuales(): FiltrosDashboard {
  return filtrosDashboard;
}
export const setFiltrosDashboard = (f: FiltrosDashboard) => {
  filtrosDashboard = Object.fromEntries(Object.entries(f).filter(([, v]) => v)) as FiltrosDashboard;
};
const conFiltros = <T extends object | undefined>(p: T) => ({ ...(p ?? {}), ...filtrosDashboard });

export const getAnaliticaCartera = (p?: RangoParams): Promise<AnaliticaCartera> =>
  api.get('/ventas/analitica/cartera', { params: conFiltros(p) }).then(r => r.data);
export const getAnaliticaRetencion = (p?: RangoParams): Promise<AnaliticaRetencion> =>
  api.get('/ventas/analitica/retencion', { params: conFiltros(p) }).then(r => r.data);
export const getAnaliticaEmbudo = (p?: RangoParams): Promise<AnaliticaEmbudo> =>
  api.get('/ventas/analitica/embudo', { params: conFiltros(p) }).then(r => r.data);
export const getAnaliticaAceptacion = (p?: RangoParams): Promise<AnaliticaAceptacion> =>
  api.get('/ventas/analitica/aceptacion', { params: conFiltros(p) }).then(r => r.data);
export const getAnaliticaMotivos = (p?: RangoParams): Promise<AnaliticaMotivos> =>
  api.get('/ventas/analitica/motivos', { params: conFiltros(p) }).then(r => r.data);

export interface ClientesImpactados {
  periodo: { desde: string; hasta: string };
  impactados: number;
  nuevos: number;
  recurrentes: number;
  clientes: { id: number; nombre: string; ventas: number; monto: number; recurrente: boolean }[];
}
export const getClientesImpactados = (p?: RangoParams): Promise<ClientesImpactados> =>
  api.get('/ventas/analitica/clientes-impactados', { params: conFiltros(p) }).then(r => r.data);
export const getLugaresOportunidades = (): Promise<{ provincias: string[]; ciudades: string[] }> =>
  api.get('/ventas/analitica/lugares').then(r => r.data);
export const getAnaliticaActividad = (p?: RangoParams): Promise<AnaliticaActividad> =>
  api.get('/ventas/analitica/actividad', { params: p }).then(r => r.data);

// Metas comerciales (2026-11-13): se fijan en Configuración → Metas (solo ADMIN y MANAGER) y el Dashboard
// → Metas muestra el avance contra ellas.
export type TipoMeta = 'MONTO' | 'CLIENTES_NUEVOS' | 'IMPACTOS';
export type EstadoMeta = 'SIN_META' | 'VERDE' | 'AMARILLO' | 'ROJO';
export interface CumplimientoMeta {
  meta: number | null;
  avance: number;
  pct: number | null;
  brecha: number | null;
  estado: EstadoMeta;
}
export type TarjetasMeta = Record<TipoMeta, CumplimientoMeta>;
export interface MetasCumplimiento {
  desde: string;
  hasta: string;
  periodo: 'SEMANA' | 'MES' | 'ANIO' | null;
  etiquetaPeriodo: string | null;
  ritmo: number | null;
  hayMetas: boolean;
  alcance: { vendedorId: number | null; esGerencia: boolean };
  tarjetas: TarjetasMeta;
  global: TarjetasMeta | null;
  vendedores: { id: number; nombre: string; tarjetas: TarjetasMeta }[] | null;
  total: TarjetasMeta | null;
  sinMonto: number;
}
export const getMetasCumplimiento = (p: RangoParams & { periodo?: string }): Promise<MetasCumplimiento> =>
  api.get('/ventas/metas/cumplimiento', { params: p }).then(r => r.data);

export interface MetasListado {
  periodKind: 'MES' | 'ANIO';
  year: number;
  month: number;
  editable: boolean;
  vendedores: { id: number; nombre: string }[];
  metas: { userId: number | null; kind: TipoMeta; target: number }[];
}
export const getMetas = (p: { periodKind: 'MES' | 'ANIO'; year: number; month?: number }): Promise<MetasListado> =>
  api.get('/ventas/metas', { params: p }).then(r => r.data);
export const guardarMetas = (dto: {
  periodKind: 'MES' | 'ANIO';
  year: number;
  month?: number;
  metas: { userId: number | null; kind: TipoMeta; target: number | null }[];
}): Promise<MetasListado> => api.put('/ventas/metas', dto).then(r => r.data);

// Tabla dinámica del Dashboard (2026-11-16): lo vendido en el periodo ordenado en filas, columnas y filtros.
export type DimensionPivot = 'vendedor' | 'cliente' | 'servicio' | 'provincia' | 'ciudad' | 'mes' | 'tipo' | 'rango';
export type MedidaPivot = 'monto' | 'ventas' | 'clientes' | 'ticket' | 'puestos' | 'guardias';
export interface MedidasPivot { monto: number; ventas: number; clientes: number; ticket: number | null; /** Solo Contratación Pública. */ puestos?: number; guardias?: number }
export interface FilaPivot {
  clave: string;
  etiqueta: string;
  celdas: MedidasPivot[];
  total: MedidasPivot;
  hijos?: FilaPivot[];
  esOtros?: boolean;
}
export interface TablaDinamica {
  desde: string;
  hasta: string;
  alcance: { vendedorId: number | null; esGerencia: boolean };
  dimensiones: { clave: DimensionPivot; etiqueta: string }[];
  opciones: Record<DimensionPivot, { valor: string; etiqueta: string }[]>;
  filas: DimensionPivot[];
  columna: DimensionPivot | null;
  medidas: MedidaPivot[];
  columnas: { clave: string; etiqueta: string; esOtros?: boolean }[];
  datos: FilaPivot[];
  total: { celdas: MedidasPivot[]; total: MedidasPivot };
  ventas: number;
  sinMonto: number;
  plegado: { filas: number; columnas: number };
}
export const getTablaDinamica = (p: RangoParams & {
  filas: string;
  columna: string;
  medidas: string;
  filtros: string;
}): Promise<TablaDinamica> => api.get('/ventas/tabla-dinamica', { params: p }).then(r => r.data);

// Mapa de Ecuador del Dashboard: dónde están las oportunidades que tienen Ubicación.
export type VistaMapa = 'todas' | 'abiertas' | 'cotizadas' | 'aceptadas' | 'perdidas';
export interface PuntoMapa {
  lat: number;
  lng: number;
  ciudad: string | null;
  provincia: string;
  total: number;
  aceptadas: number;
  perdidas: number;
  abiertas: number;
  montoCotizado: number;
  lugares: string[];
}
export interface AnaliticaMapa {
  vista: VistaMapa;
  total: number;
  conUbicacion: number;
  sinUbicacion: number;
  puntos: PuntoMapa[];
  // Cada oportunidad con ubicación por separado (mapa de calor y puntos).
  oportunidades: { id: number | null; lat: number; lng: number; monto: number; lugar: string | null; ciudad: string | null; provincia: string; estado: 'abierta' | 'aceptada' | 'perdida' }[];
  provincias: { provincia: string; total: number; montoCotizado: number }[];
  provinciasSinOportunidades: string[];
}
// `desde`/`hasta` ('YYYY-MM-DD', días de Ecuador): solo las oportunidades que llegaron en ese periodo.
export const getAnaliticaMapa = (p: { alcance?: string; vista?: VistaMapa; desde?: string; hasta?: string }): Promise<AnaliticaMapa> =>
  api.get('/ventas/analitica/mapa', { params: { ...p, ...filtrosDashboardActuales() } }).then(r => r.data);

// Buscador de lugares (OpenStreetMap, a través del servidor) para el cuadro «Ubicación».
export const buscarUbicaciones = (q: string): Promise<UbicacionOportunidad[]> =>
  api.get('/ventas/ubicaciones/buscar', { params: { q } }).then(r => r.data);
export const ubicacionDePunto = (lat: number, lng: number): Promise<UbicacionOportunidad> =>
  api.get('/ventas/ubicaciones/inversa', { params: { lat, lng } }).then(r => r.data);

// Cancelar un contrato y explicar cierres (exigen motivo).
export const cancelarContratoComercial = (id: number, data: { date?: string; motivo: MotivoInput }): Promise<ContratoComercial> =>
  api.post(`/ventas/acuerdos/${id}/cancelar`, data).then(r => r.data);
export const registrarCierreContrato = (id: number, motivo: MotivoInput): Promise<ContratoComercial> =>
  api.post(`/ventas/acuerdos/${id}/cierre`, { motivo }).then(r => r.data);

// Incidentes del servicio y conversación de salida de un contrato. Devuelven el contrato completo.
export const crearIncidenteContrato = (
  id: number,
  input: { type: TipoIncidenteContrato; text: string; date?: string },
): Promise<ContratoComercial> =>
  api.post(`/ventas/acuerdos/${id}/incidentes`, input).then(r => r.data);

export const borrarIncidenteContrato = (id: number, incidenteId: number): Promise<ContratoComercial> =>
  api.delete(`/ventas/acuerdos/${id}/incidentes/${incidenteId}`).then(r => r.data);

// ---------- Embudo de marketing: un solo embudo (contactos -> evaluación -> cotización -> contrataron) ----------
// Un contacto es un posible cliente que llegó en el periodo (formulario, anuncio o WhatsApp con su código). Los
// clics del botón de WhatsApp de las landings van aparte: un clic no es un contacto hasta que la persona escribe.
// «Interacciones» (visitas a la página) solo las ve Google.
export interface FilaEmbudoUnico {
  clave: string;
  // Solo en las agrupaciones de dos niveles (canal › servicio, campaña › servicio).
  subclave?: string;
  clics: number;
  contactos: number;
  cualificados: number;
  cotizaciones: number;
  convertidos: number;
  // Suma del monto cotizado de las oportunidades ganadas.
  vendido: number;
}
export interface TotalEmbudoUnico extends FilaEmbudoUnico {
  escribieron: number;
  porWhatsapp: number;
  pctEscribieron: number | null;
  pctCualificados: number | null;
  pctCotizaciones: number | null;
  pctConvertidos: number | null;
}
export type AgruparEmbudoUnico =
  | 'channel' | 'campana' | 'landing' | 'servicio' | 'grupo' | 'channel_servicio' | 'campana_servicio' | 'ciudad' | 'ciudad_campana' | 'responsable';
export interface AnaliticaMarketing {
  periodo: { desde: string; hasta: string };
  agrupadoPor: AgruparEmbudoUnico;
  origen: 'todos' | 'whatsapp' | 'otros';
  servicio: string | null;
  // Servicios que hay en el periodo, para el filtro «Servicio».
  servicios: string[];
  ciudad: string | null;
  // Ciudades que hay en el periodo (según la tabla de ciudades), para el filtro «Ciudad».
  ciudades: string[];
  // false al mirar «lo mío» o a un vendedor: los clics no tienen vendedor.
  conClics: boolean;
  total: TotalEmbudoUnico;
  filas: FilaEmbudoUnico[];
}
export const getAnaliticaMarketing = (p?: RangoParams & { agrupar?: AgruparEmbudoUnico; origen?: 'whatsapp' | 'otros'; servicio?: string; ciudad?: string }): Promise<AnaliticaMarketing> =>
  api.get('/ventas/analitica/marketing', { params: p }).then(r => r.data);

// Ids de las empresas o personas del alcance del Dashboard (null = toda la empresa). Lo usan el Directorio y Contratos
// cuando el Dashboard lleva ahí con «mis clientes» o un vendedor: la lista queda con las mismas filas que la cifra.
export const getClientesDelAlcance = (alcance: string): Promise<{ ids: number[] | null }> =>
  api.get('/ventas/analitica/clientes-del-alcance', { params: { alcance } }).then(r => r.data);

// Columna «Historial» del exportador: por cada fila, sus cambios de etapa, notas, llamadas y motivos de cierre en texto.
export interface HistorialFilaPedido {
  fila: string;
  leadId?: number | null;
  oportunidadId?: number | null;
  clienteId?: number | null;
}
export const getHistorialesParaExportar = (filas: HistorialFilaPedido[]): Promise<Record<string, string>> =>
  api.post('/ventas/exportar-tabla/historial', { filas }).then((r) => r.data);

// Exportar a PDF o Excel lo que muestra una tabla de cualquier módulo (el CSV se arma en el navegador).
// La ruta común solo da formato y no pide permiso de Ventas; `ruta` permite usar otra (la Central tiene la suya).
export const exportarTablaVentas = (
  formato: 'pdf' | 'xlsx',
  titulo: string,
  columns: { key: string; label: string }[],
  rows: Record<string, string | number>[],
  ruta = '/exportar-tabla',
): Promise<Blob> =>
  api
    .post(ruta, { formato, titulo, columns, rows }, { responseType: 'blob' })
    .then((r) => r.data);

// El PDF de un Excel ya armado (informes de varias hojas, roles, horarios): el servidor lo dibuja hoja por hoja.
export const libroAPdf = async (libro: Blob, titulo: string): Promise<Blob> => {
  const archivo = await new Promise<string>((listo, fallo) => {
    const lector = new FileReader();
    lector.onload = () => listo(String(lector.result).split(',')[1] ?? '');
    lector.onerror = () => fallo(lector.error);
    lector.readAsDataURL(libro);
  });
  return api.post('/exportar-tabla/libro-pdf', { archivo, titulo: titulo.slice(0, 80) }, { responseType: 'blob' }).then((r) => r.data);
};

// ==================== CLICS DE WHATSAPP (landings) ====================
// Un clic en el botón de WhatsApp de una landing NO es un posible cliente: queda guardado con su código
// (GMS-WA-XXXXXX) hasta que el vendedor ve llegar el mensaje y pulsa «Escribió» (o escribe el «Código del mensaje» al
// crear el posible cliente). Es el mismo clic de principio a fin: su punto del recorrido se calcula, no se marca.
export type FaseClicWhatsapp = 'CLIC' | 'ESCRIBIO' | 'OPORTUNIDAD' | 'VENTA' | 'PERDIDA' | 'DESCARTADO';

export interface ClicWhatsapp {
  id: number;
  trackingId: string;
  fase: FaseClicWhatsapp;
  // Etapa de la oportunidad, cuando ya existe.
  etapa: string | null;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  utmContent: string | null;
  utmTerm: string | null;
  landingPage: string | null;
  serviceName: string | null;
  serviceGroup: string | null;
  // Número de WhatsApp (del vendedor) al que fue el clic.
  whatsappNumber: string | null;
  gclid: string | null;
  leadId: number | null;
  leadName: string | null;
  opportunityId: number | null;
  clickedAt: string;
  conversationAt: string | null;
  // Clic de prueba (campaña «prueba…» o «test…»): no cuenta en el Dashboard.
  esPrueba: boolean;
}

export const getClicsWhatsapp = (): Promise<ClicWhatsapp[]> =>
  api.get('/ventas/whatsapp-clics').then(r => r.data);
// «Llegó un WhatsApp»: el clic de un código (sin límite de antigüedad). Error 400/404 si el código no es válido o no existe.
export const buscarClicWhatsapp = (codigo: string): Promise<ClicWhatsapp> =>
  api.get('/ventas/whatsapp-clics/buscar', { params: { codigo } }).then(r => r.data);
export const marcarEscribioWhatsapp = (
  id: number,
  data: { name?: string; phone?: string; email?: string; companyName?: string; message?: string },
): Promise<{ success: boolean; leadId: number }> =>
  api.post(`/ventas/whatsapp-clics/${id}/escribio`, data).then(r => r.data);

// «Enlazar código»: un posible cliente que ya existe y el código que apareció después.
export const enlazarCodigoWhatsapp = (leadId: number, codigo: string): Promise<{ success: boolean; leadId: number; trackingId: string }> =>
  api.post('/ventas/whatsapp-clics/enlazar', { leadId, codigo }).then(r => r.data);

// Configuración → Conexiones: la clave pública del script y cuántos clics llegaron.
export interface ResumenLandingWhatsapp {
  siteKey: string;
  clics: number;
  ultimoClic: string | null;
}
export const getClaveLandingWhatsapp = (): Promise<ResumenLandingWhatsapp> =>
  api.get('/ventas/whatsapp-clics/clave').then(r => r.data);

// Tabla de ciudades: cada ciudad (Guayaquil, Loja...) con uno o varios números de WhatsApp. Los números con clics que
// todavía no están en ninguna ciudad vienen en `sinCiudad`.
export interface NumeroDeCiudad { numero: string; clics: number; ultimoClic: string | null }
export interface CiudadesWhatsapp {
  ciudades: { nombre: string; responsableId: number | null; numeros: NumeroDeCiudad[] }[];
  // Campañas con responsable propio (manda sobre el de la ciudad).
  campanas: { campana: string; responsableId: number }[];
  sinCiudad: NumeroDeCiudad[];
  // Personas de la empresa que se pueden elegir como responsable.
  usuarios: { id: number; nombre: string }[];
}
export const getCiudadesWhatsapp = (): Promise<CiudadesWhatsapp> =>
  api.get('/ventas/whatsapp-clics/ciudades').then(r => r.data);
export const guardarCiudadesWhatsapp = (
  ciudades: { nombre: string; numeros: string[]; responsableId: number | null }[],
  campanas: { campana: string; responsableId: number }[],
): Promise<CiudadesWhatsapp> =>
  api.put('/ventas/whatsapp-clics/ciudades', { ciudades, campanas }).then(r => r.data);
