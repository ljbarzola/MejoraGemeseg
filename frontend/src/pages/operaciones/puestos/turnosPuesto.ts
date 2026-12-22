import type { TurnoPuesto } from '../../../types/contratacion-publica';

/** «Día 07:00–19:00 · 2, Noche 19:00–07:00 · 1» (vacío si el puesto no tiene turnos definidos). */
export function textoTurnos(turnos: TurnoPuesto[] | null | undefined): string {
  if (!turnos?.length) return '';
  return turnos
    .map((t) => `${t.nombre}${t.horaInicio && t.horaFin ? ` ${t.horaInicio}–${t.horaFin}` : ''} · ${t.guardias}`)
    .join(', ');
}

/** Turnos de partida según la jornada elegida, para no empezar con la lista vacía. */
export function turnosSugeridos(jornada: string): TurnoPuesto[] {
  if (jornada === '8H') {
    return [
      { nombre: 'Mañana', horaInicio: '06:00', horaFin: '14:00', guardias: 1 },
      { nombre: 'Tarde', horaInicio: '14:00', horaFin: '22:00', guardias: 1 },
      { nombre: 'Noche', horaInicio: '22:00', horaFin: '06:00', guardias: 1 },
    ];
  }
  if (jornada === '24H') return [{ nombre: '24 horas', horaInicio: '07:00', horaFin: '07:00', guardias: 1 }];
  return [
    { nombre: 'Día', horaInicio: '07:00', horaFin: '19:00', guardias: 1 },
    { nombre: 'Noche', horaInicio: '19:00', horaFin: '07:00', guardias: 1 },
  ];
}

/** Horas que dura un turno «07:00 a 19:00» (pasa de medianoche si termina antes de empezar; mismo inicio y fin = 24 h). Null si falta una hora. */
export function horasDeTurno(horaInicio?: string | null, horaFin?: string | null): number | null {
  const m = (h?: string | null) => {
    const r = /^(\d{2}):(\d{2})$/.exec(h ?? '');
    return r ? Number(r[1]) * 60 + Number(r[2]) : null;
  };
  const a = m(horaInicio);
  const b = m(horaFin);
  if (a == null || b == null) return null;
  const min = (b - a + 1440) % 1440;
  return (min === 0 ? 1440 : min) / 60;
}

const HORAS_DE_JORNADA: Record<string, number> = { '8H': 8, '12H': 12, '24H': 24 };

/**
 * Revisa que la jornada, los turnos y la plantilla del puesto se lleven bien entre sí. Solo avisa (no impide guardar): un puesto
 * puede estar corto de gente a propósito mientras se contrata. Devuelve frases cortas, en tono de oficina.
 */
export function revisarCoherenciaPuesto(p: { tipoTurno: string; plantilla: number; turnos: TurnoPuesto[] }): string[] {
  const avisos: string[] = [];
  const horasJornada = HORAS_DE_JORNADA[p.tipoTurno];
  if (horasJornada) {
    for (const t of p.turnos) {
      const h = horasDeTurno(t.horaInicio, t.horaFin);
      if (h != null && h !== horasJornada) {
        avisos.push(`El turno «${t.nombre || 'sin nombre'}» dura ${h} h, pero la jornada del puesto es de ${horasJornada} h. Cambia la jornada o las horas del turno.`);
      }
    }
  }
  const porDia = p.turnos.reduce((n, t) => n + (t.guardias || 0), 0);
  if (porDia > 0 && p.plantilla < porDia) {
    avisos.push(`La plantilla (${p.plantilla}) es menor que los guardias por día (${porDia}): con tan poca gente no se puede cubrir el puesto ni un solo día.`);
  }
  return avisos;
}
