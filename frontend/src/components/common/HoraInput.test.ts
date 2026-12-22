import { describe, expect, it } from 'vitest';
import { normalizarHora } from './HoraInput';

describe('hora de 24 horas', () => {
  it('completa y valida', () => {
    expect(normalizarHora('1430')).toBe('14:30');
    expect(normalizarHora('9:05')).toBe('09:05');
    expect(normalizarHora('0905')).toBe('09:05');
    expect(normalizarHora('')).toBe('');
  });
  it('rechaza horas imposibles', () => {
    expect(normalizarHora('2460')).toBeNull();
    expect(normalizarHora('25:00')).toBeNull();
    expect(normalizarHora('12:75')).toBeNull();
    expect(normalizarHora('abc')).toBeNull();
  });
});
