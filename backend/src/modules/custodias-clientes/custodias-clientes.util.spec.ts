import { problemaCorreoCliente, problemaRucCliente, problemaTelefonoCliente } from './custodias-clientes.util';

describe('validaciones de clientes de Custodias', () => {
  it('el dato vacío no es un error', () => {
    expect(problemaRucCliente('')).toBeNull();
    expect(problemaRucCliente(null)).toBeNull();
    expect(problemaTelefonoCliente(undefined)).toBeNull();
    expect(problemaCorreoCliente('  ')).toBeNull();
  });

  it('rechaza el RUC «abc123» y los de largo equivocado', () => {
    expect(problemaRucCliente('abc123')).toBeTruthy();
    expect(problemaRucCliente('099999999')).toBeTruthy();
    expect(problemaRucCliente('17900123450010')).toBeTruthy();
  });

  it('acepta un RUC de 13 números', () => {
    expect(problemaRucCliente('1790012345001')).toBeNull();
  });

  it('valida teléfono y correo', () => {
    expect(problemaTelefonoCliente('xx')).toBeTruthy();
    expect(problemaTelefonoCliente('0991234567')).toBeNull();
    expect(problemaCorreoCliente('noesmail')).toBeTruthy();
    expect(problemaCorreoCliente('ux@ejemplo.com')).toBeNull();
  });
});
