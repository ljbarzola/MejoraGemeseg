/**
 * PUESTO y HORARIO del contrato de trabajo se llenan solos (2026-12-14). Antes salían de dos casillas de la ficha
 * («Puesto formal» y «Horario», ya quitadas): ahora el puesto sale del cargo y el horario, del turno del puesto asignado.
 * Si no se puede deducir, queda vacío y la pantalla de generar contrato lo pide, como cualquier otro dato faltante.
 */
const PUESTO_POR_CARGO: Record<string, string> = {
  guardia: 'Guardia de seguridad',
  supervisor: 'Supervisor de seguridad',
};

const HORARIO_POR_TURNO: Record<string, string> = {
  '8H': 'turnos rotativos de 8 horas',
  '12H': 'turnos rotativos de 12 horas',
  '24H': 'turnos rotativos de 24 horas',
};

function sinTildes(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
}

/** «Guardia» → «Guardia de seguridad», «Supervisor» → «Supervisor de seguridad»; otro cargo: null. */
export function puestoDesdeCargo(cargo: string | null | undefined): string | null {
  return PUESTO_POR_CARGO[sinTildes(cargo ?? '')] ?? null;
}

/** «12H» → «turnos rotativos de 12 horas», «8H» → «… de 8 horas»; otro valor: null. */
export function horarioDesdeTurno(tipoTurno: string | null | undefined): string | null {
  return HORARIO_POR_TURNO[(tipoTurno ?? '').trim().toUpperCase()] ?? null;
}

/** Lo deducido manda; el texto viejo de la ficha (si lo hay) es el respaldo; si no hay nada, vacío. */
export function puestoYHorarioDelContrato(
  cargo: string | null | undefined,
  tipoTurno: string | null | undefined,
  textoViejo: { puesto?: string | null; horario?: string | null },
): { puesto: string; horario: string } {
  return {
    puesto: puestoDesdeCargo(cargo) ?? (textoViejo.puesto ?? '').trim(),
    horario: horarioDesdeTurno(tipoTurno) ?? (textoViejo.horario ?? '').trim(),
  };
}
