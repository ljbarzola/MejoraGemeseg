import type { CobroForma, DescuentoTipo, FacturaEstado, FacturaEstadoCobro, FacturaTipoId } from '../services/contabilidad.service';

// Piezas compartidas por las pantallas de Facturas y Cobros (Contabilidad, Fase 1: facturas internas).

export const ESTADO_FACTURA_LABEL: Record<FacturaEstado, string> = { BORRADOR: 'Borrador', EMITIDA: 'Emitida', ANULADA: 'Anulada' };
export const ESTADO_FACTURA_COLOR: Record<FacturaEstado, string> = { BORRADOR: '#718096', EMITIDA: '#2b6cb0', ANULADA: '#c53030' };

export const COBRO_LABEL: Record<FacturaEstadoCobro, string> = { PENDIENTE: 'Pendiente', PARCIAL: 'Parcial', COBRADA: 'Cobrada', ACREDITADA: 'Acreditada', VENCIDA: 'Vencida' };
export const COBRO_COLOR: Record<FacturaEstadoCobro, string> = { PENDIENTE: '#b7791f', PARCIAL: '#6b46c1', COBRADA: '#2f855a', ACREDITADA: '#0e7490', VENCIDA: '#c53030' };

export const FORMA_LABEL: Record<CobroForma, string> = {
  TRANSFERENCIA: 'Transferencia', CHEQUE: 'Cheque', EFECTIVO: 'Efectivo', RETENCION: 'Retención', TARJETA: 'Tarjeta', DEBITO: 'Débito', OTRO: 'Otro',
};

export const TIPO_ID_LABEL: Record<FacturaTipoId, string> = {
  CEDULA: 'Cédula', RUC: 'RUC', PASAPORTE: 'Pasaporte', EXTERIOR: 'Identificación del exterior', CONSUMIDOR_FINAL: 'Consumidor final',
};

/** Hoy en hora local (el usuario está en Ecuador), 'YYYY-MM-DD'. */
export const hoyIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const sumarDias = (iso: string, dias: number) => {
  const [y, m, d] = iso.split('-').map(Number);
  const f = new Date(y, m - 1, d + dias);
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
};
export const textoDia = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');

/** Un mensaje corto para quien usa la pantalla; nunca el texto crudo del servidor ni de la red. */
export function mensajeDe(err: any, porDefecto = 'No se pudo completar la acción. Inténtalo de nuevo.'): string {
  const m = err?.response?.data?.message;
  return typeof m === 'string' ? m : Array.isArray(m) ? m.join(' ') : porDefecto;
}

/**
 * Totales de una factura con la MISMA regla que el servidor y que el XML del SRI: cada línea se redondea a centavos, el
 * descuento se reparte por línea (la última se lleva el resto), la base de cada tarifa es la suma de sus líneas y el IVA
 * sale de esa base ya redondeada. El servidor recalcula y manda: aquí solo se muestra lo mismo que va a guardar.
 */
export function calcularTotales(
  lineas: { cantidad: number; precioUnitario: number; ivaPct: number }[],
  descuentoTipo: DescuentoTipo,
  descuentoValor: number,
) {
  // Mitad hacia arriba sin el ruido de los decimales binarios (37.575 da 37.58).
  const r2 = (n: number) => Math.round(Number(n.toPrecision(12)) * 100) / 100;
  const totales = lineas.map((l) => r2((Number(l.cantidad) || 0) * (Number(l.precioUnitario) || 0)));
  const bruto = r2(totales.reduce((s, t) => s + t, 0));
  let descuento = 0;
  if (descuentoTipo === 'percent') descuento = r2(bruto * Math.min(100, Math.max(0, descuentoValor || 0)) / 100);
  else if (descuentoTipo === 'fixed') descuento = r2(Math.min(bruto, Math.max(0, descuentoValor || 0)));
  let asignado = 0;
  const netos = totales.map((b, i) => {
    const d = i === totales.length - 1 ? r2(descuento - asignado) : bruto > 0 ? r2((descuento * b) / bruto) : 0;
    asignado = r2(asignado + d);
    return r2(b - d);
  });
  const basePorPct = new Map<number, number>();
  lineas.forEach((l, i) => basePorPct.set(Number(l.ivaPct) || 0, r2((basePorPct.get(Number(l.ivaPct) || 0) ?? 0) + netos[i])));
  let iva = 0;
  basePorPct.forEach((base, pct) => { iva = r2(iva + r2((base * pct) / 100)); });
  const base = r2(bruto - descuento);
  return { totales, bruto, descuento, base, iva, total: r2(base + iva) };
}

/** Aviso que se agrega al deshacer algo que ya está conciliado con el banco. */
export const AVISO_CONCILIADO = ' Está conciliado con el banco: al deshacerlo, el movimiento del banco vuelve a «Pendiente» y deja de contar como conciliado.';

/** «1 factura» / «2 facturas»: la palabra en singular o plural según la cantidad (en lugar de «factura(s)»). */
export function plural(n: number, palabra: string): string {
  if (n === 1) return palabra;
  if (/ón$/.test(palabra)) return `${palabra.slice(0, -2)}ones`;
  if (/[aeiouáéíóú]$/.test(palabra)) return `${palabra}s`;
  return `${palabra}es`;
}
