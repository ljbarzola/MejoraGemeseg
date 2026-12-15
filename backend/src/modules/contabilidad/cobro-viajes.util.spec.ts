import { avisosDeCobro, motivoValido, totalCobro } from './cobro-viajes.util';

describe('cobro-viajes.util', () => {
  it('suma base y extras, y no calcula sin base', () => {
    expect(totalCobro(85, 12.5)).toBe(97.5);
    expect(totalCobro(85, null)).toBe(85);
    expect(totalCobro(null, 20)).toBeNull();
  });
  it('avisa lo que falta sin bloquear', () => {
    expect(avisosDeCobro({ precioBase: null, firmada: false, horaProgramada: null })).toEqual(['SIN_PRECIO', 'SIN_FIRMA', 'SIN_HORA_SOLICITADA']);
    expect(avisosDeCobro({ precioBase: 10, firmada: true, horaProgramada: 'x' })).toEqual([]);
  });
  it('el motivo exige texto', () => {
    expect(motivoValido('  ')).toBeNull();
    expect(motivoValido('ab')).toBeNull();
    expect(motivoValido(' Espera de 2 h ')).toBe('Espera de 2 h');
  });
});
