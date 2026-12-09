import { describe, it, expect } from 'vitest';
import { claveContratoDe } from './contratoPlantilla';
import { dineroEnLetras, numeroDeDinero } from './numeroEnLetras';

describe('contratoPlantilla', () => {
  it('reconoce por el nombre los campos de una plantilla sin «Datos del contrato» configurado', () => {
    const c = (variableName: string, fieldType = 'TEXT', extra: object = {}) => claveContratoDe({ variableName, label: variableName.split('.').pop(), fieldType, ...extra });
    expect(c('Contrato.Servicios contratados')).toBe('contrato:servicios');
    expect(c('Contrato.Valor Mensual del Servicio')).toBe('contrato:valorMensual');
    expect(c('Contrato.Valor Mensual del Servicio(letras)')).toBe('contrato:valorMensualLetras');
    expect(c('Contrato.Valor Total en letras')).toBe('contrato:valorTotalLetras');
    expect(c('Contrato.Fecha de Emisión', 'DATE')).toBeNull();
    expect(c('Anexos.Servicios Contratados', 'TABLE')).toBeNull();
    expect(c('Cliente.Nombre/Razón Social', 'TEXT', { clientFieldKey: 'name' })).toBeNull();
    expect(c('Contrato.Valor Mensual del Servicio', 'TEXT', { clientFieldKey: 'contrato:valorTotal' })).toBe('contrato:valorTotal');
  });
  it('lee el valor tecleado de varias formas', () => {
    for (const v of ['1250', '1.250,00', '1,250.00', '$1250', 'USD 1250', '1.250']) expect(numeroDeDinero(v)).toBe(1250);
    expect(numeroDeDinero('1250,5')).toBe(1250.5);
    expect(numeroDeDinero('abc')).toBeNull();
    expect(dineroEnLetras('1.250,00')).toBe('UN MIL DOSCIENTOS CINCUENTA 00/100 DÓLARES DE LOS ESTADOS UNIDOS DE AMÉRICA');
  });
});
