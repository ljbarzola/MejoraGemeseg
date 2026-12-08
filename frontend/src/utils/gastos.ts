import { useEffect, useState } from 'react';
import { getCatalogosGastos, type Catalogos, type EstadoPagoGasto, type TipoIdProveedor } from '../services/contabilidad-gastos.service';

// Lote 1 «Gastos y proveedores»: etiquetas, colores y cálculos que comparten las pantallas de gastos.

export const ESTADO_PAGO_LABEL: Record<EstadoPagoGasto, string> = {
  PAGADO: 'Pagado', VENCIDO: 'Vencido', PARCIAL: 'Abonado', PENDIENTE: 'Por pagar', ANULADO: 'Anulado',
};
export const ESTADO_PAGO_COLOR: Record<EstadoPagoGasto, string> = {
  PAGADO: '#2f855a', VENCIDO: '#c53030', PARCIAL: '#6b46c1', PENDIENTE: '#b7791f', ANULADO: '#718096',
};
export const TIPO_ID_PROVEEDOR_LABEL: Record<TipoIdProveedor, string> = {
  RUC: 'RUC', CEDULA: 'Cédula', PASAPORTE: 'Pasaporte', EXTERIOR: 'Del exterior',
};
export const FORMA_PAGO_LABEL = { CONTADO: 'Contado', CREDITO: 'Crédito' } as const;

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
/** IVA de los subtotales (15 % y 5 %), igual que el servidor. */
export const ivaDe = (s15: number, s5: number) => r2(r2(s15 * 0.15) + r2(s5 * 0.05));

/** Número escrito como texto: '' = vacío (0), null = no es un número válido. */
export function numeroDe(v: string): number | null {
  const t = v.trim().replace(',', '.');
  if (!t) return 0;
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null;
  return Number(t);
}

/** Número del comprobante con la forma del SRI (001-001-000000123), o null si no la tiene. */
export function normalizarNumero(numero: string): string | null {
  // Con guiones se aceptan ceros a la izquierda omitidos («1-2-45» = 001-002-000000045); sin guiones, la forma completa.
  const limpio = numero.trim().replace(/\s/g, '');
  const m = /^(\d{1,3})-(\d{1,3})-(\d{1,9})$/.exec(limpio) ?? /^(\d{3})(\d{3})(\d{1,9})$/.exec(limpio);
  if (!m || Number(m[1]) === 0 || Number(m[2]) === 0 || Number(m[3]) === 0) return null;
  return `${m[1].padStart(3, '0')}-${m[2].padStart(3, '0')}-${m[3].padStart(9, '0')}`;
}

export function situacionVencimiento(dias: number | null): string {
  if (dias === null) return '';
  if (dias < 0) return `Vencido hace ${-dias} ${-dias === 1 ? 'día' : 'días'}`;
  if (dias === 0) return 'Vence hoy';
  return `Vence en ${dias} ${dias === 1 ? 'día' : 'días'}`;
}

let cache: Catalogos | null = null;
/** Catálogos del SRI y categorías (se piden una vez por sesión). */
export function useCatalogosGastos() {
  const [cat, setCat] = useState<Catalogos | null>(cache);
  useEffect(() => {
    if (cache) return;
    getCatalogosGastos().then((c) => { cache = c; setCat(c); }).catch(() => undefined);
  }, []);
  return cat;
}
