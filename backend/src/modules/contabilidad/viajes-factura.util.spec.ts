import { lineasDeViajesFaltantes, quitarViajeDeLineas, type ViajeFacturado } from './viajes-factura.util';

const viajes: ViajeFacturado[] = [
  { custodiaId: 1, numeroGuia: 'GEM-1', tipo: 'HACIENDA', precioBase: 100, precioExtras: 0 },
  { custodiaId: 2, numeroGuia: 'GEM-2', tipo: 'HACIENDA', precioBase: 100, precioExtras: 20 },
];
const lineas = [
  { descripcion: 'Custodia Hacienda (2 viajes)', cantidad: 2, precioUnitario: 100 },
  { descripcion: 'Adicionales guía GEM-2: espera', cantidad: 1, precioUnitario: 20 },
  { descripcion: 'Otro concepto', cantidad: 1, precioUnitario: 50 },
];

describe('líneas de los viajes en una factura', () => {
  it('se puede guardar tocando lo demás o la descripción', () => {
    expect(lineasDeViajesFaltantes(viajes, [{ cantidad: 2, precioUnitario: 100 }, { cantidad: 1, precioUnitario: 20 }])).toEqual([]);
    expect(lineasDeViajesFaltantes(viajes, lineas.map((l) => ({ ...l, descripcion: 'x' })))).toEqual([]);
  });

  it('avisa si se quita la línea de viajes o se cambia su cantidad o precio', () => {
    expect(lineasDeViajesFaltantes(viajes, [lineas[2]]).map((f) => f.guias)).toEqual([['GEM-1', 'GEM-2'], ['GEM-2']]);
    expect(lineasDeViajesFaltantes(viajes, [{ ...lineas[0], cantidad: 1 }, lineas[1]])).toHaveLength(1);
    expect(lineasDeViajesFaltantes(viajes, [{ ...lineas[0], precioUnitario: 1 }, lineas[1]])).toHaveLength(1);
  });

  it('quitar un viaje baja la cantidad y quita sus adicionales', () => {
    const sin2 = quitarViajeDeLineas(viajes, 2, lineas)!;
    expect(sin2.map((l) => [l.descripcion, l.cantidad])).toEqual([['Custodia Hacienda (1 viaje)', 1], ['Otro concepto', 1]]);
    expect(lineasDeViajesFaltantes([viajes[0]], sin2)).toEqual([]);
    expect(quitarViajeDeLineas([viajes[0]], 1, [{ descripcion: 'Custodia Hacienda (1 viaje)', cantidad: 1, precioUnitario: 100 }])).toEqual([]);
  });
});
