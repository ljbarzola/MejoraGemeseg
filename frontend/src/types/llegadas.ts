// Llegada al puesto y Puntualidad (Operaciones, 2026-12-07). La marca se hace hoy desde la app del guardia (`/guardia`).

export type EstadoLlegada = 'A_TIEMPO' | 'TARDE' | 'LLEGO' | 'PENDIENTE' | 'SIN_MARCAR' | 'NO_LLEGO' | 'SIN_HORA';

export const ESTADO_LLEGADA_LABEL: Record<EstadoLlegada, string> = {
  A_TIEMPO: 'Llegó a tiempo',
  TARDE: 'Llegó tarde',
  LLEGO: 'Llegó',
  PENDIENTE: 'Pendiente',
  SIN_MARCAR: 'Tarde · sin marcar',
  NO_LLEGO: 'No llegó',
  SIN_HORA: 'Turno sin hora',
};

export const ESTADO_LLEGADA_COLOR: Record<EstadoLlegada, { bg: string; fg: string }> = {
  A_TIEMPO: { bg: '#c6f6d5', fg: '#276749' },
  LLEGO: { bg: '#c6f6d5', fg: '#276749' },
  TARDE: { bg: '#feebc8', fg: '#c05621' },
  SIN_MARCAR: { bg: '#fed7d7', fg: '#c53030' },
  NO_LLEGO: { bg: '#fed7d7', fg: '#9b2c2c' },
  PENDIENTE: { bg: '#e2e8f0', fg: '#4a5568' },
  SIN_HORA: { bg: '#e2e8f0', fg: '#4a5568' },
};

/** Orden para la tabla: lo que pide atención primero. */
export const ORDEN_ESTADO_LLEGADA: EstadoLlegada[] = ['SIN_MARCAR', 'NO_LLEGO', 'TARDE', 'PENDIENTE', 'SIN_HORA', 'A_TIEMPO', 'LLEGO'];

export interface LlegadaRegistrada {
  id: number;
  marcadaEn: string;
  hora: string;
  latitud: number | null;
  longitud: number | null;
  precisionM: number | null;
  distanciaM: number | null;
  dentroDelRadio: boolean | null;
  sinUbicacion: boolean;
  motivoSinUbicacion: string | null;
  registradaPorNombre: string;
}

export interface TurnoGuardia {
  puestoId: number;
  puestoNombre: string;
  entidadNombre: string;
  codigo: string;
  codigoNombre: string | null;
  horaInicio: string | null;
  horaFin: string | null;
  estado: EstadoLlegada;
  minutosRespectoEntrada: number | null;
  puedeMarcar: boolean;
  motivoNoPuede: string | null;
  puestoConUbicacion: boolean;
  llegada: LlegadaRegistrada | null;
}

export interface MiTurno {
  fecha: string;
  toleranciaMin: number;
  consentimiento: { version: string; aceptadoAt: string | null };
  guardiaNombre: string | null;
  turnos: TurnoGuardia[];
}

export interface LlegadaMarcada {
  id: number;
  hora: string;
  estado: EstadoLlegada;
  minutosRespectoEntrada: number | null;
  sinUbicacion: boolean;
  distanciaM: number | null;
  dentroDelRadio: boolean | null;
  puestoNombre: string;
}

export interface SugerenciaReemplazoLlegada {
  cedula: string;
  nombre: string;
  puestoNombre: string;
  mismoPuesto: boolean;
  motivo: string;
  aviso: string | null;
}

export interface FilaPuntualidadHoy {
  puestoId: number;
  puestoNombre: string;
  contratoNumero: string;
  entidadNombre: string;
  cedula: string;
  guardiaNombre: string;
  codigo: string;
  horaInicio: string | null;
  horaFin: string | null;
  estado: EstadoLlegada;
  minutosRespectoEntrada: number | null;
  conFalta: boolean;
  puestoConUbicacion: boolean;
  llegada: LlegadaRegistrada | null;
  sugerencias: SugerenciaReemplazoLlegada[];
}

export interface PuntualidadHoy {
  fecha: string;
  toleranciaMin: number;
  /** Cuántos puestos tienen el control de llegada encendido. */
  puestosConControl: number;
  resumen: { turnos: number; aTiempo: number; tarde: number; sinMarcar: number; noLlego: number; pendientes: number; sinUbicacion: number };
  filas: FilaPuntualidadHoy[];
}

export interface FilaPuntualidadGuardia {
  cedula: string;
  guardiaNombre: string;
  puestos: string[];
  turnos: number;
  aTiempo: number;
  tarde: number;
  noLlego: number;
  pendientes: number;
  sinUbicacion: number;
  fueraDelRadio: number;
  retrasoPromedioMin: number | null;
  puntualidad: number | null;
}

export interface PuntualidadResumen {
  desde: string;
  hasta: string;
  toleranciaMin: number;
  filas: FilaPuntualidadGuardia[];
}

export interface PuestoConUbicacion {
  puestoId: number;
  puestoNombre: string;
  contratoNumero: string;
  entidadNombre: string;
  ubicacion: { latitud: number; longitud: number; radioM: number } | null;
  /** Día desde el que el puesto usa el control de llegada, o null si está apagado. */
  controlActivoDesde: string | null;
}
