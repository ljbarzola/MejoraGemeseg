// Cronograma de supervisión y registro de visitas (Operaciones, 2026-11-10).

export type EstadoDiaSupervision = 'CUMPLIDA' | 'PENDIENTE' | 'SIN_VISITA' | 'EXTRA' | null;
export type GuardiaPresente = 'SI' | 'NO' | 'NO_APLICA';
export type ModoRelleno = 'TODOS' | 'LUN_VIE' | 'FIN_SEMANA' | 'NINGUNO';

export const JORNADAS_SUPERVISION = ['DIURNA', 'NOCTURNA', 'DIURNA/NOCTURNA'] as const;

export interface ResumenCumplimiento {
  planificadas: number;
  cumplidas: number;
  sinVisita: number;
  pendientes: number;
  extras: number;
  /** % de las planeadas que ya pasaron y se cumplieron; null si todavía no pasó ninguna. */
  cumplimiento: number | null;
}

export interface PuntoCronograma {
  id: number;
  puestoId: number;
  /** Persona del padrón que supervisa el punto (null en cronogramas viejos o con usuario/nombre escrito). */
  supervisorGuardiaId: number | null;
  /** Días planeados en que esa persona también tiene un turno en Horarios (aviso, no bloquea). */
  conflictos: Record<string, string>;
  puestoNombre: string;
  supervisorUserId: number | null;
  supervisorNombre: string | null;
  jornada: string;
  planificados: string[];
  visitasPorDia: Record<string, number>;
  estados: Record<string, EstadoDiaSupervision>;
  resumen: ResumenCumplimiento;
}

export interface Cronograma {
  id: number;
  contratoId: number;
  contratoNumero: string;
  entidadNombre: string;
  administradorNombre: string | null;
  administradorCargo: string | null;
  fechaInicio: string;
  fechaFin: string;
  hoy: string;
  dias: string[];
  puntos: PuntoCronograma[];
  conflictos: { supervisorNombre: string; fecha: string; detalle: string }[];
  resumen: ResumenCumplimiento;
}

export interface CronogramaResumen {
  id: number;
  contratoId: number;
  contratoNumero: string;
  entidadNombre: string;
  fechaInicio: string;
  fechaFin: string;
  puntos: number;
  sinSupervisor: number;
}

export interface CandidatoSupervisor {
  id: number;
  nombre: string;
}

export interface VisitaSupervision {
  id: number;
  contratoId: number;
  puestoId: number;
  puestoNombre: string;
  fecha: string;
  hora: string;
  supervisorUserId: number;
  supervisorNombre: string;
  guardiaPresente: GuardiaPresente;
  observacion: string | null;
  conFoto: boolean;
  createdAt: string;
  ubicacion: EstadoUbicacion;
  distanciaM: number | null;
  radioM: number | null;
  lat: number | null;
  lng: number | null;
}

export interface MiPuntoHoy {
  /** null = puesto fijo que todavía no está en ningún cronograma. */
  puntoId: number | null;
  cronogramaId: number | null;
  fijo: boolean;
  puestoId: number;
  puestoNombre: string;
  contratoId: number;
  contratoNumero: string;
  entidadNombre: string;
  jornada: string;
  planificadaHoy: boolean;
  visitasHoy: { id: number; hora: string; guardiaPresente: GuardiaPresente; supervisorNombre: string; ubicacion: EstadoUbicacion; distanciaM: number | null }[];
  /** Días planeados de los últimos 3 sin visita: todavía se pueden registrar. */
  diasSinVisita: string[];
}

export interface MisVisitasHoy {
  fecha: string;
  supervisor: { id: number; nombre: string } | null;
  puntos: MiPuntoHoy[];
}

export interface SinVisita {
  fecha: string;
  ventanaDias: number;
  puntos: {
    cronogramaId: number;
    contratoNumero: string;
    entidadNombre: string;
    puestoId: number;
    puestoNombre: string;
    supervisorNombre: string | null;
    dias: string[];
  }[];
}

// ---------------------------------------------------------------- Supervisores, puestos fijos, ubicación y camioneta (2026-12-15)

export type TipoNegocio = 'PUBLICA' | 'PRIVADA';
export type EstadoUbicacion = 'DENTRO' | 'FUERA' | 'SIN_REFERENCIA' | 'SIN_UBICACION';

export interface SupervisorFila {
  id: number;
  nombre: string;
  cedula: string | null;
  provincia: string | null;
  ciudad: string | null;
  userId: number | null;
  usuarioNombre: string | null;
  tieneUsuario: boolean;
  puestos: number;
  /** false = guardia elegido como supervisor de algún puesto. */
  esSupervisor: boolean;
  publicos: number;
  privados: number;
  turnosEnHorarios: number;
}

