/** Listado propio de guardias de Operaciones y Custodias (2026-12-08): separado del padrón de RRHH, sin Drive. */
export type AreaGuardia = 'PUESTOS' | 'CUSTODIAS' | 'AMBOS';

export const AREA_ETIQUETA: Record<AreaGuardia, string> = { PUESTOS: 'Puestos', CUSTODIAS: 'Custodias', AMBOS: 'Ambos' };

export interface GuardiaListado {
  id: number;
  cedula: string | null;
  nombre: string;
  telefono: string | null;
  correo: string | null;
  area: AreaGuardia;
  /** 'AAAA-MM-DD' */
  fechaIngreso: string | null;
  activo: boolean;
  bajaEn: string | null;
  bajaMotivo: string | null;
  notas: string | null;
  origen: 'MANUAL' | 'IMPORTADO' | 'SEMBRADO';
  creadoEn: string;
  /** Puestos donde tiene turno hoy (por cédula). */
  puestos: string[];
  /** Ya tiene PIN para la app del guardia. */
  tienePin: boolean;
}

export interface GuardiaListadoForm {
  nombre: string;
  cedula: string;
  telefono: string;
  correo: string;
  area: AreaGuardia;
  fechaIngreso: string;
  notas: string;
}

export interface FilaImportarGuardia {
  nombre: string;
  cedula: string;
  telefono: string;
  correo: string;
  area: string;
  fechaIngreso: string;
}

export interface DetalleImportacionGuardia {
  /** Fila del Excel (la 1 es el encabezado). */
  fila: number;
  nombre: string;
  cedula: string;
  accion: 'CREAR' | 'ACTUALIZAR' | 'OMITIR';
  motivo?: string;
}

export interface ResultadoImportacionGuardias {
  simulacion: boolean;
  creados: number;
  actualizados: number;
  omitidos: number;
  detalle: DetalleImportacionGuardia[];
}

export interface ResultadoSembrado {
  creados: number;
  yaExistian: number;
  revisados: number;
}
