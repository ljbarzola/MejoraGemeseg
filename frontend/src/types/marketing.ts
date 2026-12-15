export interface MarketingCampaniaResumen {
  id: number;
  nombre?: string | null;
  idea: string;
  objetivo: string | null;
  estado: string;
  createdAt: string;
  piezas: number;
  aprobadas: number;
}

export interface MarketingPieza {
  id: number;
  tipo: string;
  canal: string | null;
  titulo: string | null;
  contenido: string;
  origen: string | null;
  estado: string;
  aprobadoPorId: number | null;
  aprobadoEn: string | null;
  archivoUrl: string | null;
  mimeType: string | null;
  archivoNombre: string | null;
  semana: number | null;
  dia: string | null;
  fuenteDato: string | null;
  estadoArchivo: string | null;
  errorArchivo: string | null;
  canalClave?: string | null;
  fechaPublicacion?: string | null;
  feedbackImagen?: string | null;
  /** Motivo con el que se rechazó la pieza (solo cuando su estado es RECHAZADO). */
  motivoRechazo?: string | null;
  enviadoAprobacionEn?: string | null;
}

export interface MarketingCanalSugerido {
  canal: string;
  porque: string;
  prioridad: 'ALTA' | 'MEDIA' | 'BAJA';
  reparto: number;
}

export interface MarketingSugerenciaCanales {
  resumen: string;
  sugeridos: MarketingCanalSugerido[];
  extras: Array<{ nombre: string; porque: string }>;
}

/** Resultado de revisar un canal extra pedido a mano (¿necesita conectarse a una herramienta?). */
export interface MarketingCanalExtra {
  nombre: string;
  requiereIntegracion: boolean;
  motivo: string;
}

export interface MarketingConexion {
  canal: string;
  nombre: string;
  descripcion: string;
  conexion: 'API' | 'MANUAL' | 'INTERNA';
  pagado: boolean;
  administrador: string | null;
  estado: 'NO_CONECTADO' | 'DEMO' | 'SOLICITADO' | 'CONECTADO' | 'PROXIMAMENTE';
  actualizado: string | null;
}

export interface MarketingRequerimiento {
  id: number;
  tipo: 'CANAL' | 'INTEGRACION' | 'NECESIDAD';
  canal: string | null;
  detalle: string;
  estado: string;
  campaignId: number | null;
  createdAt: string;
  creadoPor: string | null;
}

export interface MarketingPiezaCalendario {
  id: number;
  campaignId: number;
  campania: string;
  estadoCampania: string;
  tipo: string;
  canal: string | null;
  canalClave: string | null;
  titulo: string | null;
  estado: string;
  tieneArchivo: boolean;
  envioEstado: string | null;
  fecha: string;
}

export interface MarketingPropuesta {
  id: number;
  titulo: string;
  idea: string;
  objetivo: string | null;
  porque: string | null;
  senal: string | null;
  canales: string[];
  createdAt: string;
}

export interface MarketingRadarInforme {
  enfoque?: string;
  resumen?: string;
  competidores?: Array<{
    nombre: string;
    queOfrecen?: string;
    comoSeAnuncian?: string;
    canales?: string[];
    fortalezas?: string;
    huecos?: string;
  }>;
  tendencias?: string[];
  oportunidades?: string[];
  ideas?: Array<{ titulo: string; idea: string }>;
}

export interface MarketingRadar {
  competidores: string;
  informe: MarketingRadarInforme | null;
  fuentes: Array<{ titulo: string; url: string }>;
  generadoEn: string | null;
}

export interface MarketingResumen {
  campanias: { total: number; borrador: number; aprobadas: number };
  piezas: { total: number; conArchivo: number };
  publicaciones: { programadas: number; publicadas: number; enPausa: number; listas: number };
  embudo: { leads: number; convertidos: number; contratos: number; porCanal: Array<{ canal: string; leads: number }> };
  /** Cifras reales de Ventas (solo lectura). */
  ventas?: {
    posiblesClientes: { nuevos90: number; nuevos30: number; sinAtender: number; abiertos: number; convertidos90: number };
    cotizaciones: { enviadas90: number; abiertas: number; monto90: number };
    clientes: { total: number; nuevos90: number; contratosVigentes: number };
  };
  propuestas: MarketingPropuesta[];
  proximas: MarketingPiezaCalendario[];
  conexiones: Array<{ canal: string; nombre: string; estado: string }>;
}

// ── Control de gasto de IA ──

export interface MarketingCostoUnidad {
  costo: number | null;
  origen: 'SISTEMAS' | 'CONFIGURACION' | null;
  modelo: string;
}

export interface MarketingMedidorGasto {
  gastado: number;
  unidadesImagen: number;
  unidadesVideo: number;
  limite: number | null;
  porcentaje: number | null;
  estado: 'SIN_LIMITE' | 'NORMAL' | 'AVISO' | 'BLOQUEADO';
  incompleto: boolean;
}

export interface MarketingGastoCampania {
  costos: { imagen: MarketingCostoUnidad; video: MarketingCostoUnidad };
  campania: MarketingMedidorGasto;
  limiteCampaniaPropio: number | null;
  limiteCampaniaGeneral: number | null;
  mes: MarketingMedidorGasto;
  restantesHoy: { imagenes: number; videos: number };
  maxPorTanda: number;
}

