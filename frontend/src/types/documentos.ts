// Módulo «Documentos» (2026-12-18): documentos con vigencia de la empresa. Mismos nombres que devuelve la API `/documentos`.

export type AlcanceDocumento = 'GENERAL' | 'PROVINCIA' | 'ENTIDAD' | 'ARMA';
export type EstadoDocumento = 'VIGENTE' | 'POR_RENOVAR' | 'VENCIDO' | 'SIN_VENCIMIENTO';
/** En la lista, «FALTA» es un tipo básico que todavía no tiene documento cargado. */
export type EstadoFila = EstadoDocumento | 'FALTA';

export const ALCANCE_LABEL: Record<AlcanceDocumento, string> = {
  GENERAL: 'General',
  PROVINCIA: 'Provincia',
  ENTIDAD: 'Entidad',
  ARMA: 'Arma',
};

export const ESTADO_LABEL: Record<EstadoFila, string> = {
  VIGENTE: 'Vigente',
  POR_RENOVAR: 'Por renovar',
  VENCIDO: 'Vencido',
  SIN_VENCIMIENTO: 'No vence',
  FALTA: 'Falta',
};

export interface TipoDocumento {
  id: number;
  codigo: string;
  nombre: string;
  alcance: AlcanceDocumento;
  vence: boolean;
  vigenciaMeses: number | null;
  /** Desde cuántos días antes del vencimiento se puede renovar («Renovar desde»). */
  diasRenovar: number;
  /** Días antes del vencimiento en que se avisa (el día del vencimiento siempre se avisa). */
  diasAviso: number[];
  exigeArchivo: boolean;
  enlaceVerificar: string | null;
  esencial: boolean;
  /** Tipos de provincia: se exige desde esta cantidad de puestos (null = siempre). */
  desdePuestos: number | null;
  /** Tipos de provincia: estando vigente, también cubre a este otro tipo. */
  cubreATipoId: number | null;
  descripcion: string | null;
  activo: boolean;
  enUso: number;
}

export interface DatosTipo {
  nombre: string;
  alcance: AlcanceDocumento;
  vence: boolean;
  vigenciaMeses?: number | null;
  diasRenovar: number;
  diasAviso: number[];
  exigeArchivo: boolean;
  enlaceVerificar?: string | null;
  descripcion?: string | null;
  esencial?: boolean;
  desdePuestos?: number | null;
  cubreATipoId?: number | null;
}

export interface Documento {
  id: number;
  tipoId: number;
  tipoCodigo: string;
  tipoNombre: string;
  /** Lo que se muestra: el título propio o, si no tiene, el nombre del tipo. */
  nombre: string;
  titulo: string | null;
  alcance: AlcanceDocumento;
  /** A qué aplica, en una palabra: «General», la provincia, la entidad o «Arma SERIE». */
  aplicaA: string;
  provincia: string | null;
  entidadId: number | null;
  entidadNombre: string | null;
  armaId: number | null;
  armaSerie: string | null;
  numero: string | null;
  emisor: string | null;
  emitidoEl: string | null;
  venceEl: string | null;
  renovarDesde: string | null;
  diasRenovar: number;
  dias: number | null;
  estado: EstadoDocumento;
  vence: boolean;
  /** Hay un pedido de renovación abierto. */
  enRenovacion: boolean;
  /** «Renovar desde» escrito en el documento (si no, sale de los días del tipo). */
  renovarDesdePropio?: string | null;
  /** Cada cuántos meses se pide sola la renovación al responsable (null = no se repite). */
  repiteCadaMeses?: number | null;
  /** A quién se le pidió el documento mientras espera la entrega. */
  pedidoA?: string | null;
  responsableId: number | null;
  responsableNombre: string | null;
  notas: string | null;
  archivoNombre: string | null;
  tieneArchivo: boolean;
  enlace: string | null;
  versionNota: string | null;
  versionId: number | null;
  versionesAnteriores: number;
  exigeArchivo: boolean;
  enlaceVerificar: string | null;
  vigenciaMeses: number | null;
  subidoPorNombre: string | null;
  archivado: boolean;
  actualizadoEl: string;
}

export interface TipoFaltante {
  tipoId: number;
  tipoNombre: string;
  alcance: AlcanceDocumento;
}

export interface ListaDocumentos {
  documentos: Documento[];
  faltan: TipoFaltante[];
  tipos: TipoDocumento[];
}

export interface VersionDocumento {
  id: number;
  numero: string | null;
  emitidoEl: string | null;
  venceEl: string | null;
  archivoNombre: string | null;
  archivoMime: string | null;
  tieneArchivo: boolean;
  enlace: string | null;
  nota: string | null;
  pedidoId: number | null;
  subidoPorNombre: string | null;
  esActual: boolean;
  createdAt: string;
}

/** Un documento vigente que se puede usar en un pedido («Adjuntar el vigente» / «Usar el vigente»). */
export interface DocumentoVigente {
  id: number;
  versionId: number;
  nombre: string;
  aplicaA: string;
  venceEl: string | null;
  estado: EstadoDocumento;
  tipo: 'ARCHIVO' | 'ENLACE' | 'NOTA';
  archivoNombre: string | null;
}

export interface ResponsableDocumento {
  id: number;
  fullName: string;
  email: string;
  documentNumber: string | null;
}

export interface EntidadOpcion {
  soloHistorica?: boolean;
  id: number;
  nombre: string;
  ruc: string | null;
}

export interface ArmaOpcion {
  id: number;
  serie: string;
  clase: string | null;
  marca: string | null;
  modelo: string | null;
}

export type NivelProvincia = 'ROJO' | 'AMARILLO' | 'VERDE' | 'GRIS';

export interface ResumenDocumentoProvincia {
  id: number;
  estado: EstadoDocumento;
  venceEl: string | null;
  dias: number | null;
}

export interface FilaProvincia {
  provincia: string;
  puestos: number;
  puestosPrivados?: number;
  nivel: NivelProvincia;
  mensaje: string;
  /** El documento de cada tipo de provincia, por id de tipo; sin entrada = no cargado. */
  permisos: Record<number, ResumenDocumentoProvincia>;
  /** Ids de los tipos que se le exigen y no tiene vigentes. */
  faltan: number[];
}

export interface TipoDeProvincia {
  id: number;
  nombre: string;
  desdePuestos: number | null;
  cubreATipoId: number | null;
}

export interface ResumenDocumentos {
  vencidos: number;
  porRenovar: number;
  faltan: number;
  enRenovacion: number;
  provinciasEnRojo: number;
  provinciasEnAmarillo: number;
  urgentes: {
    id: number;
    nombre: string;
    aplicaA: string;
    estado: EstadoDocumento;
    dias: number | null;
    venceEl: string | null;
    enRenovacion: boolean;
  }[];
}
