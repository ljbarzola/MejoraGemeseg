/** Listado de personal de seguridad de Operaciones y Custodias: el mismo padrón único que mantiene RRHH (desde 2026-12-09). */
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
  /** Salida real, 'AAAA-MM-DD' (solo si está de baja). */
  fechaSalida: string | null;
  /** Motivo de salida elegido de la lista editable de RRHH. */
  motivoSalida: string | null;
  cargo: string | null;
  notas: string | null;
  origen: 'MANUAL' | 'IMPORTADO' | 'SEMBRADO' | 'RRHH';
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
  /** Personas con cédula en puestos o viajes cuyo nombre ya está SIN cédula en la lista: no se crearon, hay que ponerle la cédula a la que ya existe. */
  parecidos?: string[];
}
