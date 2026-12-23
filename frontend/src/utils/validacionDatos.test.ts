import { describe, expect, it } from 'vitest';
import {
  avisoCedula, avisoContenedor, avisoCorreo, avisoPlaca, avisoTelefono, digitoControlContenedor,
} from './validacionDatos';

describe('avisoPlaca', () => {
  it('acepta placas ecuatorianas con o sin guion y en minúsculas', () => {
    expect(avisoPlaca('ABC-1234')).toBeNull();
    expect(avisoPlaca('ABC1234')).toBeNull();
    expect(avisoPlaca('abc-123')).toBeNull();
    expect(avisoPlaca('GEM-101')).toBeNull();
    expect(avisoPlaca(' PBA 4521 ')).toBeNull();
  });
  it('acepta placas de moto', () => {
    expect(avisoPlaca('AB-123C')).toBeNull();
    expect(avisoPlaca('ab123c')).toBeNull();
  });
  it('un campo vacío no avisa', () => {
    expect(avisoPlaca('')).toBeNull();
    expect(avisoPlaca('   ')).toBeNull();
  });
  it('avisa de lo que no parece una placa', () => {
    expect(avisoPlaca('AB-12')).not.toBeNull();
    expect(avisoPlaca('1234-ABC')).not.toBeNull();
    expect(avisoPlaca('ABCD-1234')).not.toBeNull();
    expect(avisoPlaca('ABC-12345')).not.toBeNull();
  });
});

describe('avisoContenedor (ISO 6346)', () => {
  it('calcula bien el dígito de control de un contenedor conocido', () => {
    expect(digitoControlContenedor('CSQU305438')).toBe(3);
  });
  it('acepta un número válido, con o sin separadores y en minúsculas', () => {
    expect(avisoContenedor('CSQU3054383')).toBeNull();
    expect(avisoContenedor('csqu3054383')).toBeNull();
    expect(avisoContenedor('CSQU 305438-3')).toBeNull();
  });
  it('avisa cuando el dígito de control no cuadra', () => {
    expect(avisoContenedor('CSQU3054384')).toBe('El dígito de control (el último número) no cuadra: revisa que el número del contenedor esté completo, tal como está pintado en la puerta.');
  });
  it('avisa cuando el formato no es el de un contenedor', () => {
    expect(avisoContenedor('CSQX3054383')).not.toBeNull(); // la cuarta letra debe ser U, J o Z
    expect(avisoContenedor('CSQU30543')).not.toBeNull();
    expect(avisoContenedor('12345678901')).not.toBeNull();
  });
  it('un campo vacío no avisa', () => {
    expect(avisoContenedor('')).toBeNull();
  });
});

describe('avisoCedula', () => {
  it('acepta cédulas ecuatorianas válidas', () => {
    expect(avisoCedula('1710034065')).toBeNull();
    expect(avisoCedula('0901234567')).toBeNull();
    expect(avisoCedula('3012345678')).toBeNull(); // provincia 30 (ecuatorianos en el exterior)
    expect(avisoCedula('171003406-5')).toBeNull();
  });
  it('avisa si el dígito verificador no cuadra', () => {
    expect(avisoCedula('1710034066')).toMatch(/verificador/);
  });
  it('avisa si la provincia no existe', () => {
    expect(avisoCedula('2510034065')).toMatch(/provincia/);
    expect(avisoCedula('0010034065')).toMatch(/provincia/);
  });
  it('acepta cédulas con tercer número 6 («096…») si el dígito verificador cuadra', () => {
    expect(avisoCedula('0961234564')).toBeNull();
    expect(avisoCedula('1760034064')).toBeNull();
    expect(avisoCedula('1760034061')).toMatch(/verificador/);
  });
  it('avisa cuando solo hay números pero no son 10', () => {
    expect(avisoCedula('171003406')).not.toBeNull();
    expect(avisoCedula('17100340655')).not.toBeNull();
  });
  it('no dice nada de pasaportes, RUC ni claves internas', () => {
    expect(avisoCedula('AB123456')).toBeNull();
    expect(avisoCedula('ID-00123')).toBeNull();
    expect(avisoCedula('1710034065001')).toBeNull();
    expect(avisoCedula('')).toBeNull();
  });
});

describe('avisoTelefono', () => {
  it('acepta celulares y fijos de Ecuador', () => {
    expect(avisoTelefono('0991234567')).toBeNull();
    expect(avisoTelefono('099 123 4567')).toBeNull();
    expect(avisoTelefono('+593991234567')).toBeNull();
    expect(avisoTelefono('+593 99 123 4567')).toBeNull();
    expect(avisoTelefono('593991234567')).toBeNull();
    expect(avisoTelefono('02 234 5678')).toBeNull();
    expect(avisoTelefono('(04) 2345678')).toBeNull();
  });
  it('avisa de números que no cuadran', () => {
    expect(avisoTelefono('099123456')).not.toBeNull(); // falta un dígito
    expect(avisoTelefono('09912345678')).not.toBeNull(); // sobra un dígito
    expect(avisoTelefono('12345')).not.toBeNull();
    expect(avisoTelefono('0891234567')).not.toBeNull(); // 08 no es celular ni fijo
  });
  it('no revisa números de otro país escritos con +', () => {
    expect(avisoTelefono('+57 300 123 4567')).toBeNull();
  });
  it('un campo vacío no avisa', () => {
    expect(avisoTelefono('')).toBeNull();
  });
});

describe('avisoCorreo', () => {
  it('acepta correos normales', () => {
    expect(avisoCorreo('operaciones@gemeseg.com')).toBeNull();
    expect(avisoCorreo(' nombre.apellido@empresa.com.ec ')).toBeNull();
  });
  it('avisa de lo que no lo parece', () => {
    expect(avisoCorreo('operaciones@gemeseg')).not.toBeNull();
    expect(avisoCorreo('operaciones.gemeseg.com')).not.toBeNull();
    expect(avisoCorreo('a b@c.com')).not.toBeNull();
  });
  it('un campo vacío no avisa', () => {
    expect(avisoCorreo('')).toBeNull();
  });
});
