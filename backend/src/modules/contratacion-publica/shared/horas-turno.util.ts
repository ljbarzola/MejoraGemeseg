/**
 * Horas de un código de turno DENTRO de un puesto (2026-12-22, decisión de Leidy): los códigos se piensan por duración
 * (D = día, N = noche de un servicio de 24 h) y la hora de entrada es del puesto. Un puesto de 8 a 8 da día 08–20 y noche 20–08
 * aunque el código D diga 07–19. Si el puesto no tiene turnos con hora, queda la hora del código, como antes.
 */
export interface HorasTurno {
  nombre?: string;
  horaInicio?: string | null;
  horaFin?: string | null;
}

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const min = (h: string) => {
  const [a, b] = h.split(':').map(Number);
  return a * 60 + b;
};
const valido = (t: HorasTurno | null | undefined): t is { horaInicio: string; horaFin: string } =>
  !!t && !!t.horaInicio && !!t.horaFin && HORA.test(t.horaInicio) && HORA.test(t.horaFin) && t.horaInicio !== t.horaFin;
const cruza = (t: { horaInicio: string; horaFin: string }) => min(t.horaFin) < min(t.horaInicio);
const duracion = (t: { horaInicio: string; horaFin: string }) => {
  const d = min(t.horaFin) - min(t.horaInicio);
  return d > 0 ? d : d + 1440;
};

/** Los turnos de un puesto vienen de un campo Json: se leen sin confiar en su forma. */
export function turnosDeJson(valor: unknown): HorasTurno[] {
  return Array.isArray(valor) ? valor.filter((t): t is HorasTurno => !!t && typeof t === 'object') : [];
}

/**
 * Un puesto de 24 h guardado con UN turno «24 horas» (08:00 a 08:00) se lee como dos turnos de 12 h desde esa hora de entrada: Día 08–20 y
 * Noche 20–08. Así el puesto da las horas de D y N aunque no tenga dos turnos escritos.
 */
export function turnosConDiaYNoche(turnos: HorasTurno[]): HorasTurno[] {
  const out: HorasTurno[] = [];
  for (const t of turnos) {
    if (t.horaInicio && t.horaFin && HORA.test(t.horaInicio) && t.horaInicio === t.horaFin) {
      const medio = `${String(Math.floor(((min(t.horaInicio) + 720) % 1440) / 60)).padStart(2, '0')}:${String((min(t.horaInicio) + 720) % 60).padStart(2, '0')}`;
      out.push({ ...t, nombre: 'Día', horaInicio: t.horaInicio, horaFin: medio }, { ...t, nombre: 'Noche', horaInicio: medio, horaFin: t.horaInicio });
    } else out.push(t);
  }
  return out;
}

export function horasEnPuesto(codigo: HorasTurno | null | undefined, turnosPuesto: unknown): { horaInicio: string | null; horaFin: string | null } {
  const delCodigo = { horaInicio: codigo?.horaInicio ?? null, horaFin: codigo?.horaFin ?? null };
  if (!valido(codigo)) return delCodigo;
  const turnos = turnosConDiaYNoche(turnosDeJson(turnosPuesto)).filter(valido);
  if (turnos.length === 0) return delCodigo;
  // 1) Un turno del puesto de la misma clase (de día o de madrugada) y duración parecida.
  const mismos = turnos.filter((t) => cruza(t) === cruza(codigo));
  if (mismos.length > 0) {
    const elegido = [...mismos].sort((a, b) => Math.abs(duracion(a) - duracion(codigo)) - Math.abs(duracion(b) - duracion(codigo)))[0];
    return { horaInicio: elegido.horaInicio, horaFin: elegido.horaFin };
  }
  // 2) El puesto solo define el otro turno de las 24 h: este es el resto del día (noche = desde que termina el día hasta que empieza).
  const opuesto = turnos.find((t) => duracion(t) + duracion(codigo) === 1440);
  return opuesto ? { horaInicio: opuesto.horaFin, horaFin: opuesto.horaInicio } : delCodigo;
}

/** Copia de la info del código con las horas del puesto. */
export function conHorasDelPuesto<T extends HorasTurno>(info: T, turnosPuesto: unknown): T {
  const h = horasEnPuesto(info, turnosPuesto);
  return { ...info, horaInicio: h.horaInicio, horaFin: h.horaFin };
}

/**
 * Guardias que deben estar trabajando a la vez en un puesto (2026-12-22). Un puesto de 24 h se cubre con DOS turnos, Día y Noche: aunque
 * quedara guardado con un solo turno de 24 h (o sin turnos), pide al menos 2 (uno de día y uno de noche); si no, «en orden» con solo el
 * guardia de día.
 */
export function guardiasRequeridosPuesto(p: { tipoTurno?: string | null; guardiasSimultaneosRequeridos?: number | null }): number {
  const base = Math.max(0, p.guardiasSimultaneosRequeridos ?? 1);
  return p.tipoTurno === '24H' ? Math.max(base, 2) : base;
}
