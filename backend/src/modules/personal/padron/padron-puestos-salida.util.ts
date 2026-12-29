/**
 * Qué entidad y puesto tenía una persona al salir (2026-12-29). Lo usan la salida (`PadronCoreService.registrarSalida`) y el
 * script que completa las salidas antiguas (`scripts/completar-entidad-salidas.ts`): la misma regla en los dos.
 */
export interface PuestoSalida {
  entidad: string;
  contrato: string;
  puesto: string;
}

/** Un periodo en un puesto (historial de puestos o asignación a entidad), con días «AAAA-MM-DD»; `hasta` nulo = abierto. */
export interface PeriodoEnPuesto extends PuestoSalida {
  desde: string;
  hasta: string | null;
}

/** Cuántos días antes de la salida se le pudo quitar el puesto y seguir contando como «el que tenía». */
export const DIAS_MARGEN_SALIDA = 30;

const restarDias = (dia: string, n: number) => new Date(Date.parse(`${dia}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);

/**
 * De los periodos en puestos, los que tenía al salir el día `fecha`: los que seguían abiertos ese día; si ninguno, el que cerró
 * más tarde dentro del margen. Vacío si no hay ninguno que lo sostenga (no se adivina).
 */
export function puestosAlSalir(periodos: PeriodoEnPuesto[], fecha: string): PuestoSalida[] {
  const limite = restarDias(fecha, DIAS_MARGEN_SALIDA);
  const vigentes = periodos.filter((p) => p.desde <= fecha && (p.hasta === null || p.hasta >= limite));
  if (!vigentes.length) return [];
  const alDia = vigentes.filter((p) => p.hasta === null || p.hasta >= fecha);
  const ultimo = vigentes.reduce((max, p) => ((p.hasta ?? '') > max ? (p.hasta as string) : max), '');
  return sinRepetir(alDia.length ? alDia : vigentes.filter((p) => p.hasta === ultimo));
}

export function sinRepetir(lista: PuestoSalida[]): PuestoSalida[] {
  const vistos = new Map<string, PuestoSalida>();
  for (const { entidad, contrato, puesto } of lista) vistos.set(`${entidad}|${contrato}|${puesto}`, { entidad, contrato, puesto });
  return [...vistos.values()];
}