/** Pieza que espera la revisión del especialista (todas las campañas). */
export interface MarketingPiezaPorAprobar {
  id: number;
  campaignId: number;
  campania: string;
  tipo: string;
  canal: string | null;
  titulo: string | null;
  extracto: string;
  enviadoPor: string | null;
  enviadoEn: string | null;
  tieneArchivo: boolean;
}

export interface MarketingEnvio {
  id: number;
  campaignId: number;
  pieceId: number;
  canal: string;
  estado: string;
  motivo: string | null;
  pieza: string | null;
  tipo?: string | null;
  semana?: number | null;
  dia?: string | null;
  contenido?: string | null;
  campania: string | null;
  createdAt: string;
  programadoPara?: string | null;
  publicadoEn?: string | null;
  modo?: 'DEMO' | 'MANUAL' | 'REAL' | null;
  fechaPublicacion?: string | null;
  archivoUrl?: string | null;
}

export interface MarketingIndicador {
  nombre: string;
  queMide: string;
  comoSeLee: string;
}

export interface MarketingMedicion {
  principal: { nombre: string; porque: string; comoSeLee: string };
  secundarios: MarketingIndicador[];
}

export interface MarketingRespuestaEntrevista {
  pregunta: string;
  respuesta: string;
}

export interface MarketingSiguientePregunta {
  listo: boolean;
  pregunta: string | null;
  opciones: string[];
  numero: number;
  maximo: number;
}

export interface MarketingPlan {
  resumen: string | null;
  publico: string | null;
  mercado: string | null;
  canales: string | null;
  calendario: string | null;
  kpis: string | null;
  presupuesto: string | null;
  advertencias: string | null;
  medicion: MarketingMedicion | null;
}

export interface MarketingCampaniaDetalle {
  id: number;
  nombre?: string | null;
  idea: string;
  objetivo: string | null;
  estado: string;
  createdAt: string;
  entrevista: MarketingRespuestaEntrevista[];
  plan: MarketingPlan | null;
  piezas: MarketingPieza[];
  // Antes los extras eran texto suelto; se tolera por si queda una campaña vieja guardada así.
  canales?: { claves: string[]; extras: Array<MarketingCanalExtra | string> };
  presupuestoMensual?: number | null;
  fechaInicio?: string | null;
  origen?: string | null;
}

export interface MarketingConfiguracion {
  companyId: number;
  tono: string | null;
  servicios: string | null;
  canalesPermitidos: string | null;
  aprobadorRol: string | null;
  consentimiento: string | null;
  aprobadorDistinto?: boolean;
  competidores?: string | null;
  sitioWeb?: string | null;
  /** Una red social por línea. */
  redesSociales?: string | null;
  herramientas?: string | null;
  resumenWeb?: string | null;
  limiteCampania?: number | null;
  limiteMes?: number | null;
  costoImagen?: number | null;
  costoVideo?: number | null;
  logo?: { origen: 'MARKETING' | 'EMPRESA' | null };
}

export type MarketingRecursoTipo = 'LOGO' | 'FOTO' | 'VIDEO' | 'DOCUMENTO';

export interface MarketingRecurso {
  id: number;
  tipo: MarketingRecursoTipo;
  nombre: string;
  mimeType: string;
  descripcion: string | null;
  archivoUrl: string;
  createdAt: string;
}

// ── Perfil de cliente ideal (ICP) y prospectos ──

export interface MarketingIcp {
  industrias: string[];
  sectores: string[];
  tamanios: string[];
  zonas: string[];
  cargos: string[];
  dolores: string;
  senales: string;
  excluir: string;
}

export interface MarketingOpcion {
  key: string;
  label: string;
}

export interface MarketingIcpRespuesta {
  icp: MarketingIcp;
  definido: boolean;
  actualizado: string | null;
  opciones: { tiposNegocio: MarketingOpcion[]; sectores: MarketingOpcion[]; tamanios: MarketingOpcion[] };
}

export interface MarketingIcpSugerido {
  icp: MarketingIcp;
  conIa: boolean;
  basadoEn: string;
}

export type MarketingProspectoEstado = 'PROPUESTO' | 'ENVIADO' | 'DUPLICADO' | 'DESCARTADO' | 'ENVIANDO';

export interface MarketingProspecto {
  id: number;
  empresa: string;
  contacto: string | null;
  cargo: string | null;
  email: string | null;
  telefono: string | null;
  ciudad: string | null;
  segmento: string | null;
  motivo: string | null;
  encaje: number | null;
  origen: 'DIRECTORIO' | 'MANUAL';
  salesClientId: number | null;
  estado: MarketingProspectoEstado;
  leadId: number | null;
  detalleEstado: string | null;
  nota: string | null;
  createdAt: string;
  decididoEn: string | null;
}

export interface MarketingSegmento {
  nombre: string;
  criterio: string;
  porque: string;
  mensaje: string;
  dondeBuscar: string[];
  candidatos: number;
}

export interface MarketingProspectosRespuesta {
  prospectos: MarketingProspecto[];
  analisis: { segmentos: MarketingSegmento[]; resumen: string; conIa: boolean; generadoEn: string } | null;
  nuevos?: number;
  creados?: number;
  resultado?: Array<{ id: number; empresa: string; estado: MarketingProspectoEstado; detalle: string }>;
}
