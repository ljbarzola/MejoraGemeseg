// Cálculos de la pantalla de Monitoreo de Custodias (Fase C): estado de cada viaje, cuenta regresiva y «hace N min».
// Todos reciben la hora «de ahora» ya corregida con la del servidor (ver `ahoraServidor` en monitoreo.store.ts).

import type { ViajeMonitoreo } from '../types/custodiaSeguimiento';

export type EstadoMarcacion = 'AL_DIA' | 'ATRASADO' | 'ALARMA';

export const ETIQUETA_ESTADO_MARCACION: Record<EstadoMarcacion, string> = {
  AL_DIA: 'Al día',
  ATRASADO: 'Atrasado',
  ALARMA: 'Alarma',
};

export const COLOR_ESTADO_MARCACION: Record<EstadoMarcacion, { color: string; fondo: string }> = {
  AL_DIA: { color: '#276749', fondo: '#c6f6d5' },
  ATRASADO: { color: '#9c4221', fondo: '#feebc8' },
  ALARMA: { color: '#ffffff', fondo: '#c53030' },
};

/**
 * Cómo va un viaje con su marcación: «al día» antes de la hora, «atrasado» pasada la hora (dentro de la tolerancia) y
 * «alarma» pasada la tolerancia. Se calcula con la hora del servidor para que no dependa del reloj de la oficina.
 */
export function estadoDeMarcacion(v: ViajeMonitoreo, ahoraMs: number): { estado: EstadoMarcacion; segundos: number | null } {
  const proxima = v.proximaMarcacionEn ? Date.parse(v.proximaMarcacionEn) : NaN;
  if (Number.isNaN(proxima)) {
    return { estado: v.alarmada ? 'ALARMA' : v.atrasado ? 'ATRASADO' : 'AL_DIA', segundos: v.segundosParaProxima };
  }
  const segundos = Math.round((proxima - ahoraMs) / 1000);
  if (segundos >= 0) return { estado: 'AL_DIA', segundos };
  return { estado: segundos < -(v.toleranciaMin * 60) ? 'ALARMA' : 'ATRASADO', segundos };
}

/** 07:05 o 1:07:05 (con horas si pasa de una). */
export function minutosSegundos(totalSegundos: number): string {
  const s = Math.abs(Math.trunc(totalSegundos));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const dos = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${dos(m)}:${dos(r)}` : `${dos(m)}:${dos(r)}`;
}

/** Minutos en palabras de oficina: «45 min», «1 h 05 min», «11 h», «2 d». Nunca «667 min». */
export function duracionCorta(minutos: number): string {
  const min = Math.max(0, Math.round(minutos));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 3) return m ? `${h} h ${String(m).padStart(2, '0')} min` : `${h} h`;
  if (h < 24) return `${h} h`;
  return `${Math.floor(h / 24)} d`;
}

/** «hace 3 min», «hace 1 h 05 min», «hace 11 h». */
export function haceTexto(desdeMs: number, ahoraMs: number): string {
  const seg = Math.max(0, Math.round((ahoraMs - desdeMs) / 1000));
  if (seg < 45) return 'hace unos segundos';
  return `hace ${duracionCorta(Math.round(seg / 60))}`;
}

export function haceDeIso(iso: string | null | undefined, ahoraMs: number): string {
  if (!iso) return '—';
  const t = Date.parse(iso);
  return Number.isNaN(t) ? '—' : haceTexto(t, ahoraMs);
}

/** Estado del permiso de ubicación del celular, en palabras; null si todo va bien. */
export function avisoPermiso(permiso: ViajeMonitoreo['permisoUbicacion']): string | null {
  if (permiso === 'denied') return 'Ubicación bloqueada en el celular';
  if (permiso === 'prompt') return 'El celular aún no dio permiso de ubicación';
  return null;
}
