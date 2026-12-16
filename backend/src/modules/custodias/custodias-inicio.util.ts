// Reglas puras del inicio de custodia y de la alerta «Custodia sin iniciar» (Fase 2, 2026-12-15). Sin base de datos.

export const SIN_INICIAR_MIN_DEFECTO = 10;
export const POR_SALIR_MIN_DEFECTO = 30;
/** Pasadas estas horas de la hora programada, un viaje sin iniciar deja de avisar (es un viaje viejo, no una urgencia). */
export const VENTANA_SIN_INICIAR_HORAS = 12;

export const enteroEn = (v: unknown, min: number, max: number): number | null => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

/**
 * Clave de la alerta «sin iniciar»: `<hora programada en segundos>:<n>`, con n = cuántos periodos de `cadaMin` minutos
 * pasaron desde la hora programada. Null mientras no pasó el primero (programada + N min) o si ya pasó la ventana.
 * Una alerta nueva por periodo => «se repite cada N minutos»; la clave evita duplicarla si dos lecturas coinciden.
 */
export function claveSinIniciar(programada: Date, ahora: Date, cadaMin: number): string | null {
  const transcurridoMs = ahora.getTime() - programada.getTime();
  if (transcurridoMs > VENTANA_SIN_INICIAR_HORAS * 3_600_000) return null;
  const n = Math.floor(transcurridoMs / (cadaMin * 60_000));
  if (n < 1) return null;
  return `${Math.floor(programada.getTime() / 1000)}:${n}`;
}

/** Hora real a guardar cuando el viaje arranca solo con la primera foto: nunca antes de la programada ni en el futuro. */
export function horaInicioPorFoto(programada: Date, tomadaEn: Date, ahora: Date): Date {
  const t = Math.min(Math.max(tomadaEn.getTime(), programada.getTime()), ahora.getTime());
  return new Date(t);
}

/** Espera = salida real menos hora programada, en horas con dos decimales; null si falta alguna o no hubo retraso. */
export function esperaCalculadaHoras(programada: Date | null, salidaReal: Date | null): number | null {
  if (!programada || !salidaReal) return null;
  const ms = salidaReal.getTime() - programada.getTime();
  if (ms <= 0) return null;
  return Math.round((ms / 3_600_000) * 100) / 100;
}
