/** Listado de personal de seguridad de Operaciones y Custodias: el mismo padrón único que mantiene RRHH (desde 2026-12-09). */

export interface GuardiaListado {
  id: number;
  cedula: string | null;
  nombre: string;
  telefono: string | null;
  correo: string | null;
  /** Casilla «Es custodio» de la ficha. */
  esCustodio: boolean;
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
  tiposPuesto?: string[];
  /** Ya tiene PIN para la app del guardia. */
  tienePin: boolean;
  /** Ya tiene PIN para la app de Custodias (el de «Configuración › Custodios con PIN»). */
  tienePinCustodia?: boolean;
}

export interface ResultadoSembrado {
  creados: number;
  yaExistian: number;
  revisados: number;
  /** Personas con cédula en puestos o viajes cuyo nombre ya está SIN cédula en la lista: no se crearon, hay que ponerle la cédula a la que ya existe. */
  parecidos?: string[];
}
