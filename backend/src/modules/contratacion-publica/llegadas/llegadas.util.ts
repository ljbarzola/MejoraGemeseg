// «Llegué al puesto»: reglas fijas (sin BD) para saber si un guardia llegó a tiempo a su turno.
// El turno sale del horario del puesto (celda del día con un código de trabajo y sus horas). El estado
// se CALCULA al consultar, nunca se guarda: así cambiar la tolerancia corrige también lo ya visto.

/** Ecuador es UTC-5 todo el año (sin horario de verano). */
export const OFFSET_ECUADOR_H = 5;
/** Se puede marcar desde 60 min antes de la hora de entrada. */
export const MINUTOS_ANTES_PERMITIDOS = 60;
export const TOLERANCIA_POR_DEFECTO = 15;
/** Sin hora de salida, el turno se da por cerrado 12 h después de la entrada. */
const HORAS_SI_NO_HAY_FIN = 12;

/** Versión del texto del aviso de ubicación (se guarda con cada aceptación). */
export const VERSION_CONSENTIMIENTO = '2026-12-07-borrador';

export type EstadoLlegada =
  | 'A_TIEMPO' // marcó dentro de la tolerancia
  | 'TARDE' // marcó después de la tolerancia
  | 'LLEGO' // marcó, pero el turno no tiene hora de entrada para comparar
  | 'PENDIENTE' // aún no pasa la tolerancia
  | 'SIN_MARCAR' // pasó la tolerancia y el turno sigue abierto: «Tarde / no llegó»
  | 'NO_LLEGO' // terminó el turno sin marca, o hay una falta «No llegó» registrada
  | 'SIN_HORA'; // el código de turno no tiene hora de entrada: no se puede juzgar

export const ESTADO_LLEGADA_LABEL: Record<EstadoLlegada, string> = {
  A_TIEMPO: 'Llegó a tiempo',
  TARDE: 'Llegó tarde',
  LLEGO: 'Llegó',
  PENDIENTE: 'Pendiente',
  SIN_MARCAR: 'Tarde · sin marcar',
  NO_LLEGO: 'No llegó',
  SIN_HORA: 'Turno sin hora',
};

export const hoyEcuador = (ahora = new Date()) =>
  new Date(ahora.getTime() - OFFSET_ECUADOR_H * 3600000).toISOString().slice(0, 10);

/** «07:30» → minutos desde la medianoche; null si no es una hora válida. */
export function minutosDe(hhmm: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** Instante UTC de una hora local de Ecuador en un día (AAAA-MM-DD). */
export function instanteEcuador(fecha: string, minutos: number): Date {
  const [a, m, d] = fecha.split('-').map(Number);
  return new Date(Date.UTC(a, m - 1, d, OFFSET_ECUADOR_H, 0) + minutos * 60000);
}

export interface VentanaTurno {
  /** Desde cuándo se puede marcar. */
  abre: Date;
  /** Hora de entrada. */
  inicio: Date;
  /** Fin del turno (si la salida es menor que la entrada, cruza la medianoche). */
  cierra: Date;
}

export function ventanaDelTurno(fecha: string, horaInicio: string | null, horaFin: string | null): VentanaTurno | null {
  const ini = minutosDe(horaInicio);
  if (ini == null) return null;
  const inicio = instanteEcuador(fecha, ini);
  const fin = minutosDe(horaFin);
  let cierra: Date;
  if (fin == null) cierra = new Date(inicio.getTime() + HORAS_SI_NO_HAY_FIN * 3600000);
  else cierra = instanteEcuador(fecha, fin <= ini ? fin + 24 * 60 : fin);
  return { abre: new Date(inicio.getTime() - MINUTOS_ANTES_PERMITIDOS * 60000), inicio, cierra };
}

export interface EntradaEstado {
  fecha: string;
  horaInicio: string | null;
  horaFin: string | null;
  marcadaEn: Date | null;
  /** Hay una falta «No llegó» registrada (no anulada) para ese guardia ese día. */
  conFalta: boolean;
  toleranciaMin: number;
  ahora: Date;
}

export interface SalidaEstado {
  estado: EstadoLlegada;
  /** Minutos tarde respecto a la hora de entrada (solo si marcó; negativo = antes). */
  minutosRespectoEntrada: number | null;
}

export function estadoDeLlegada(e: EntradaEstado): SalidaEstado {
  const v = ventanaDelTurno(e.fecha, e.horaInicio, e.horaFin);
  if (e.marcadaEn) {
    if (!v) return { estado: 'LLEGO', minutosRespectoEntrada: null };
    const min = Math.round((e.marcadaEn.getTime() - v.inicio.getTime()) / 60000);
    return { estado: min <= e.toleranciaMin ? 'A_TIEMPO' : 'TARDE', minutosRespectoEntrada: min };
  }
  if (e.conFalta) return { estado: 'NO_LLEGO', minutosRespectoEntrada: null };
  if (!v) return { estado: 'SIN_HORA', minutosRespectoEntrada: null };
  const limite = v.inicio.getTime() + e.toleranciaMin * 60000;
  if (e.ahora.getTime() <= limite) return { estado: 'PENDIENTE', minutosRespectoEntrada: null };
  if (e.ahora.getTime() < v.cierra.getTime()) return { estado: 'SIN_MARCAR', minutosRespectoEntrada: null };
  return { estado: 'NO_LLEGO', minutosRespectoEntrada: null };
}

/** ¿Se puede marcar ahora? Devuelve null si sí, o el motivo en palabras si no. */
export function motivoNoPuedeMarcar(fecha: string, horaInicio: string | null, horaFin: string | null, ahora: Date): string | null {
  const v = ventanaDelTurno(fecha, horaInicio, horaFin);
  // Sin hora de entrada, se deja marcar todo el día del turno (no hay con qué comparar).
  if (!v) return hoyEcuador(ahora) === fecha ? null : 'Este turno no es de hoy.';
  if (ahora < v.abre) {
    const h = horaInicio ?? '';
    return `Todavía no empieza tu turno. Podrás marcar desde una hora antes de las ${h}.`;
  }
  if (ahora >= v.cierra) return 'Tu turno ya terminó. Si llegaste, avisa a tu supervisor.';
  return null;
}

/** Distancia en metros entre dos puntos (fórmula de haversine). */
export function distanciaMetros(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6_371_000;
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLon = rad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

/** Días AAAA-MM-DD de un rango (ambos incluidos). */
export function diasDelRango(desde: string, hasta: string): string[] {
  const out: string[] = [];
  const [a1, m1, d1] = desde.split('-').map(Number);
  const [a2, m2, d2] = hasta.split('-').map(Number);
  let t = Date.UTC(a1, m1 - 1, d1);
  const fin = Date.UTC(a2, m2 - 1, d2);
  while (t <= fin && out.length < 400) {
    out.push(new Date(t).toISOString().slice(0, 10));
    t += 86_400_000;
  }
  return out;
}
