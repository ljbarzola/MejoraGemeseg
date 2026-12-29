// Bitácoras de guardianía (Contratación Pública → Bitácoras). Ver
// backend/src/modules/contratacion-publica/bitacoras/.

export type ResultadoBitacora = 'SIN_REVISAR' | 'CONFORME' | 'A_REVISAR' | 'CON_ERRORES' | 'SIN_COMPARAR';
export type Severidad = 'ALTA' | 'MEDIA' | 'BAJA';
export type EstadoHallazgo = 'ABIERTO' | 'RESUELTO' | 'DESCARTADO';
export type EstadoLectura = 'LEIDA' | 'SIN_LECTURA' | 'ERROR';
/** APP = la armó sola la app del guardia con lo que registraron (sin foto, `subidoPorNombre = 'App del guardia'`). */
export type OrigenLectura = 'IA' | 'IA_CORREGIDA' | 'MANUAL' | 'APP';

export type CategoriaNovedad =
  | 'SIN_NOVEDAD'
  | 'ACCESO'
  | 'VEHICULOS'
  | 'RONDA'
  | 'ENTREGA_TURNO'
  | 'EQUIPOS'
  | 'INCIDENTE'
  | 'OTRO';

export interface BitacoraResumen {
  id: number;
  puestoId: number;
  puestoNombre: string;
  contratoId: number;
  contratoNumero: string;
  entidadId: number;
  entidadNombre: string;
  subidoPorNombre: string;
  archivoKey: string | null;
  archivoNombre: string | null;
  origenLectura: OrigenLectura;
  estadoLectura: EstadoLectura;
  mensajeLectura: string | null;
  fechaDesde: string | null;
  fechaHasta: string | null;
  resultado: ResultadoBitacora;
  createdAt: string;
  lineas: number;
  novedades: number;
  hallazgosAbiertos: number;
  hallazgosAltos: number;
}

export interface ListaBitacoras {
  total: number;
  page: number;
  pageSize: number;
  items: BitacoraResumen[];
}

export interface RegistroBitacora {
  id?: number;
  fecha: string;
  guardiaLeido: string;
  cedula: string | null;
  guardiaNombre: string | null;
  coincidencia: number | null;
  horaEntrada: string | null;
  horaSalida: string | null;
  legible: boolean;
}

export interface NovedadBitacora {
  id?: number;
  fecha: string;
  hora: string | null;
  guardiaLeido: string | null;
  texto: string;
  categoria: CategoriaNovedad;
  gravedad: Severidad;
}

/** De quién es un artículo de la dotación (lo decide el agente y la persona lo corrige). */
export type AmbitoDotacion = 'GEMESEG' | 'CLIENTE' | 'SIN_DATO';

export interface DotacionBitacora {
  id?: number;
  ambito: AmbitoDotacion;
  articulo: string;
  cantidad: number | null;
  detalle: string | null;
  /** Solo en el detalle: si el puesto ya tiene registrado el artículo o la hoja lo trae por primera vez. */
  estado?: 'CONOCIDO' | 'NUEVO';
}

/** Un artículo ya clasificado en la lista del puesto (de Gemeseg o del cliente o la entidad). */
export interface DotacionDelPuesto {
  id: number;
  ambito: AmbitoDotacion;
  articulo: string;
  cantidad: number | null;
  detalle: string | null;
}

/** Lo que Inventario tiene asignado a un puesto (lo que Gemeseg manda). */
export interface DotacionInventarioPuesto {
  armas: number;
  chalecos: number;
  equipo: { articulo: string; cantidad: number }[];
}

/** Una fila de la dotación de un puesto (lo del cliente o la entidad y lo de Gemeseg que no está en Inventario). */
export interface FilaDotacionPuesto {
  id: number;
  ambito: 'GEMESEG' | 'CLIENTE';
  articulo: string;
  cantidad: number | null;
}

/** La dotación de un puesto para cargarla a mano: lo de Inventario (solo lectura) y la lista editable. */
export interface DotacionDelPuestoCargada {
  puestoId: number;
  puestoNombre: string;
  contratoNumero: string;
  entidadNombre: string;
  inventario: DotacionInventarioPuesto | null;
  filas: FilaDotacionPuesto[];
}

