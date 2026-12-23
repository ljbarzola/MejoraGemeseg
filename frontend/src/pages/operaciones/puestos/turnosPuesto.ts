import type { TurnoPuesto } from '../../../types/contratacion-publica';
import { masDoceHoras, turnosConDiaYNoche } from '../../../utils/horasTurno';

/** «Día 07:00–19:00 · 2, Noche 19:00–07:00 · 1» (vacío si el puesto no tiene turnos definidos). */
export function textoTurnos(turnos: TurnoPuesto[] | null | undefined): string {
  if (!turnos?.length) return '';
  return turnosConDiaYNoche(turnos)
    .map((t) => `${t.nombre}${t.horaInicio && t.horaFin ? ` ${t.horaInicio}–${t.horaFin}` : ''} · ${t.guardias}`)
    .join(', ');
}

/** Turnos de partida según la jornada elegida, para no empezar con la lista vacía. */
export function turnosSugeridos(jornada: string, inicio = '07:00'): TurnoPuesto[] {
  if (jornada === '8H') {
    return [
      { nombre: 'Mañana', horaInicio: '06:00', horaFin: '14:00', guardias: 1 },
      { nombre: 'Tarde', horaInicio: '14:00', horaFin: '22:00', guardias: 1 },
      { nombre: 'Noche', horaInicio: '22:00', horaFin: '06:00', guardias: 1 },
    ];
  }
  // 12 h: un solo turno de 12 h (el puesto atiende medio día; si además hace falta la noche, se agrega el turno). 24 h: Día y Noche de 12 h,
  // desde la hora de entrada que escriba la persona (un puesto de 24 h se cubre con D y N).
  const fin = masDoceHoras(inicio) ?? '19:00';
  const ini = masDoceHoras(inicio) ? inicio : '07:00';
  if (jornada === '12H') return [{ nombre: 'Día', horaInicio: ini, horaFin: fin, guardias: 1 }];
  return [
    { nombre: 'Día', horaInicio: ini, horaFin: fin, guardias: 1 },
    { nombre: 'Noche', horaInicio: fin, horaFin: ini, guardias: 1 },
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
  if (p.tipoTurno === '24H') {
    // Un puesto de 24 h no tiene un turno de 24 h: se cubre con Día y Noche. Lo que importa es que entre los dos sumen las 24 horas.
    const duraciones = p.turnos.map((t) => horasDeTurno(t.horaInicio, t.horaFin));
    if (p.turnos.length > 0 && duraciones.every((d) => d != null)) {
      const suma = duraciones.reduce<number>((n, d) => n + (d ?? 0), 0);
      if (suma !== 24) avisos.push(`Un puesto de 24 horas se cubre con dos turnos, Día y Noche, cada uno con sus horas. Los turnos suman ${suma} h; deben sumar 24.`);
    }
  } else if (horasJornada) {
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
