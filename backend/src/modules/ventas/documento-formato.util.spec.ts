import { formatearDinero, formatearFechaLarga, terminaEnMoneda, valorParaDocumento } from './documento-formato.util';

describe('documento-formato.util', () => {
  it('escribe la fecha en palabras', () => {
    expect(formatearFechaLarga('2026-12-01')).toBe('1 de diciembre de 2026');
    expect(formatearFechaLarga('2027-11-30T00:00:00.000Z')).toBe('30 de noviembre de 2027');
  });
  it('deja igual lo que no es una fecha válida', () => {
    expect(formatearFechaLarga('2026-02-30')).toBe('2026-02-30');
    expect(formatearFechaLarga('pronto')).toBe('pronto');
  });
  it('escribe el valor con punto de miles y coma de decimales', () => {
    expect(formatearDinero('1250')).toBe('USD 1.250,00');
    expect(formatearDinero(1250.5)).toBe('USD 1.250,50');
    expect(formatearDinero('1.234.567,89')).toBe('USD 1.234.567,89');
    expect(formatearDinero('12')).toBe('USD 12,00');
    expect(formatearDinero('abc')).toBe('abc');
  });
  it('no repite la moneda si la plantilla ya la escribió antes del campo', () => {
    expect(terminaEnMoneda('Valor: USD ')).toBe(true);
    expect(terminaEnMoneda('valor: usd')).toBe(true);
    expect(terminaEnMoneda('US$ ')).toBe(true);
    expect(terminaEnMoneda('Total $ ')).toBe(true);
    expect(terminaEnMoneda('son dólares  ')).toBe(true);
    expect(terminaEnMoneda('Valor mensual: ')).toBe(false);
    expect(formatearDinero('1250', false)).toBe('1.250,00');
    const f = valorParaDocumento({ clientFieldKey: 'contrato:valorTotal' }, '1250') as (antes: string) => string;
    expect(f('Total: USD ')).toBe('1.250,00');
    expect(f('Total: ')).toBe('USD 1.250,00');
  });
  it('solo da formato a los campos de fecha y de valor', () => {
    expect(valorParaDocumento({ fieldType: 'DATE' }, '2026-12-01')).toBe('1 de diciembre de 2026');
    expect((valorParaDocumento({ clientFieldKey: 'contrato:valorMensual' }, '1250') as (a: string) => string)('')).toBe('USD 1.250,00');
    expect(valorParaDocumento({ fieldType: 'TEXT' }, '1250')).toBe('1250');
    expect(valorParaDocumento({ clientFieldKey: 'contrato:servicios' }, ['A', 'B'])).toEqual(['A', 'B']);
  });
});
