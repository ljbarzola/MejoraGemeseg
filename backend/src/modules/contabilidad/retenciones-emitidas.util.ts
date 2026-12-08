/**
 * Etapa 2 · Retenciones emitidas a proveedores: códigos por defecto y cálculos puros (sin base de datos, fáciles de probar).
 * Resolución NAC-DGERCGC26-00000009 (vigente desde 01/03/2026).
 */

export type ImpuestoRetencion = 'RENTA' | 'IVA';

export interface CodigoPorDefecto {
  impuesto: ImpuestoRetencion;
  codigo: string;
  descripcion: string;
  porcentaje: number;
}

/** Se siembran por empresa la primera vez que se consultan; `orden` es la posición en esta lista (1, 2, 3…). */
export const CODIGOS_RETENCION_POR_DEFECTO: CodigoPorDefecto[] = [
  { impuesto: 'RENTA', codigo: '303', descripcion: 'Honorarios profesionales (personas naturales con título)', porcentaje: 10 },
  { impuesto: 'RENTA', codigo: '304', descripcion: 'Servicios donde predomina el intelecto (personas naturales)', porcentaje: 10 },
  { impuesto: 'RENTA', codigo: '3482', descripcion: 'Servicios profesionales prestados por sociedades residentes', porcentaje: 5 },
  { impuesto: 'RENTA', codigo: '307', descripcion: 'Servicios donde predomina la mano de obra', porcentaje: 3 },
  { impuesto: 'RENTA', codigo: '309', descripcion: 'Servicios de medios de comunicación y agencias de publicidad', porcentaje: 3 },
  { impuesto: 'RENTA', codigo: '310', descripcion: 'Transporte privado de pasajeros o carga', porcentaje: 1 },
  { impuesto: 'RENTA', codigo: '312', descripcion: 'Transferencia de bienes muebles de naturaleza corporal', porcentaje: 2 },
  { impuesto: 'RENTA', codigo: '320', descripcion: 'Arrendamiento de bienes inmuebles', porcentaje: 10 },
  { impuesto: 'RENTA', codigo: '322', descripcion: 'Seguros y reaseguros', porcentaje: 2 },
  { impuesto: 'RENTA', codigo: '343', descripcion: 'Compras a emprendedores RIMPE', porcentaje: 1 },
  { impuesto: 'RENTA', codigo: '332', descripcion: 'Pagos no sujetos a retención (negocios populares RIMPE)', porcentaje: 0 },
  { impuesto: 'RENTA', codigo: '3440', descripcion: 'Otras retenciones aplicables (tarifa general)', porcentaje: 3 },
  // Código del comprobante electrónico del IVA.
  { impuesto: 'IVA', codigo: '9', descripcion: 'Retención del 10 % del IVA', porcentaje: 10 },
  { impuesto: 'IVA', codigo: '10', descripcion: 'Retención del 20 % del IVA', porcentaje: 20 },
  { impuesto: 'IVA', codigo: '1', descripcion: 'Retención del 30 % del IVA (bienes)', porcentaje: 30 },
  { impuesto: 'IVA', codigo: '11', descripcion: 'Retención del 50 % del IVA', porcentaje: 50 },
  { impuesto: 'IVA', codigo: '2', descripcion: 'Retención del 70 % del IVA (servicios)', porcentaje: 70 },
  { impuesto: 'IVA', codigo: '3', descripcion: 'Retención del 100 % del IVA', porcentaje: 100 },
];

/** Tolerancia del contrato para las bases frente al subtotal / IVA del gasto. */
export const TOLERANCIA_BASE = 0.01;
export const MAX_LINEAS_RETENCION = 4;
/** La ley pide emitir la retención dentro de 5 días de recibido el comprobante. */
export const DIAS_LEY_RETENCION = 5;

export const r2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export const etiquetaImpuesto = (i: string): string => (i === 'IVA' ? 'IVA' : 'renta');

export function diferenciaDias(desde: string, hasta: string): number {
  return Math.round((new Date(`${hasta}T00:00:00Z`).getTime() - new Date(`${desde}T00:00:00Z`).getTime()) / 86400000);
}

/** `001-900-000000007` a partir de sus tres partes. */
export function numeroRetencion(establecimiento: string, puntoEmision: string, secuencial: number): string {
  return `${establecimiento}-${puntoEmision}-${String(secuencial).padStart(9, '0')}`;
}

/** Valor retenido de una línea: base × % / 100 redondeado a 2 decimales. */
export function valorLinea(base: number, porcentaje: number): number {
  return r2((base * porcentaje) / 100);
}

/** Texto corto de un porcentaje: 2 → «2», 2.5 → «2.5». */
const pct = (n: number): string => String(Math.round(n * 100) / 100);

/** «312 2% · IVA 30%»: renta primero, luego IVA. */
export function resumenCodigos(lineas: { impuesto: string; codigo: string; porcentaje: number }[]): string {
  const renta = lineas.filter((l) => l.impuesto === 'RENTA').map((l) => `${l.codigo} ${pct(l.porcentaje)}%`);
  const iva = lineas.filter((l) => l.impuesto === 'IVA').map((l) => `IVA ${pct(l.porcentaje)}%`);
  return [...renta, ...iva].join(' · ');
}

export interface LineaCalculada {
  impuesto: ImpuestoRetencion;
  codigo: string;
  descripcion: string;
  base: number;
  porcentaje: number;
  valor: number;
}

/** Totales de una retención a partir de sus líneas ya calculadas. */
export function totalesRetencion(lineas: Pick<LineaCalculada, 'impuesto' | 'valor'>[]) {
  let totalRenta = 0;
  let totalIva = 0;
  for (const l of lineas) {
    if (l.impuesto === 'RENTA') totalRenta += l.valor;
    else totalIva += l.valor;
  }
  return { totalRenta: r2(totalRenta), totalIva: r2(totalIva), total: r2(totalRenta + totalIva) };
}

/** Autorización del SRI: vacía o de 10, 37 o 49 dígitos. Devuelve el texto limpio o `null` si no es válida. */
export function autorizacionValida(valor: unknown): string | null {
  const a = typeof valor === 'string' ? valor.replace(/\s/g, '') : valor == null ? '' : String(valor).replace(/\s/g, '');
  if (a === '') return '';
  return /^(\d{10}|\d{37}|\d{49})$/.test(a) ? a : null;
}
