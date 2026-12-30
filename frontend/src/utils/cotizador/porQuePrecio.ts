import { money } from './format';

/**
 * «Por qué este precio» (2026-12-30, Leidy: «pongo X km y el precio sube o baja, pero debería verse de dónde sale»): cada
 * concepto del cálculo de custodia como «cantidad × valor = total», con las cifras que devuelve el servidor (aquí no hay
 * fórmulas, solo se escriben legibles), más imprevistos y el recargo de ganancia. Lo usan el cotizador de Contabilidad y el borrador
 * automático del precio del viaje.
 */
export interface CalculoPorQue {
  conceptos: { clave: string; concepto: string; unidades: number; costoUnitario: number; total: number }[];
  imprevistosPct: number;
  imprevistos: number;
  /** Sobre qué se calculan los imprevistos (sin los adicionales); si falta, el costo directo. */
  baseImprevistos?: number;
  costoDirecto: number;
  margenPct: number;
  utilidad: number;
  precioSinIva: number;
}

export interface LineaPorQue {
  clave: string;
  texto: string;
  total: number;
  signo: string;
  final?: boolean;
}

/** Unidad con que se cuenta cada concepto. */
const UNIDAD: Record<string, [string, string]> = {
  combustible: ['km', 'km'], mantenimiento: ['km', 'km'], depreciacion: ['km', 'km'], 'cargo-km': ['km', 'km'],
  alquiler: ['día', 'días'], 'seguro-alquiler': ['día', 'días'], agentes: ['custodio', 'custodios'], choferes: ['chofer', 'choferes'],
  'comidas-agentes': ['comida', 'comidas'], 'comidas-choferes': ['comida', 'comidas'], hospedaje: ['noche', 'noches'], espera: ['h', 'h'],
};

export const numEc = (n: number, dec = 2) => n.toLocaleString('es-EC', { minimumFractionDigits: 0, maximumFractionDigits: dec });
const dineroFino = (n: number) => `$${n.toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;

export function lineasPorQue(r: CalculoPorQue): LineaPorQue[] {
  const lineas: LineaPorQue[] = r.conceptos.filter((c) => c.total > 0).map((c) => {
    const u = UNIDAD[c.clave];
    const texto = u
      ? `${c.concepto}: ${numEc(c.unidades, 1)} ${c.unidades === 1 ? u[0] : u[1]} × ${dineroFino(c.costoUnitario)}`
      : c.unidades !== 1 ? `${c.concepto}: ${numEc(c.unidades, 1)} × ${dineroFino(c.costoUnitario)}` : c.concepto;
    return { clave: c.clave, texto, total: c.total, signo: '' };
  });
  lineas.push({ clave: 'imprevistos', texto: `Imprevistos ${numEc(r.imprevistosPct, 1)} % de ${money(r.baseImprevistos ?? r.costoDirecto)}${r.baseImprevistos !== undefined && r.costoDirecto - r.baseImprevistos >= 0.01 ? ' (sin adicionales)' : ''}`, total: r.imprevistos, signo: '+' });
  lineas.push({ clave: 'margen', texto: `Ganancia (${numEc(r.margenPct, 1)} % del costo)`, total: r.utilidad, signo: '+' });
  lineas.push({ clave: 'precio', texto: 'Precio sin IVA', total: r.precioSinIva, signo: '', final: true });
  return lineas;
}
