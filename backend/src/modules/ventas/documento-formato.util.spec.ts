import { claveContratoDe, formatearDinero, formatearFechaLarga, terminaEnMoneda, valorParaDocumento } from './documento-formato.util';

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
  it('lee el valor tecleado de varias formas', () => {
    for (const v of ['1250', '1.250,00', '1,250.00', '$1250', 'USD 1250', '1.250']) expect(formatearDinero(v, false)).toBe('1.250,00');
    expect(formatearDinero('1250,5', false)).toBe('1.250,50');
  });
  it('reconoce por el nombre los campos de una plantilla sin «Datos del contrato» configurado', () => {
    const c = (variableName: string, fieldType = 'TEXT', extra: object = {}) => claveContratoDe({ variableName, label: variableName.split('.').pop(), fieldType, ...extra });
    expect(c('Contrato.Servicios contratados')).toBe('contrato:servicios');
    expect(c('Contrato.Valor Mensual del Servicio')).toBe('contrato:valorMensual');
    expect(c('Contrato.Valor Mensual del Servicio(letras)')).toBe('contrato:valorMensualLetras');
    expect(c('Contrato.Valor Total en letras')).toBe('contrato:valorTotalLetras');
    expect(c('Contrato.Fecha de Inicio', 'DATE')).toBe('contrato:fechaInicio');
    expect(c('Contrato.Fecha de Emisión', 'DATE')).toBeNull();
    expect(c('Anexos.Servicios Contratados', 'TABLE')).toBeNull();
    expect(c('Cliente.Nombre/Razón Social', 'TEXT', { clientFieldKey: 'name' })).toBeNull();
    // La configuración explícita manda sobre el nombre.
    expect(c('Contrato.Valor Mensual del Servicio', 'TEXT', { clientFieldKey: 'contrato:valorTotal' })).toBe('contrato:valorTotal');
  });
  it('da formato de dinero al campo reconocido por su nombre', () => {
    const f = valorParaDocumento({ variableName: 'Contrato.Valor Mensual del Servicio', fieldType: 'TEXT' }, '1.250,00') as (a: string) => string;
    expect(f('Valor: ')).toBe('USD 1.250,00');
    expect(f('Valor: USD ')).toBe('1.250,00');
    expect(valorParaDocumento({ variableName: 'Contrato.Servicios contratados', fieldType: 'TEXT' }, 'A, B')).toBe('A, B');
  });
});
