// Tipos del módulo Permisos (2026-12-17, versión simple). Mismos nombres que devuelve la API de `operaciones/permisos`.

export type AmbitoPermiso = 'EMPRESA' | 'PROVINCIA' | 'SUCURSAL' | 'ARMA' | 'OTRO';
export type EstadoPermiso = 'VIGENTE' | 'POR_VENCER' | 'VENCIDO' | 'SIN_VENCIMIENTO' | 'SIN_FECHA';
/** En la lista, «FALTA» es un tipo esperado que todavía no tiene permiso cargado (fila sin datos). */
export type EstadoFila = EstadoPermiso | 'FALTA';

export const ESTADO_PERMISO_LABEL: Record<EstadoFila, string> = {
  VIGENTE: 'Vigente',
  POR_VENCER: 'Por vencer',
  VENCIDO: 'Vencido',
  SIN_VENCIMIENTO: 'No vence',
  SIN_FECHA: 'Sin fecha',
  FALTA: 'Falta',
};

export interface TipoPermiso {
  id: number;
  codigo: string;
  nombre: string;
  ambito: AmbitoPermiso;
  vence: boolean;
  vigenciaMeses: number | null;
  descripcion: string | null;
  orden: number;
  activo: boolean;
}

export interface PermisoFila {
  id: number;
  tipoId: number;
  tipoCodigo: string;
  tipoNombre: string;
  nombre: string;
  titulo: string | null;
  ambito: AmbitoPermiso;
  provincia: string | null;
  ubicacion: string | null;
  emisor: string | null;
  numero: string | null;
  emitidoEl: string | null;
  venceEl: string | null;
  dias: number | null;
  estado: EstadoPermiso;
  vence: boolean;
  responsableId: number | null;
  responsableNombre: string | null;
  notas: string | null;
  archivoNombre: string | null;
  tieneArchivo: boolean;
  archivado: boolean;
}

/** Tipo esperado que todavía no tiene ningún permiso cargado. */
export interface TipoFaltante {
  tipoId: number;
  tipoCodigo: string;
  tipoNombre: string;
  ambito: AmbitoPermiso;
}

export interface ListaPermisos {
  permisos: PermisoFila[];
  faltan: TipoFaltante[];
}

export interface ResponsablePermiso {
  id: number;
  fullName: string;
  email: string;
}

/** Lo que guarda la ventana «Agregar / Actualizar». `titulo` no se envía al editar (se conserva el que tenga). */
export interface DatosPermiso {
  tipoId: number;
  titulo?: string | null;
  provincia: string | null;
  numero: string | null;
  venceEl: string | null;
  responsableId: number | null;
  notas: string | null;
}

export type NivelProvincia = 'ROJO' | 'AMARILLO' | 'VERDE' | 'GRIS';

export interface PermisoDeProvincia {
  id: number;
  estado: EstadoPermiso;
  venceEl: string | null;
  dias: number | null;
}

export interface FilaProvincia {
  provincia: string;
  puestos: number;
  nivel: NivelProvincia;
  mensaje: string;
  agencia: PermisoDeProvincia | null;
  sucursal: PermisoDeProvincia | null;
}

export interface PorProvincia {
  umbral: number;
  filas: FilaProvincia[];
}

/** Para la tarjeta del Dashboard de Contratación Pública. */
export interface ResumenPermisos {
  vencidos: number;
  porVencer: number;
  faltan: number;
  provinciasEnRojo: number;
  provinciasEnAmarillo: number;
  urgentes: { id: number; nombre: string; estado: EstadoPermiso; dias: number | null; venceEl: string | null }[];
}
