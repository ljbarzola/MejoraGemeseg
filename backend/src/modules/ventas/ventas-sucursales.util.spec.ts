import {
  configSucursalesDe,
  numeroConPrefijo,
  sucursalesDeColumna,
  sucursalPorCiudad,
  validarSucursales,
} from './ventas-sucursales.util';

describe('ventas-sucursales.util', () => {
  it('la config global antigua sin nada guardado ofrece Loja = ML y Guayaquil = MG', () => {
    const c = configSucursalesDe(null);
    expect(c.sucursales.map((s) => s.prefijo)).toEqual(['ML', 'MG']);
    expect(c.plantillas).toBeNull();
  });

  it('lee las sucursales de la plantilla; sin nada o vacío, no hay sucursales', () => {
    expect(sucursalesDeColumna(null)).toEqual([]);
    expect(sucursalesDeColumna([])).toEqual([]);
    expect(sucursalesDeColumna([{ clave: 'quito', nombre: 'Quito', prefijo: 'MQ', ciudades: ['Quito'] }]).map((s) => s.prefijo)).toEqual(['MQ']);
  });

  it('formatea el número con el prefijo y los dígitos de la plantilla', () => {
    expect(numeroConPrefijo('ML', 7, 5)).toBe('ML-00007');
  });

  it('propone la sucursal por ciudad sin importar tildes ni espacios', () => {
    const c = configSucursalesDe(null);
    expect(sucursalPorCiudad(c.sucursales, ['Guayaquil '])?.prefijo).toBe('MG');
    expect(sucursalPorCiudad(c.sucursales, ['Quito'])).toBeNull();
  });

  it('rechaza prefijos repetidos o inválidos y acepta una sucursal nueva', () => {
    expect('error' in validarSucursales([{ nombre: 'A', prefijo: 'ML' }, { nombre: 'B', prefijo: 'ml' }])).toBe(true);
    expect('error' in validarSucursales([{ nombre: 'A', prefijo: 'M L' }])).toBe(true);
    expect('error' in validarSucursales([{ nombre: '', prefijo: 'ML' }])).toBe(true);
    const ok = validarSucursales([{ nombre: 'Quito', prefijo: 'mq', ciudades: ['Quito', 'Quito', ' '] }]);
    expect('sucursales' in ok && ok.sucursales[0]).toEqual({ clave: 'quito', nombre: 'Quito', prefijo: 'MQ', ciudades: ['Quito'] });
  });
});
