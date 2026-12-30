import type { IndicadorEvolucion, PuntoMes, SerieEvolucion, UnidadEvolucion } from '../../services/evolucion.service';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** «nov 26» para 2026-11. */
export const etiquetaMes = (mes: string) => { const [y, m] = mes.split('-').map(Number); return `${MESES[m - 1]} ${String(y).slice(2)}`; };
/** «noviembre 2026» para 2026-11. */
export const etiquetaMesLarga = (mes: string) => { const [y, m] = mes.split('-').map(Number); return `${MESES_LARGOS[m - 1]} ${y}`; };

const entero = (n: number) => Math.round(n).toLocaleString('en-US');

/** Cifra corta para los ejes y las mini-líneas: $12k, 1.2M, 85%. */
export function valorCorto(u: UnidadEvolucion, v: number): string {
  const a = Math.abs(v);
  const num = a >= 1_000_000 ? `${(v / 1_000_000).toFixed(1).replace('.0', '')}M` : a >= 1000 ? `${(v / 1000).toFixed(a >= 10000 ? 0 : 1).replace('.0', '')}k` : u === 'dias' ? String(Math.round(v * 10) / 10) : String(Math.round(v));
  if (u === 'usd') return `${v < 0 ? '−' : ''}$${num.replace('-', '')}`;
  if (u === 'pct') return `${Math.round(v * 10) / 10}%`;
  if (u === 'dias') return `${num} d`;
  return num;
}

/** Cifra completa para el tooltip y las tablas: $12,345, 12,345 kg, 85.3%. */
export function valorCompleto(u: UnidadEvolucion, v: number | null): string {
  if (v === null) return 'Sin dato';
  if (u === 'usd') return `${v < 0 ? '−' : ''}$${Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  if (u === 'kg') return `${entero(v)} kg`;
  if (u === 'pct') return `${Math.round(v * 10) / 10}%`;
  if (u === 'dias') return `${Math.round(v * 10) / 10} ${Math.round(v * 10) === 10 ? 'día' : 'días'}`;
  return entero(v);
}

export interface Variacion { texto: string; sube: boolean | null }

/** «+12%» (o «+3.2 pts» si la unidad ya es un porcentaje). Sin base no hay comparación. */
export function variacion(u: UnidadEvolucion, actual: number | null, base: number | null): Variacion | null {
  if (actual === null || base === null) return null;
  if (u === 'pct') {
    const d = Math.round((actual - base) * 10) / 10;
    return { texto: `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d)} pts`, sube: d === 0 ? null : d > 0 };
  }
  if (base === 0) return actual === 0 ? { texto: '0%', sube: null } : null;
  const p = Math.round(((actual - base) / Math.abs(base)) * 100);
  return { texto: `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p)}%`, sube: p === 0 ? null : p > 0 };
}

/** Serie «Total» (suma de todas) para los gráficos apilados y las mini-líneas de varias series. */
export function serieTotal(d: IndicadorEvolucion): SerieEvolucion {
  const suma = (listas: PuntoMes[][]): PuntoMes[] => listas[0].map((p, i) => {
    const vs = listas.map((l) => l[i].valor);
    return { mes: p.mes, valor: vs.every((v) => v === null) ? null : vs.reduce<number>((s, v) => s + (v ?? 0), 0) };
  });
  return { clave: '*', nombre: 'Total', color: '#12375F', puntos: suma(d.series.map((s) => s.puntos)), anioAnterior: suma(d.series.map((s) => s.anioAnterior)) };
}

/**
 * Posición del último mes COMPLETO. En lo que ocurre dentro del mes (flujo) el mes en curso está a medias y no se
 * compara; en un saldo (stock) el último punto es «hoy» y sí.
 */
export function indiceComparable(d: IndicadorEvolucion, puntos: PuntoMes[]): number {
  const ultimo = puntos.length - 1;
  return d.valor === 'flujo' && puntos[ultimo]?.mes === d.mesActual ? ultimo - 1 : ultimo;
}

/** El último mes (hasta `desde`) que sí tiene dato: en series con huecos (encuestas) se muestra lo último que hubo, no «sin dato». */
export function ultimoConDato(puntos: PuntoMes[], desde: number): number {
  for (let k = desde; k >= 0; k--) if (puntos[k]?.valor !== null && puntos[k]?.valor !== undefined) return k;
  return desde;
}
