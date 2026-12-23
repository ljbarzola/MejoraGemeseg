import { describe, expect, it } from 'vitest';
import { calcularTotales, plural } from './facturacion';

// Debe dar lo mismo que el servidor y el XML del SRI (backend: facturacion-redondeo.spec.ts).
describe('calcularTotales: una sola forma de redondear', () => {
  it('250,50 con IVA 15 %: IVA 37,58 y total 288,08 (no 37,57 / 288,07)', () => {
    const t = calcularTotales([{ cantidad: 1, precioUnitario: 250.5, ivaPct: 15 }], 'none', 0);
    expect(t.iva).toBe(37.58);
    expect(t.total).toBe(288.08);
  });
  it('el IVA sale de la base de cada tarifa: 3 líneas de 0,10 dan 0,05', () => {
    const l = { cantidad: 1, precioUnitario: 0.1, ivaPct: 15 };
    expect(calcularTotales([l, l, l], 'none', 0).iva).toBe(0.05);
  });
});

describe('plural', () => {
  it('singular, plural y palabras en -ón', () => {
    expect(plural(1, 'factura')).toBe('factura');
    expect(plural(2, 'factura')).toBe('facturas');
    expect(plural(0, 'día')).toBe('días');
    expect(plural(3, 'conciliación')).toBe('conciliaciones');
    expect(plural(2, 'borrador')).toBe('borradores');
  });
});