/** Los datos que llevará impresa la hoja en blanco de un puesto, para revisarlos antes de imprimir. */
export interface DatosHojaEnBlanco {
  tipo: 'PUBLICA' | 'ESTANDAR';
  entidadNombre: string;
  contratoNumero: string;
  puestoNombre: string;
  dotacionBase: { ambito: string; articulo: string; cantidad: number | null }[];
}

export interface HallazgoBitacora {
  id: number;
  /** Para «Guardia que no aparece»: `GUARDIA_AUSENTE|fecha|cedula`. */
  clave?: string;
  fecha: string | null;
  tipo: string;
  severidad: Severidad;
  mensaje: string;
  estado: EstadoHallazgo;
  nota: string | null;
  resueltoPorNombre: string | null;
  resueltoAt: string | null;
}

export interface EsperadoDelDia {
  cedula: string;
  nombre: string;
  codigo: string;
  codigoNombre: string | null;
  descanso: boolean;
  horaInicio: string | null;
  horaFin: string | null;
}

export interface EstadoAgenteBitacoras {
  nombre: string;
  activo: boolean;
  iaConfigurada: boolean;
}

/** Quién podría cubrir una falta (el sistema solo sugiere; quién cubre lo decide una persona). */
export interface SugerenciaReemplazo {
  cedula: string;
  nombre: string;
  puestoNombre: string;
  mismoPuesto: boolean;
  motivo: string;
  aviso: string | null;
}

export interface BitacoraDetalle extends Omit<BitacoraResumen, 'lineas' | 'novedades' | 'hallazgosAbiertos' | 'hallazgosAltos'> {
  companyId: number;
  puestoLeido: string | null;
  observaciones: string | null;
  /** Cambio de turno como lo escribe la hoja. */
  guardiaSaliente?: string | null;
  guardiaEntrante?: string | null;
  /** Dotación del puesto que declara la hoja (contratos públicos). */
  dotacion?: DotacionBitacora[];
  /** PUBLICA | PRIVADA; en las públicas se lee y se muestra la dotación. */
  entidadTipo?: string | null;
  /** Lo ya clasificado en la lista del puesto (se puede quitar) y lo que Inventario tiene asignado (solo lectura). */
  dotacionPuesto?: DotacionDelPuesto[];
  dotacionInventario?: DotacionInventarioPuesto | null;
  fechas: string[];
  revisadaAt: string | null;
  registros: (RegistroBitacora & { fecha: string })[];
  novedades: (NovedadBitacora & { fecha: string })[];
  hallazgos: HallazgoBitacora[];
  /** Por id de hallazgo «le tocaba trabajar y no aparece»: guardias libres ese día. */
  sugerenciasReemplazo?: Record<number, SugerenciaReemplazo[]>;
  /** Faltas registradas con «No llegó» en este puesto durante los días de la hoja. */
  ausencias?: Omit<AusenciaRegistrada, 'puestoId' | 'puestoNombre' | 'nota'>[];
  puestoExiste: boolean;
  /** Lo que decía el horario cada día (YYYY-MM-DD → personas). */
  esperadoPorFecha: Record<string, EsperadoDelDia[]>;
  /** Estado del horario que cubre cada día; un día sin entrada no tiene horario. */
  horarioPorFecha: Record<string, string>;
  categorias: { codigo: CategoriaNovedad; etiqueta: string }[];
  agente: EstadoAgenteBitacoras;
}

export interface OpcionPuestoBitacora {
  contratoId: number;
  numero: string;
  objeto: string;
  entidadId: number;
  entidadNombre: string;
  /** PUBLICA | PRIVADA: decide qué hoja en blanco se ofrece primero. */
  entidadTipo?: string;
  puestos: { id: number; nombre: string }[];
}

export interface LecturaParaGuardar {
  puestoLeido?: string | null;
  fechas?: string[];
  registros: { fecha: string; guardia: string; horaEntrada?: string | null; horaSalida?: string | null; legible?: boolean }[];
  novedades: { fecha?: string | null; hora?: string | null; guardia?: string | null; texto: string; categoria: CategoriaNovedad }[];
  guardiaSaliente?: string | null;
  guardiaEntrante?: string | null;
  /** Sin este campo (contrato privado) el servidor no toca la dotación guardada. */
  dotacion?: { ambito: AmbitoDotacion; articulo: string; cantidad?: number | null; detalle?: string | null }[];
}

