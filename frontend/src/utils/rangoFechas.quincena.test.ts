import { describe, expect, it } from 'vitest';
import { atajoDeRango, etiquetaAtajo, rangoDeAtajo } from './rangoFechas';

describe('atajo «Esta quincena»', () => {
  it('del 1 al 15', () => {
    expect(rangoDeAtajo('quincena', '2026-12-01')).toEqual({ desde: '2026-12-01', hasta: '2026-12-15' });
    expect(rangoDeAtajo('quincena', '2026-12-15')).toEqual({ desde: '2026-12-01', hasta: '2026-12-15' });
  });

  it('del 16 a fin de mes, también en febrero', () => {
    expect(rangoDeAtajo('quincena', '2026-12-16')).toEqual({ desde: '2026-12-16', hasta: '2026-12-31' });
    expect(rangoDeAtajo('quincena', '2027-02-28')).toEqual({ desde: '2027-02-16', hasta: '2027-02-28' });
    expect(rangoDeAtajo('quincena', '2028-02-20')).toEqual({ desde: '2028-02-16', hasta: '2028-02-29' });
  });

  it('dice qué días abarca', () => {
    expect(etiquetaAtajo('quincena', '2026-12-29')).toBe('Esta quincena · 16–31 dic');
  });

  it('no cambia los demás atajos y se reconoce al volver del rango', () => {
    expect(rangoDeAtajo('mes', '2026-12-29')).toEqual({ desde: '2026-12-01', hasta: '2026-12-31' });
    const r = rangoDeAtajo('quincena');
    expect(atajoDeRango(r.desde, r.hasta)).toBe('quincena');
  });
});
