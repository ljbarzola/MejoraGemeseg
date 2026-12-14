import { describe, expect, it } from 'vitest';
import { duracionLegible } from './fechas';

describe('duracionLegible (tiempo en un puesto)', () => {
  it('menos de un mes se dice en días; el mismo día cuenta 1', () => {
    expect(duracionLegible('2026-12-01', '2026-12-13')).toBe('12 días');
    expect(duracionLegible('2026-12-14', '2026-12-14')).toBe('1 día');
  });
  it('meses completos y años', () => {
    expect(duracionLegible('2026-07-10', '2026-12-14')).toBe('5 meses');
    expect(duracionLegible('2024-09-20', '2026-12-14')).toBe('2 años 2 meses');
    expect(duracionLegible('2025-12-14', '2026-12-14')).toBe('1 año');
  });
  it('sin «hasta» cuenta hasta hoy y una fecha mala no rompe', () => {
    expect(duracionLegible('2026-10-14', null, '2026-12-14')).toBe('2 meses');
    expect(duracionLegible('x', null)).toBe('—');
  });
});
