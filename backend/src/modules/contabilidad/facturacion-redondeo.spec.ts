import { calcularTotalesFactura } from './facturacion.service';

// Una sola forma de redondear (la del XML del SRI): la pantalla y lo guardado dicen lo mismo (revisión de uso).
describe('calcularTotalesFactura: redondeo', () => {
  it('suma líneas ya redondeadas y redondea el IVA por tarifa, mitad hacia arriba', () => {
    // 3 líneas con 250,5 de base: el IVA 15 % de 250,5 es 37,575 y debe ser 37,58 (no 37,57).
    const t = calcularTotalesFactura([{ cantidad: 1, precioUnitario: 250.5, ivaPct: 15 }], 'none', 0);
    expect(t.baseImponible).toBe(250.5);
    expect(t.iva).toBe(37.58);
    expect(t.total).toBe(288.08);
  });
  it('el IVA sale de la base de cada tarifa, no línea por línea', () => {
    const t = calcularTotalesFactura([
      { cantidad: 1, precioUnitario: 0.1, ivaPct: 15 }, { cantidad: 1, precioUnitario: 0.1, ivaPct: 15 }, { cantidad: 1, precioUnitario: 0.1, ivaPct: 15 },
    ], 'none', 0);
    expect(t.baseImponible).toBe(0.3);
    expect(t.iva).toBe(0.05); // 0,045 → 0,05 sobre la base total; por línea daría 0,03
  });
  it('el descuento se reparte sin perder centavos', () => {
    const t = calcularTotalesFactura([
      { cantidad: 1, precioUnitario: 10, ivaPct: 15 }, { cantidad: 1, precioUnitario: 10, ivaPct: 0 }, { cantidad: 1, precioUnitario: 10, ivaPct: 15 },
    ], 'fixed', 1);
    expect(t.descuento).toBe(1);
    expect(t.baseImponible).toBe(29);
    expect(t.total).toBe(t.baseImponible + t.iva);
  });
});
