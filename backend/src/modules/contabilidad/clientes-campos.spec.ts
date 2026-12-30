import { valorDeCampo } from './clientes-campos.service';

const campo = (tipo: 'TEXTO' | 'NUMERO' | 'FECHA' | 'LISTA' | 'SI_NO', opciones: string[] = []) => ({ nombre: 'EJEMPLO', tipo, opciones });

describe('Campos propios de Contabilidad para clientes', () => {
  it('vacío es «sin dato» en cualquier tipo', () => {
    expect(valorDeCampo(campo('NUMERO'), '  ')).toBe('');
    expect(valorDeCampo(campo('FECHA'), null)).toBe('');
  });

  it('valida cada tipo', () => {
    expect(valorDeCampo(campo('NUMERO'), '30,5')).toBe('30.5');
    expect(valorDeCampo(campo('FECHA'), '2026-02-28')).toBe('2026-02-28');
    expect(valorDeCampo(campo('LISTA', ['A', 'B']), 'B')).toBe('B');
    expect(valorDeCampo(campo('SI_NO'), 'Sí')).toBe('Sí');
    expect(() => valorDeCampo(campo('NUMERO'), 'abc')).toThrow('debe ser un número');
    expect(() => valorDeCampo(campo('FECHA'), '2026-02-30')).toThrow('fecha válida');
    expect(() => valorDeCampo(campo('LISTA', ['A']), 'Z')).toThrow('opciones');
    expect(() => valorDeCampo(campo('TEXTO'), { a: 1 })).toThrow('no es válido');
  });
});
