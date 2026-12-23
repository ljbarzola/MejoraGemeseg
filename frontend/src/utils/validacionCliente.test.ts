import { describe, expect, it } from 'vitest';
import { problemaCorreo, problemaRuc, problemaTelefono } from './validacionCliente';

describe('validación de clientes de Custodias', () => {
  it('acepta vacío (el dato es opcional)', () => {
    expect(problemaRuc('')).toBeNull();
    expect(problemaTelefono('  ')).toBeNull();
    expect(problemaCorreo('')).toBeNull();
  });
  it('rechaza el RUC «abc123» y los de largo equivocado', () => {
    expect(problemaRuc('abc123')).toMatch(/solo números/);
    expect(problemaRuc('099999999')).toMatch(/Faltan o sobran/);
    expect(problemaRuc('17900123450010')).toMatch(/Faltan o sobran/);
  });
  it('acepta un RUC de 13 números con establecimiento 001', () => {
    expect(problemaRuc('1790012345001')).toBeNull();
    expect(problemaRuc('1790012345 001')).toBeNull();
  });
  it('rechaza provincia fuera de rango y terminación 000', () => {
    expect(problemaRuc('9990012345001')).toMatch(/provincia/);
    expect(problemaRuc('1790012345000')).toMatch(/000/);
  });
  it('valida teléfono y correo', () => {
    expect(problemaTelefono('xx')).toMatch(/teléfono/);
    expect(problemaTelefono('0991234567')).toBeNull();
    expect(problemaTelefono('(04) 234-5678')).toBeNull();
    expect(problemaCorreo('noesmail')).toMatch(/correo/);
    expect(problemaCorreo('ux@ejemplo.com')).toBeNull();
  });
});
