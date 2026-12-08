import { fechaEnLetras, mesEnLetras, numeroALetras } from './numero-a-letras.util';

describe('numeroALetras', () => {
  it.each([
    [0, 'cero'],
    [1, 'uno'],
    [10, 'diez'],
    [15, 'quince'],
    [16, 'dieciséis'],
    [20, 'veinte'],
    [21, 'veintiuno'],
    [22, 'veintidós'],
    [23, 'veintitrés'],
    [26, 'veintiséis'],
    [30, 'treinta'],
    [31, 'treinta y uno'],
    [45, 'cuarenta y cinco'],
    [99, 'noventa y nueve'],
    [100, 'cien'],
    [101, 'ciento uno'],
    [121, 'ciento veintiuno'],
    [500, 'quinientos'],
    [999, 'novecientos noventa y nueve'],
    [1000, 'mil'],
    [1001, 'mil uno'],
    [1999, 'mil novecientos noventa y nueve'],
    [2000, 'dos mil'],
    [2026, 'dos mil veintiséis'],
    [2100, 'dos mil cien'],
    [9999, 'nueve mil novecientos noventa y nueve'],
  ])('%i -> %s', (n, esperado) => {
    expect(numeroALetras(n)).toBe(esperado);
  });

  it('devuelve vacío fuera de rango o si no es entero', () => {
    expect(numeroALetras(-1)).toBe('');
    expect(numeroALetras(10000)).toBe('');
    expect(numeroALetras(1.5)).toBe('');
    expect(numeroALetras(NaN)).toBe('');
  });
});

describe('mesEnLetras', () => {
  it('da el mes en minúsculas', () => {
    expect(mesEnLetras(1)).toBe('enero');
    expect(mesEnLetras(12)).toBe('diciembre');
  });

  it('devuelve vacío si no es un mes', () => {
    expect(mesEnLetras(0)).toBe('');
    expect(mesEnLetras(13)).toBe('');
  });
});

describe('fechaEnLetras', () => {
  it('escribe la fecha completa en minúsculas', () => {
    expect(fechaEnLetras(8, 12, 2026)).toBe('ocho de diciembre de dos mil veintiséis');
    expect(fechaEnLetras(1, 1, 2026)).toBe('uno de enero de dos mil veintiséis');
    expect(fechaEnLetras(31, 7, 1999)).toBe('treinta y uno de julio de mil novecientos noventa y nueve');
  });

  it('devuelve vacío si algún dato no es válido', () => {
    expect(fechaEnLetras(8, 13, 2026)).toBe('');
    expect(fechaEnLetras(8, 12, 20260)).toBe('');
  });
});
