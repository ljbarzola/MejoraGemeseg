import { api } from './auth.service';
import { diaEcuador } from '../utils/rangoFechas';
import type { Historico, Reportes } from '../types/central-reportes';

export const getHistorico = (desde: string, hasta: string, texto?: string) =>
  api.get('/central/historico', { params: { desde, hasta, texto: texto || undefined } }).then((r) => r.data as Historico);
export const getReportes = (desde: string, hasta: string) =>
  api.get('/central/reportes', { params: { desde, hasta } }).then((r) => r.data as Reportes);

export type ModoPeriodo = '7' | '30' | '90' | 'fechas';
export interface PeriodoElegido { modo: ModoPeriodo; desde: string; hasta: string }

const DIA_MS = 86_400_000;
export const MAX_DIAS_PERIODO = 92;

/** Los últimos N días de Ecuador, contando hoy. */
export function ultimosDias(modo: Exclude<ModoPeriodo, 'fechas'>): PeriodoElegido {
  const hasta = diaEcuador();
  const desde = new Date(Date.parse(hasta) - (Number(modo) - 1) * DIA_MS).toISOString().slice(0, 10);
  return { modo, desde, hasta };
}

/** Por qué no se puede consultar ese periodo ('' = está bien). El servidor aplica lo mismo. */
export function problemaDePeriodo({ desde, hasta }: PeriodoElegido): string {
  if (!desde || !hasta) return 'Elige las dos fechas.';
  if (desde > hasta) return 'La fecha «Desde» no puede ser posterior a «Hasta».';
  if ((Date.parse(hasta) - Date.parse(desde)) / DIA_MS + 1 > MAX_DIAS_PERIODO) {
    return `Elige un periodo de ${MAX_DIAS_PERIODO} días como máximo.`;
  }
  return '';
}
