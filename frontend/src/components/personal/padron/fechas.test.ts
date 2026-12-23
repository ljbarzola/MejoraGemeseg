import { afterEach, describe, expect, it } from 'vitest';
import { diaDe, diaLegible, duracionLegible, fechaDia } from './fechas';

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

describe('fechaDia (campos de solo día, sin desfase por zona horaria)', () => {
  const zona = process.env.TZ;
  afterEach(() => { process.env.TZ = zona; });

  it('31/12/2026 guardado a medianoche UTC se ve 31/12/2026, no 30/12', () => {
    expect(fechaDia('2026-12-31T00:00:00.000Z')).toBe('31/12/2026');
    expect(diaDe('2026-12-31T00:00:00.000Z')).toBe('2026-12-31');
    expect(fechaDia('2026-09-23T00:00:00.000Z')).toBe('23/09/2026');
  });
  it('da lo mismo en Ecuador (UTC-5) que en una zona al este', () => {
    for (const tz of ['America/Guayaquil', 'America/Los_Angeles', 'Asia/Tokyo', 'UTC']) {
      process.env.TZ = tz;
      expect(fechaDia('2026-12-31T00:00:00.000Z')).toBe('31/12/2026');
      expect(fechaDia(new Date('2026-01-01T00:00:00.000Z'))).toBe('01/01/2026');
    }
  });
  it('acepta «AAAA-MM-DD» y no rompe con vacíos o texto malo', () => {
    expect(fechaDia('2026-12-31')).toBe('31/12/2026');
    expect(fechaDia(null)).toBe('—');
    expect(fechaDia('no es fecha')).toBe('—');
    expect(diaLegible(diaDe(undefined))).toBe('—');
  });
});
