// Series mensuales para los gráficos de evolución (2026-12-15). Vive al lado de `ultimosMeses()`
// (viaje-fechas.util.ts) y usa los mismos meses de Ecuador (UTC-5): un indicador cuenta un hecho en el mes
// en que ocurrió en Ecuador, igual que Contabilidad, Facturación y Custodias.
import { esMesValido, mesActualEcuador, ultimosMeses } from './viaje-fechas.util';

export type OrigenPunto = 'FOTO' | 'RECONSTRUIDO';

/** Un punto de una línea: `valor` nulo = mes sin dato (se dibuja como hueco, no como cero). */
export interface PuntoMes {
  mes: string;
  valor: number | null;
  origen?: OrigenPunto;
}

/** Periodos que el selector de los gráficos acepta. */
export const PERIODOS_MESES = [6, 12, 24] as const;

/** `?meses=` → 6, 12 o 24 (cualquier otra cosa vuelve a 12). */
export function normalizarMeses(raw: unknown, porDefecto = 12): number {
  const n = Number(raw);
  return (PERIODOS_MESES as readonly number[]).includes(n) ? n : porDefecto;
}

/** Mismo mes, un año antes (2026-11 → 2025-11). */
export function mesDelAnioAnterior(mes: string): string {
  const [y, m] = mes.split('-').map(Number);
  return `${y - 1}-${String(m).padStart(2, '0')}`;
}

/** Último día (YYYY-MM-DD) de un mes (YYYY-MM). */
export function ultimoDiaDelMes(mes: string): string {
  const [y, m] = mes.split('-').map(Number);
  return `${mes}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}

/** El mes anterior a `mes`. */
export function mesAnterior(mes: string): string {
  return ultimosMeses(mes, 2)[0];
}

/**
 * Los meses que pide un gráfico: los `n` últimos hasta `hasta` (por defecto el mes actual de Ecuador) más los 12
 * anteriores a ellos, para poder dibujar «el mismo mes del año anterior». El más viejo va primero.
 */
export function mesesConAnioAnterior(n: number, hasta: string = mesActualEcuador()): { visibles: string[]; todos: string[] } {
  const todos = ultimosMeses(hasta, n + 12);
  return { visibles: todos.slice(12), todos };
}

type Fila = { mes: string; valor: number | string | null };

/**
 * Convierte las filas que devuelve un SELECT agrupado por mes (`{mes:'2026-11', valor}`) en una serie COMPLETA,
 * un punto por cada mes pedido y en orden. `vacio: 'cero'` (conteos y montos del mes) rellena con 0 los meses sin
 * filas; `'hueco'` (saldos, porcentajes) los deja en null para que el gráfico no invente un cero.
 */
export function serieMensual(filas: Fila[] | Map<string, number>, meses: string[], vacio: 'cero' | 'hueco' = 'cero'): PuntoMes[] {
  const por = new Map<string, number>();
  if (filas instanceof Map) {
    for (const [m, v] of filas) por.set(m, v);
  } else {
    for (const f of filas) {
      if (!esMesValido(f.mes) || f.valor === null || f.valor === undefined) continue;
      const v = Number(f.valor);
      if (Number.isFinite(v)) por.set(f.mes, (por.get(f.mes) ?? 0) + v);
    }
  }
  return meses.map((mes) => ({ mes, valor: por.has(mes) ? por.get(mes)! : vacio === 'cero' ? 0 : null }));
}

/** Variación en % de `actual` frente a `base` (null si no hay base o es cero). Un decimal. */
export function variacionPct(actual: number | null, base: number | null): number | null {
  if (actual === null || base === null || base === 0) return null;
  return Math.round(((actual - base) / Math.abs(base)) * 1000) / 10;
}

/** Redondea a 2 decimales (dinero y promedios). */
export const r2 = (n: number): number => Math.round(n * 100) / 100;

/**
 * Condición SQL para tomar el mes de Ecuador de una marca de tiempo guardada en UTC sin zona
 * (`timestamp` de Prisma): resta 5 horas y corta «YYYY-MM».
 */
export const SQL_MES_ECUADOR = (columna: string): string => `to_char(${columna} - interval '5 hours', 'YYYY-MM')`;