export interface ResumenBitacoras {
  desde: string;
  hasta: string;
  totales: {
    bitacoras: number;
    conformes: number;
    aRevisar: number;
    conErrores: number;
    sinComparar: number;
    cumplimiento: number | null;
    novedades: number;
    hallazgosAbiertos: number;
    bitacorasConHallazgos?: number;
    hallazgosAltos: number;
  };
  categorias: { codigo: CategoriaNovedad; etiqueta: string; cantidad: number }[];
  /** Rondas, ingresos de personas, vehículos e ingresos que la hoja anota como sin autorización. */
  actividad?: {
    rondas: number;
    ingresosPersonas: number;
    vehiculos: number;
    ingresosSinAutorizacion: number;
    puestosConIngresosSinAutorizacion: { puestoId: number; puestoNombre: string; entidadNombre: string; cantidad: number }[];
  };
  diasConMasNovedades: { fecha: string; cantidad: number; graves: number }[];
  porDiaSemana: { dia: string; cantidad: number }[];
  puestosConMasNovedades: { puestoId: number; puestoNombre: string; entidadNombre: string; cantidad: number }[];
  hallazgosPorTipo: { tipo: string; cantidad: number }[];
  novedadesGraves: {
    id: number;
    bitacoraId: number;
    fecha: string;
    hora: string | null;
    texto: string;
    categoria: CategoriaNovedad;
    etiqueta: string;
    gravedad: Severidad;
    puestoNombre: string;
    entidadNombre: string;
  }[];
}

export interface FiltrosBitacoras {
  entidadId?: string;
  contratoId?: string;
  puestoId?: string;
  resultado?: string;
  desde?: string;
  hasta?: string;
}

export type EstadoCobertura = 'CUBIERTO' | 'SIN_CUBRIR' | 'SIN_HORARIO' | 'HORARIO_NO_APROBADO';

export type MotivoAusencia = 'NO_AVISO' | 'ENFERMEDAD' | 'PERMISO' | 'OTRO';
export const MOTIVO_AUSENCIA_LABEL: Record<MotivoAusencia, string> = {
  NO_AVISO: 'No avisó',
  ENFERMEDAD: 'Enfermedad',
  PERMISO: 'Permiso',
  OTRO: 'Otro motivo',
};

/** Una falta registrada con «No llegó». */
export interface AusenciaRegistrada {
  id: number;
  contratoId: number;
  puestoId: number;
  puestoNombre: string;
  contratoNumero: string;
  entidadNombre: string;
  fecha: string;
  cedula: string;
  guardiaNombre: string;
  motivo: MotivoAusencia;
  hora: string | null;
  nota: string | null;
  estado: 'POR_CUBRIR' | 'CUBIERTA' | 'ANULADA';
  reemplazoCedula: string | null;
  reemplazoNombre: string | null;
  registradaPorNombre: string;
}

/** La falta de hoy de un guardia, tal como llega en «Hoy en los puestos». */
export interface AusenciaDeGuardia {
  id: number;
  estado: 'POR_CUBRIR' | 'CUBIERTA';
  motivo: MotivoAusencia;
  hora: string | null;
  nota: string | null;
  reemplazoNombre: string | null;
}

export interface GuardiaDelDia {
  cedula: string;
  nombre: string;
  codigo: string;
  horaInicio: string | null;
  horaFin: string | null;
  ausencia: AusenciaDeGuardia | null;
}

export interface PuestoDelDia {
  puestoId: number;
  puestoNombre: string;
  contratoId: number;
  contratoNumero: string;
  entidadNombre: string;
  /** PUBLICA o PRIVADA. */
  entidadTipo: 'PUBLICA' | 'PRIVADA';
  horarioEstado: string | null;
  cobertura: EstadoCobertura;
  minimo: number;
  trabajando: GuardiaDelDia[];
  /** Faltas de hoy sin nadie que las cubra. */
  ausentesSinCubrir: number;
  libres: { cedula: string; nombre: string; codigo: string }[];
  /** Días (YYYY-MM-DD) de la última semana con guardias según el horario y ninguna bitácora subida. */
  bitacorasSinSubir: string[];
}

export interface PuestosDelDia {
  resumen: {
    fecha: string;
    puestos: number;
    sinHorario: number;
    sinCubrir: number;
    faltasSinCubrir: number;
    conBitacorasSinSubir: number;
  };
  puestos: PuestoDelDia[];
}
