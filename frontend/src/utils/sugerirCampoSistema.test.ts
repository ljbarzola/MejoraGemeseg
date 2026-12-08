import { describe, expect, it } from 'vitest';
import { sugerirCampoSistema, type CandidatoCampo } from './sugerirCampoSistema';

// Lista parecida a la que entrega GET /personal/contracts/system-fields, con
// los campos que la usuaria creó en la ficha del guardia como parche
// (Año, Día, Mes, Ciudad): en un contrato esos nombres son del contrato.
const CANDIDATOS: CandidatoCampo[] = [
  { code: 'NOMBRE', label: 'Nombre completo' },
  { code: 'CEDULA', label: 'Cédula' },
  { code: 'TELEFONO', label: 'Teléfono' },
  { code: 'DIRECCION', label: 'Dirección' },
  { code: 'FECHA_NACIMIENTO', label: 'Fecha de nacimiento' },
  { code: 'PUESTO', label: 'Puesto' },
  { code: 'SALARIO', label: 'Salario' },
  { code: 'FECHA_INICIO', label: 'Fecha de hoy' },
  { code: 'FECHA_LETRAS', label: 'Fecha en letras' },
  { code: 'DIA', label: 'Día' },
  { code: 'MES', label: 'Mes (número)' },
  { code: 'MES_LETRAS', label: 'Mes (en letras)' },
  { code: 'ANIO', label: 'Año' },
  { code: 'CIUDAD_FIRMA', label: 'Ciudad de firma' },
  { code: 'EMPRESA', label: 'Empresa' },
  { code: 'EMPRESA_RUC', label: 'RUC de la empresa' },
  { code: 'EMPRESA_REPRESENTANTE', label: 'Representante legal' },
  { code: 'CAMPO:anio', label: 'Año', personalizado: true },
  { code: 'CAMPO:dia', label: 'Día', personalizado: true },
  { code: 'CAMPO:mes', label: 'Mes', personalizado: true },
  { code: 'CAMPO:ciudad', label: 'Ciudad', personalizado: true },
  { code: 'CAMPO:talla', label: 'Talla de uniforme', personalizado: true },
];

const CASOS: Array<[string, string | undefined, string | null]> = [
  ['DIA', undefined, 'DIA'],
  ['Día', undefined, 'DIA'],
  ['dia_de_hoy', undefined, 'DIA'],
  ['DIA_FIRMA', undefined, 'DIA'],
  ['MES', undefined, 'MES_LETRAS'],
  ['mes_numero', undefined, 'MES'],
  ['MES_EN_NUMERO', undefined, 'MES'],
  ['ANO', undefined, 'ANIO'],
  ['AÑO', undefined, 'ANIO'],
  ['ANIO', undefined, 'ANIO'],
  ['FECHA_EN_LETRAS', undefined, 'FECHA_LETRAS'],
  ['FECHA_LETRAS', undefined, 'FECHA_LETRAS'],
  ['FECHA', undefined, 'FECHA_INICIO'],
  ['FECHA_ACTUAL', undefined, 'FECHA_INICIO'],
  ['FECHA_DE_HOY', undefined, 'FECHA_INICIO'],
  ['FECHA_DE_FIRMA', undefined, 'FECHA_INICIO'],
  ['FECHA_NACIMIENTO', undefined, 'FECHA_NACIMIENTO'],
  ['CIUDAD', undefined, 'CIUDAD_FIRMA'],
  ['CIUDAD_DE_FIRMA', undefined, 'CIUDAD_FIRMA'],
  ['LUGAR', undefined, 'CIUDAD_FIRMA'],
  ['CIUDAD_DE_NACIMIENTO', undefined, null],
  ['CIUDAD_RESIDENCIA', undefined, null],
  ['CIUDAD_DOMICILIO', undefined, null],
  ['RUC', undefined, 'EMPRESA_RUC'],
  ['RUC_EMPRESA', undefined, 'EMPRESA_RUC'],
  ['REPRESENTANTE_LEGAL', undefined, 'EMPRESA_REPRESENTANTE'],
  ['REPRESENTANTE', undefined, 'EMPRESA_REPRESENTANTE'],
  ['NOMBRE_REPRESENTANTE_LEGAL', undefined, 'EMPRESA_REPRESENTANTE'],
  ['TELEFONO_REPRESENTANTE', undefined, null],
  ['CEDULA_REPRESENTANTE_LEGAL', undefined, null],
  ['CEDULA', undefined, 'CEDULA'],
  ['TELEFONO', undefined, 'TELEFONO'],
  ['TALLA_DE_UNIFORME', undefined, 'CAMPO:talla'],
  ['X1', 'Observaciones', null],
];

describe('sugerirCampoSistema', () => {
  it.each(CASOS)('%s (%s) -> %s', (variable, etiqueta, esperado) => {
    expect(sugerirCampoSistema(variable, etiqueta, CANDIDATOS)).toBe(esperado);
  });

  it('funciona sin lista de candidatos (aún no cargó del servidor)', () => {
    expect(sugerirCampoSistema('DIA')).toBe('DIA');
    expect(sugerirCampoSistema('CEDULA')).toBe('CEDULA');
  });

  it('no sugiere un dato del contrato que el servidor no ofrece', () => {
    const sinContrato = CANDIDATOS.filter((c) => c.code !== 'DIA');
    // Cae al campo «Día» de la ficha si existe, nunca a un código que no está en la lista.
    expect(sugerirCampoSistema('DIA', undefined, sinContrato)).toBe('CAMPO:dia');
    expect(sugerirCampoSistema('DIA', undefined, sinContrato.filter((c) => !c.personalizado))).toBeNull();
  });
});
