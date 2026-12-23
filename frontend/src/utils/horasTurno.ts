/**
 * Horas de un código de turno DENTRO de un puesto (2026-12-22): copia del backend (`shared/horas-turno.util.ts`). Los códigos se piensan
 * por duración (D = día, N = noche de un servicio de 24 h) y la hora de entrada es del puesto: un puesto de 8 a 8 da día 08–20 y
 * noche 20–08. Sin turnos con hora en el puesto, queda la hora del código.
 */
interface Horas { nombre?: string; horaInicio?: string | null; horaFin?: string | null }
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const min = (h: string) => { const [a, b] = h.split(':').map(Number); return a * 60 + b; };
const valido = (t: Horas | null | undefined): t is { horaInicio: string; horaFin: string } =>
  !!t && !!t.horaInicio && !!t.horaFin && HORA.test(t.horaInicio) && HORA.test(t.horaFin) && t.horaInicio !== t.horaFin;
const cruza = (t: { horaInicio: string; horaFin: string }) => min(t.horaFin) < min(t.horaInicio);
const duracion = (t: { horaInicio: string; horaFin: string }) => { const d = min(t.horaFin) - min(t.horaInicio); return d > 0 ? d : d + 1440; };

/** Un turno «24 horas» (08:00 a 08:00) se lee como Día 08–20 y Noche 20–08. */
export function turnosConDiaYNoche<T extends Horas>(turnos: T[]): T[] {
  const out: T[] = [];
  for (const t of turnos) {
    const medio = t.horaInicio ? masDoceHoras(t.horaInicio) : null;
    if (t.horaInicio && t.horaInicio === t.horaFin && medio) out.push({ ...t, nombre: 'Día', horaFin: medio }, { ...t, nombre: 'Noche', horaInicio: medio, horaFin: t.horaInicio });
    else out.push(t);
  }
  return out;
}

export function horasEnPuesto(codigo: Horas | null | undefined, turnosPuesto: Horas[] | null | undefined): { horaInicio: string | null; horaFin: string | null } {
  const delCodigo = { horaInicio: codigo?.horaInicio ?? null, horaFin: codigo?.horaFin ?? null };
  if (!valido(codigo)) return delCodigo;
  const turnos = turnosConDiaYNoche(Array.isArray(turnosPuesto) ? turnosPuesto : []).filter(valido);
  if (turnos.length === 0) return delCodigo;
  const mismos = turnos.filter((t) => cruza(t) === cruza(codigo));
  if (mismos.length > 0) {
    const e = [...mismos].sort((a, b) => Math.abs(duracion(a) - duracion(codigo)) - Math.abs(duracion(b) - duracion(codigo)))[0];
    return { horaInicio: e.horaInicio, horaFin: e.horaFin };
  }
  const opuesto = turnos.find((t) => duracion(t) + duracion(codigo) === 1440);
  return opuesto ? { horaInicio: opuesto.horaFin, horaFin: opuesto.horaInicio } : delCodigo;
}

export function conHorasDelPuesto<T extends Horas>(info: T, turnosPuesto: Horas[] | null | undefined): T {
  const h = horasEnPuesto(info, turnosPuesto);
  return { ...info, horaInicio: h.horaInicio, horaFin: h.horaFin };
}

/** Suma 12 horas a una hora «08:00» → «20:00». Null si no es una hora completa. */
export function masDoceHoras(hora: string): string | null {
  if (!HORA.test(hora)) return null;
  const m = (min(hora) + 720) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
