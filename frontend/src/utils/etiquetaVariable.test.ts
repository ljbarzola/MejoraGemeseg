import { describe, expect, it } from 'vitest';
import { esEtiquetaCruda, etiquetaDeVariable, etiquetaLegible } from './etiquetaVariable';

describe('etiquetaDeVariable', () => {
  it('pasa a minúsculas, cambia _ por espacio y pone mayúscula inicial', () => {
    expect(etiquetaDeVariable('FECHA_EN_LETRAS')).toBe('Fecha en letras');
    expect(etiquetaDeVariable('REPRESENTANTE_LEGAL')).toBe('Representante legal');
    expect(etiquetaDeVariable('NOMBRE')).toBe('Nombre');
  });

  it('pone tildes y ñ en las palabras comunes', () => {
    expect(etiquetaDeVariable('ANIO')).toBe('Año');
    expect(etiquetaDeVariable('ANO')).toBe('Año');
    expect(etiquetaDeVariable('CEDULA')).toBe('Cédula');
    expect(etiquetaDeVariable('DIRECCION_DOMICILIO')).toBe('Dirección domicilio');
    expect(etiquetaDeVariable('NUMERO_DE_DIAS')).toBe('Número de días');
    expect(etiquetaDeVariable('RAZON_SOCIAL')).toBe('Razón social');
    expect(etiquetaDeVariable('CODIGO_AREA')).toBe('Código área');
  });

  it('deja las siglas en mayúsculas', () => {
    expect(etiquetaDeVariable('RUC')).toBe('RUC');
    expect(etiquetaDeVariable('EMPRESA_RUC')).toBe('Empresa RUC');
    expect(etiquetaDeVariable('CI')).toBe('CI');
  });

  it('acepta espacios, minúsculas y guiones bajos repetidos', () => {
    expect(etiquetaDeVariable('fecha  en__letras')).toBe('Fecha en letras');
    expect(etiquetaDeVariable('  ')).toBe('');
  });
});

describe('esEtiquetaCruda / etiquetaLegible', () => {
  it('detecta la etiqueta que es el nombre de la variable, con o sin guiones bajos', () => {
    expect(esEtiquetaCruda('ANIO', 'ANIO')).toBe(true);
    expect(esEtiquetaCruda('FECHA EN LETRAS', 'FECHA_EN_LETRAS')).toBe(true);
    expect(esEtiquetaCruda('FECHA_EN_LETRAS', 'FECHA_EN_LETRAS')).toBe(true);
    expect(esEtiquetaCruda('', 'ANIO')).toBe(true);
  });

  it('no toca una etiqueta que alguien ya escribió', () => {
    expect(esEtiquetaCruda('Año del contrato', 'ANIO')).toBe(false);
    expect(etiquetaLegible('Año del contrato', 'ANIO')).toBe('Año del contrato');
    expect(etiquetaLegible('Anio', 'ANIO')).toBe('Anio');
  });

  it('convierte en legible la que es cruda', () => {
    expect(etiquetaLegible('CEDULA', 'CEDULA')).toBe('Cédula');
    expect(etiquetaLegible('FECHA EN LETRAS', 'FECHA_EN_LETRAS')).toBe('Fecha en letras');
    expect(etiquetaLegible(null, 'RUC')).toBe('RUC');
  });
});