export interface ListaSupervisores {
  supervisores: SupervisorFila[];
  puestosSinSupervisor: number;
}

export interface PuestoFijo {
  puestoId: number;
  puesto: string;
  contratoId: number;
  contrato: string;
  entidadId: number;
  entidad: string;
  tipo: TipoNegocio;
  provincia: string;
  conUbicacion: boolean;
  asignados: { guardiaId: number; nombre: string }[];
  /** Nombres que trae el Excel y todavía no se enlazan a ninguna persona. */
  sinEnlazar: string[];
}

export interface DetalleSupervisor {
  id: number;
  nombre: string;
  cedula: string | null;
  provincia: string | null;
  ciudad: string | null;
  userId: number | null;
  usuarioNombre: string | null;
  puestosFijos: (PuestoFijo & { ultimaVisita: string | null })[];
}

/** Persona del padrón de seguridad que se puede elegir como supervisor. */
export interface PersonaSupervisor {
  id: number;
  nombre: string;
  cedula: string | null;
  provincia: string | null;
  userId: number | null;
  esSupervisor: boolean;
}

export interface UsuarioEnlazable {
  id: number;
  nombre: string;
  correo: string;
  enlazado: boolean;
}

export interface YoSupervision {
  supervisor: { id: number; nombre: string } | null;
  puedeEscribir: boolean;
  puedeRegistrar: boolean;
}

export interface ConfigSupervision {
  radioM: number;
  diasSinVisita: number;
  avisosActivos: boolean;
  radioPorDefecto: number;
  radioMin: number;
  radioMax: number;
  diasMin: number;
  diasMax: number;
}

export interface PuestoSinVisita {
  puestoId: number;
  puesto: string;
  contrato: string;
  entidad: string;
  supervisor: string | null;
  ultimaVisita: string | null;
  diasSin: number | null;
}

export interface DiaSinVisita {
  puestoId: number;
  puesto: string;
  contrato: string | null;
  entidad: string | null;
  fecha: string;
  supervisor: string | null;
}

export interface CumplimientoSupervision {
  desde: string;
  hasta: string;
  /** Visitas planeadas para hoy que todavía no se hacen: no cuentan como falta hasta que termine el día. */
  pendientesHoy?: number;
  dias: number;
  total: { planificadas: number; cumplidas: number; sinVisita: number; cumplimiento: number | null };
  /** El periodo anterior del mismo largo (para «▲ x pts»). */
  anterior: { planificadas: number; cumplidas: number; cumplimiento: number | null };
  porSupervisor: {
    clave: string;
    nombre: string;
    guardiaId: number | null;
    planificadas: number;
    cumplidas: number;
    sinVisita: number;
    /** Días cumplidos con la visita registrada fuera del puesto. */
    fuera: number;
    puestos: number;
    cumplimiento: number | null;
    /** Los puestos con más días planeados sin visita (hasta 5). */
    faltas: { puesto: string; dias: number }[];
  }[];
  /** Cumplimiento dentro del periodo: por día (hasta 14 días), semana (hasta 92) o mes. */
  serie: { unidad: 'dia' | 'semana' | 'mes'; puntos: { inicio: string; fin: string; planificadas: number; cumplidas: number; cumplimiento: number | null }[] };
  visitas: { total: number; ubicaciones: Record<EstadoUbicacion, number>; quienes: Record<EstadoUbicacion, { nombre: string; n: number }[]> };
  /** Días planeados del periodo que quedaron sin visita. */
  faltantes: DiaSinVisita[];
  puestosSinVisita: { dias: number; avisosActivos: boolean; total: number; lista: PuestoSinVisita[] };
}

export interface PropuestaCronograma {
  puestos: number;
  conSupervisorFijo: number;
  supervisores: { nombre: string; puestos: number }[];
}

export interface Ubicacion {
  lat: number;
  lng: number;
}

export interface Recorrido {
  id: number;
  supervisorUserId: number;
  supervisorNombre: string;
  vehiculo: string | null;
  fecha: string;
  abierto: boolean;
  salida: { hora: string; km: number; ubicacion: Ubicacion | null; conFoto: boolean };
  llegada: { fecha: string; hora: string; km: number | null; ubicacion: Ubicacion | null; conFoto: boolean } | null;
  kmRecorridos: number | null;
  usoIndebido: boolean;
  usoIndebidoNota: string | null;
  usoIndebidoPor: string | null;
}

export interface MiCamioneta {
  puedeRegistrar: boolean;
  abierto: Recorrido | null;
  hoy: Recorrido[];
  ultimoKm: number | null;
}

export interface RecorridosDelDia {
  fecha: string;
  verTodos: boolean;
  recorridos: Recorrido[];
}
