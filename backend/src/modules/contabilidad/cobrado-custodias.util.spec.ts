import { cobradoDeCustodias } from './cobrado-custodias.util';

describe('cobradoDeCustodias', () => {
  const sub = (m: Record<number, number>) => (id: number) => m[id];

  it('ignora los cobros de facturas sin viajes', () => {
    expect(cobradoDeCustodias([{ facturaId: 1, monto: 500 }], [], sub({ 1: 500 }))).toBe(0);
  });

  it('cuenta entero el cobro de una factura que es solo de viajes, con su IVA', () => {
    expect(cobradoDeCustodias([{ facturaId: 1, monto: 230 }], [{ facturaId: 1, valor: 200, sinPrecio: 0 }], sub({ 1: 200 }))).toBe(230);
  });

  it('prorratea una factura que mezcla viajes y otros conceptos', () => {
    // 200 de viajes sobre 800 de subtotal = 25 %; abonos 460 + 100.
    const cobros = [{ facturaId: 1, monto: 460 }, { facturaId: 1, monto: 100 }, { facturaId: 2, monto: 999 }];
    expect(cobradoDeCustodias(cobros, [{ facturaId: 1, valor: 200, sinPrecio: 0 }], sub({ 1: 800, 2: 999 }))).toBe(140);
  });

  it('nunca cuenta más que lo cobrado y, sin precio en algún viaje, cuenta la factura entera', () => {
    expect(cobradoDeCustodias([{ facturaId: 1, monto: 100 }], [{ facturaId: 1, valor: 300, sinPrecio: 0 }], sub({ 1: 200 }))).toBe(100);
    expect(cobradoDeCustodias([{ facturaId: 1, monto: 100 }], [{ facturaId: 1, valor: 50, sinPrecio: 1 }], sub({ 1: 200 }))).toBe(100);
  });
});
