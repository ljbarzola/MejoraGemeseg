/** Lo que una factura tiene de viajes de custodia: suma de base + adicionales de sus viajes y cuántos no tienen precio. */
export interface ViajesDeFactura { facturaId: number; valor: number; sinPrecio: number }

/**
 * Cobrado por custodias: de cada cobro cuenta solo la parte de la factura que son viajes (valor de sus viajes / subtotal
 * antes de descuento), SIN IVA
 * (el IVA cobrado se le paga al SRI, no es ingreso): el cobro se prorratea por base imponible / total. Si la factura mezcla viajes y otros conceptos se prorratea; nunca pasa del 100 %. Si algún viaje
 * no tiene precio guardado (facturas viejas con un precio por tipo) no se puede separar: la factura nació de viajes y cuenta entera.
 */
export function cobradoDeCustodias(
  cobros: { facturaId: number; monto: number }[],
  viajes: ViajesDeFactura[],
  facturaDe: (facturaId: number) => { subtotalBruto: number; baseImponible: number; total: number } | undefined,
): number {
  const porFactura = new Map(viajes.map((v) => [v.facturaId, v]));
  const total = cobros.reduce((s, c) => {
    const v = porFactura.get(c.facturaId);
    if (!v) return s;
    const f = facturaDe(c.facturaId);
    const subtotal = f?.subtotalBruto ?? 0;
    const sinIva = f && f.total > 0 ? f.baseImponible / f.total : 1;
    const parte = v.sinPrecio > 0 || v.valor <= 0 || subtotal <= 0 ? 1 : Math.min(1, v.valor / subtotal);
    return s + c.monto * sinIva * parte;
  }, 0);
  return Math.round(total * 100) / 100;
}
