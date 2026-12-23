import { dinero } from '../ventas/dashboard/DashboardBits';
import './resumen.css';

/** Clase de la franja de 6 cifras del Dashboard de Contabilidad (ver resumen.css). */
export const KPIS_SEIS = 'conta-kpis-seis';
/** Lo mismo con 7 cifras (se sumaron los gastos). */
export const KPIS_SIETE = 'conta-kpis-siete';

/**
 * Cifra corta para el centro de una dona (2026-12-07): «$85.40», «$477», «$3.1 mil», «$12 mil», «$1.25 M». El valor
 * entero va en el tooltip (`centroCompleto` de Dona), así que aquí se puede redondear.
 */
export function dineroCorto(v: number): string {
  const signo = v < 0 ? '−' : '';
  const a = Math.abs(v);
  if (a < 100) return dinero(v);
  if (a < 1000) return `${signo}$${Math.round(a)}`;
  const corto = (n: number, dec: number) => n.toLocaleString('en-US', { maximumFractionDigits: dec });
  if (a < 1_000_000) return `${signo}$${corto(a / 1000, a < 10_000 ? 1 : 0)} mil`;
  return `${signo}$${corto(a / 1_000_000, 2)} M`;
}

/** Dólares sin centavos para la leyenda de una dona: «$1,438». */
export const dolaresLeyenda = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
