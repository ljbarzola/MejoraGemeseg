/** Documentos de «Procedimientos» de Custodias: lo que ve la oficina y lo que ve el custodio en el celular. */

export interface Procedimiento {
  id: number;
  titulo: string;
  categoria: string;
  descripcion: string | null;
  texto: string | null;
  tieneArchivo: boolean;
  archivoNombre: string | null;
  archivoTipo: string | null;
  archivoTamano: number | null;
  visibleCustodios: boolean;
  visibleClientes: boolean;
  /** «AAAA-MM-DD» o null. */
  venceEl: string | null;
  diasParaVencer: number | null;
  archivado: boolean;
  version: number;
  creadoPor: string | null;
  creadoEn: string;
  actualizadoEn: string;
}

export interface VersionProcedimiento {
  version: number;
  archivoNombre: string | null;
  archivoTipo: string | null;
  archivoTamano: number | null;
  reemplazadoEn: string;
  reemplazadoPor: string | null;
}

export interface HistorialProcedimiento {
  actual: { version: number; archivoNombre: string | null; archivoTamano: number | null };
  versiones: VersionProcedimiento[];
}

/** Lo que el servidor deja ver en el celular (sin quién lo subió ni a quién más se muestra). */
export interface ProcedimientoCampo {
  id: number;
  titulo: string;
  categoria: string;
  descripcion: string | null;
  texto: string | null;
  tieneArchivo: boolean;
  archivoNombre: string | null;
  archivoTipo: string | null;
  archivoTamano: number | null;
  venceEl: string | null;
  version: number;
  actualizadoEn: string;
}

export interface DatosProcedimiento {
  titulo: string;
  categoria: string;
  descripcion: string;
  texto: string;
  visibleCustodios: boolean;
  visibleClientes: boolean;
  /** «AAAA-MM-DD» o vacío. */
  venceEl: string;
}
