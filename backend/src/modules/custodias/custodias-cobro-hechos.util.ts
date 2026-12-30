// Hechos del viaje que Operaciones deja anotados para el cobro (Fase 2, 2026-12-15). NUNCA montos. Sin base de datos.
import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';

export const TIPOS_NOVEDAD_COBRO = [
  'ESPERA_CLIENTE',
  'KM_ADICIONALES',
  'GASTO_ADICIONAL',
  'CUSTODIO_EXTRA',
  'PERNOCTA',
  'VEHICULO_DANADO',
  'OTRO',
] as const;
export type TipoNovedadCobro = (typeof TIPOS_NOVEDAD_COBRO)[number];

export const ETIQUETA_NOVEDAD_COBRO: Record<TipoNovedadCobro, string> = {
  ESPERA_CLIENTE: 'Espera extra del cliente',
  KM_ADICIONALES: 'Km adicionales',
  GASTO_ADICIONAL: 'Gasto adicional',
  CUSTODIO_EXTRA: 'Custodio extra',
  PERNOCTA: 'Pernocta',
  VEHICULO_DANADO: 'Vehículo dañado',
  OTRO: 'Otra novedad cobrable',
};

/** Unidad de la cantidad de cada tipo (sin unidad = no se pide cantidad). Nunca dinero: lo que se cobra lo pone Contabilidad. */
export const UNIDAD_NOVEDAD_COBRO: Partial<Record<TipoNovedadCobro, { corta: string; max: number }>> = {
  ESPERA_CLIENTE: { corta: 'h', max: 72 },
  KM_ADICIONALES: { corta: 'km', max: 5000 },
  CUSTODIO_EXTRA: { corta: 'custodios', max: 20 },
  PERNOCTA: { corta: 'noches', max: 30 },
};

export interface NovedadCobro {
  id: string;
  tipo: TipoNovedadCobro;
  /** Horas, km, custodios o noches según el tipo; null si el tipo no la usa. */
  cantidad: number | null;
  detalle: string;
  registradoPor: string | null;
  registradoEn: string | null;
}

export interface DatosViajeEntrada {
  guiaFirmadaManual: boolean | null;
  observacionesConta: string;
}

const numeroOpcional = (v: unknown, max: number, que: string): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0 || n > max) {
    throw new BadRequestException(`${que} debe ser un número mayor que 0 y hasta ${max}.`);
  }
  return Math.round(n * 100) / 100;
};

/** Una novedad nueva que registra Operaciones. Los mensajes son para la persona (cortos y en español). */
export function validarNovedad(body: unknown, quien: string, ahora = new Date()): NovedadCobro {
  const o = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const tipo = String(o.tipo ?? '') as TipoNovedadCobro;
  if (!TIPOS_NOVEDAD_COBRO.includes(tipo)) throw new BadRequestException('Elige qué pasó.');
  const unidad = UNIDAD_NOVEDAD_COBRO[tipo];
  const cantidad = unidad ? numeroOpcional(o.cantidad, unidad.max, `La cantidad (${unidad.corta})`) : null;
  if (unidad && cantidad === null) throw new BadRequestException(`Escribe cuántas ${unidad.corta === 'h' ? 'horas' : unidad.corta} fueron.`);
  const detalle = String(o.detalle ?? '').trim().slice(0, 300);
  if (detalle.length < 3) throw new BadRequestException('Cuenta brevemente qué pasó (por ejemplo, por qué hubo que esperar).');
  return { id: randomUUID(), tipo, cantidad, detalle, registradoPor: quien, registradoEn: ahora.toISOString() };
}

/** Hora solicitada, guía firmada y observaciones (el resto de los «datos del viaje para el cobro»). */
export function validarDatosViaje(body: unknown): DatosViajeEntrada {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const g = b.guiaFirmadaManual;
  if (g !== null && g !== undefined && typeof g !== 'boolean') throw new BadRequestException('La guía firmada debe ser sí o no.');
  const obs = String(b.observacionesConta ?? '').trim();
  if (obs.length > 1000) throw new BadRequestException('Las observaciones para Contabilidad son muy largas (máximo 1000 letras).');
  return { guiaFirmadaManual: g === undefined ? null : (g as boolean | null), observacionesConta: obs };
}

/** Lo guardado en JSONB puede venir roto o en el formato del primer día (sin id ni cantidad): se lee con tolerancia. */
export function leerNovedades(v: unknown): NovedadCobro[] {
  let crudo: unknown = v;
  if (typeof crudo === 'string') {
    try { crudo = JSON.parse(crudo); } catch { return []; }
  }
  if (!Array.isArray(crudo)) return [];
  return crudo
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && TIPOS_NOVEDAD_COBRO.includes((x as any).tipo))
    .map((x, i) => ({
      id: typeof x.id === 'string' && x.id ? x.id : `n${i}`,
      tipo: x.tipo as TipoNovedadCobro,
      cantidad: typeof x.cantidad === 'number' && Number.isFinite(x.cantidad) ? x.cantidad : null,
      detalle: String(x.detalle ?? ''),
      registradoPor: typeof x.registradoPor === 'string' ? x.registradoPor : null,
      registradoEn: typeof x.registradoEn === 'string' ? x.registradoEn : null,
    }));
}

const numeroTexto = (n: number) => String(n).replace('.', ',');

/** «Espera extra del cliente: 2 h» (sin el detalle). */
export function tituloNovedad(n: Pick<NovedadCobro, 'tipo' | 'cantidad'>): string {
  const u = UNIDAD_NOVEDAD_COBRO[n.tipo];
  return `${ETIQUETA_NOVEDAD_COBRO[n.tipo]}${u && n.cantidad !== null ? `: ${numeroTexto(n.cantidad)} ${u.corta}` : ''}`;
}

/** Texto corto de las novedades para una celda: «Espera extra del cliente: 2 h (el cliente no liberó); Pernocta: 1 noches (…)». */
export function textoNovedades(n: NovedadCobro[]): string {
  return n.map((x) => `${tituloNovedad(x)}${x.detalle ? ` (${x.detalle})` : ''}`).join('; ');
}

/** Suma de las cantidades de un tipo (null si no hay ninguna de ese tipo). */
export function sumaDe(n: NovedadCobro[], tipo: TipoNovedadCobro): number | null {
  const de = n.filter((x) => x.tipo === tipo && x.cantidad !== null);
  return de.length ? Math.round(de.reduce((s, x) => s + (x.cantidad ?? 0), 0) * 100) / 100 : null;
}

/** Tipos de novedad que el custodio registra desde el celular, en palabras. */
export const ETIQUETA_NOVEDAD: Record<string, string> = {
  TRAFICO: 'Tráfico',
  RETEN: 'Retén',
  DESVIO: 'Desvío',
  AVERIA: 'Avería',
  ACCIDENTE: 'Accidente',
  OTRO: 'Otra novedad',
  PARADA: 'Parada',
};
