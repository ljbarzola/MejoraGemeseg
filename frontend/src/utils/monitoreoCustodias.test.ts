import { describe, expect, it } from 'vitest';
import { duracionCorta, haceTexto } from './monitoreoCustodias';

describe('duracionCorta', () => {
  it('usa minutos, luego horas y al final días', () => {
    expect(duracionCorta(45)).toBe('45 min');
    expect(duracionCorta(65)).toBe('1 h 05 min');
    expect(duracionCorta(667)).toBe('11 h');
    expect(duracionCorta(60 * 49)).toBe('2 d');
  });
  it('no devuelve negativos', () => {
    expect(duracionCorta(-5)).toBe('0 min');
  });
});

describe('haceTexto', () => {
  it('«hace 667 min» se lee «hace 11 h»', () => {
    expect(haceTexto(0, 667 * 60_000)).toBe('hace 11 h');
  });
});
