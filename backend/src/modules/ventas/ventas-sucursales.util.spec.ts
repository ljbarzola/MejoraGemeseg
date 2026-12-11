import {
  configSucursalesDe,
  numeroConPrefijo,
  plantillaUsaSucursales,
  sucursalPorCiudad,
  validarSucursales,
} from './ventas-sucursales.util';

describe('ventas-sucursales.util', () => {
  it('sin nada guardado ofrece Loja = ML y Guayaquil = MG', () => {
    const c = configSucursalesDe(null);
    expect(c.sucursales.map((s) => s.prefijo)).toEqual(['ML', 'MG']);
    expect(c.plantillas).toBeNull();
  });

  it('sin nada guardado aplica a las plantillas Megamont; guardado, solo a las elegidas', () => {
    const c = configSucursalesDe(null);
    expect(plantillaUsaSucursales(c, { id: 1, name: 'Contrato Megamont' })).toBe(true);
    expect(plantillaUsaSucursales(c, { id: 2, name: 'Garantía Gemeseg' })).toBe(false);
    expect(plantillaUsaSucursales({ ...c, plantillas: [2] }, { id: 2, name: 'Garantía Gemeseg' })).toBe(true);
  });

  it('formatea el número con el prefijo y los dígitos de la plantilla', () => {
    expect(numeroConPrefijo('ML', 7, 5)).toBe('ML-00007');
  });

  it('propone la sucursal por ciudad sin importar tildes ni espacios', () => {
    const c = configSucursalesDe(null);
    expect(sucursalPorCiudad(c.sucursales, ['Guayaquil '])?.prefijo).toBe('MG');
    expect(sucursalPorCiudad(c.sucursales, ['Quito'])).toBeNull();
  });

  it('rechaza prefijos repetidos o inválidos', () => {
    expect('error' in validarSucursales([{ nombre: 'A', prefijo: 'ML', siguiente: 1 }, { nombre: 'B', prefijo: 'ml', siguiente: 1 }])).toBe(true);
    expect('error' in validarSucursales([{ nombre: 'A', prefijo: 'M L', siguiente: 1 }])).toBe(true);
    expect('error' in validarSucursales([{ nombre: 'A', prefijo: 'ML', siguiente: 0 }])).toBe(true);
    expect('sucursales' in validarSucursales([{ nombre: 'Loja', prefijo: 'ml', siguiente: 3, ciudades: ['Loja'] }])).toBe(true);
  });
});
