import { filtroDeFecha, filtroDeValores, type FiltrosColumna } from './columnFilters';

// Enlaces del Dashboard de Contratación Pública hacia las listas (Contratos, Entidades) con los filtros ya puestos (2026-12-16).
// Regla de la dueña: cada cifra del Dashboard lleva a su lista con los mismos filtros. Dos formas, que se combinan:
//  - filtros de columna normales en la URL (?provincia=Guayas&region=COSTA&vigenteEn=2026-11&fin=2027-01&estado=ACTIVO);
//  - las filas exactas que cuenta la cifra (?ids=1,2,3&que=Costa · noviembre 2026), para que la lista cuadre con el número.

const ultimoDia = (mes: string) => `${mes}-${String(new Date(+mes.slice(0, 4), +mes.slice(5, 7), 0).getDate()).padStart(2, '0')}`;
const rangoMes = (mes: string) => filtroDeFecha({ atajo: 'personalizado', desde: `${mes}-01`, hasta: ultimoDia(mes) });
const esMes = (s: string | null): s is string => !!s && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

/** Filtros de columna que pide la URL. Cada lista solo usa los que declara (los demás se ignoran). */
export function filtrosDeEnlace(p: URLSearchParams): FiltrosColumna {
  const f: FiltrosColumna = {};
  const provincia = p.get('provincia');
  if (provincia) f.provincia = filtroDeValores(provincia.split('|'));
  const region = p.get('region');
  if (region) f.region = filtroDeValores(region.split('|'));
  const estado = p.get('estado');
  if (estado) f.estado = filtroDeValores(estado.split('|'));
  const vig = p.get('vigenteEn');
  if (esMes(vig)) f.vigenteEn = rangoMes(vig);
  const fin = p.get('fin');
  if (esMes(fin)) f.fechaFin = rangoMes(fin);
  const ini = p.get('inicio');
  if (esMes(ini)) f.fechaInicio = rangoMes(ini);
  // ?inicio=sin → solo las órdenes sin fechas (franja ámbar del Dashboard, 2026-12-17).
  else if (ini === 'sin') f.fechaInicio = filtroDeFecha({ atajo: '', desde: '', hasta: '', sinFecha: true });
  return f;
}

/** Las filas exactas de una cifra del Dashboard, o null. */
export function idsDeEnlace(p: URLSearchParams): { ids: Set<number>; que: string } | null {
  const crudo = p.get('ids');
  if (!crudo) return null;
  const ids = new Set(crudo.split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0));
  return { ids, que: p.get('que') || `${ids.size} seleccionados` };
}

export interface EnlaceLista {
  ids?: number[];
  /** Qué cuenta la cifra, para el chip («Costa · noviembre 2026»). */
  que?: string;
  /** Mes del Dashboard ('YYYY-MM') con el que Entidades calcula «$ del mes» y «Puestos»; sin él, el mes en curso. */
  mes?: string;
  provincia?: string;
  region?: string;
  vigenteEn?: string;
  fin?: string;
  estado?: string;
  /** 'YYYY-MM' o 'sin' (solo las órdenes sin fechas). */
  inicio?: string;
}

function armar(base: string, e: EnlaceLista) {
  const p = new URLSearchParams();
  if (e.ids) {
    p.set('ids', e.ids.join(','));
    if (e.que) p.set('que', e.que);
  }
  for (const k of ['mes', 'provincia', 'region', 'vigenteEn', 'fin', 'estado', 'inicio'] as const) if (e[k]) p.set(k, e[k]!);
  const q = p.toString();
  return q ? `${base}?${q}` : base;
}

export const rutaContratosCP = (e: EnlaceLista = {}) => armar('/contratacion-publica/contratos', e);
export const rutaEntidadesCP = (e: EnlaceLista = {}) => armar('/contratacion-publica/entidades', e);
