import { cobradoDeCustodias } from './cobrado-custodias.util';

describe('cobradoDeCustodias (sin IVA)', () => {
  // Factura con IVA 15 %: subtotal (sin descuento) y base imponible iguales, total = base * 1,15.
  const facturas = (m: Record<number, number>) => (id: number) =>
    m[id] === undefined ? undefined : { subtotalBruto: m[id], baseImponible: m[id], total: m[id] * 1.15 };

  it('ignora los cobros de facturas sin viajes', () => {
    expect(cobradoDeCustodias([{ facturaId: 1, monto: 575 }], [], facturas({ 1: 500 }))).toBe(0);
  });

  it('de una factura solo de viajes cuenta lo cobrado sin el IVA', () => {
    expect(cobradoDeCustodias([{ facturaId: 1, monto: 230 }], [{ facturaId: 1, valor: 200, sinPrecio: 0 }], facturas({ 1: 200 }))).toBe(200);
  });

  it('prorratea una factura que mezcla viajes y otros conceptos', () => {
    // 200 de viajes sobre 800 de subtotal = 25 %; abonos 460 + 460 = 800 sin IVA.
    const cobros = [{ facturaId: 1, monto: 460 }, { facturaId: 1, monto: 460 }, { facturaId: 2, monto: 999 }];
    expect(cobradoDeCustodias(cobros, [{ facturaId: 1, valor: 200, sinPrecio: 0 }], facturas({ 1: 800, 2: 999 }))).toBe(200);
  });

  it('con descuento, la base es la que manda', () => {
    const f = () => ({ subtotalBruto: 200, baseImponible: 180, total: 207 });
    expect(cobradoDeCustodias([{ facturaId: 1, monto: 207 }], [{ facturaId: 1, valor: 200, sinPrecio: 0 }], f)).toBe(180);
  });

  it('nunca cuenta más que la base y, sin precio en algún viaje, cuenta la factura entera', () => {
    expect(cobradoDeCustodias([{ facturaId: 1, monto: 230 }], [{ facturaId: 1, valor: 300, sinPrecio: 0 }], facturas({ 1: 200 }))).toBe(200);
    expect(cobradoDeCustodias([{ facturaId: 1, monto: 230 }], [{ facturaId: 1, valor: 50, sinPrecio: 1 }], facturas({ 1: 200 }))).toBe(200);
  });
});
