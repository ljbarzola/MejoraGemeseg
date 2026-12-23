import { describe, it, expect } from 'vitest';
import { resultadoVisible } from './bitacoras';

describe('resultadoVisible: el color sigue la gravedad de lo que sigue abierto', () => {
  it('con un hallazgo grave abierto se queda en «Con errores»', () => expect(resultadoVisible('CON_ERRORES', 3, 1)).toBe('CON_ERRORES'));
  it('solo leves abiertos: «A revisar»', () => expect(resultadoVisible('CON_ERRORES', 2, 0)).toBe('A_REVISAR'));
  it('nada abierto: «Conforme»', () => expect(resultadoVisible('CON_ERRORES', 0, 0)).toBe('CONFORME'));
  it('los otros resultados no se tocan', () => {
    expect(resultadoVisible('CONFORME', 5, 0)).toBe('CONFORME');
    expect(resultadoVisible('A_REVISAR', 0, 0)).toBe('A_REVISAR');
  });
});
