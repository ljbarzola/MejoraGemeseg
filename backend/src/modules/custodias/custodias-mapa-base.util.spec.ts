import { metrosPorPx, mundoPx, planearMapaBase } from './custodias-mapa-base.util';

describe('mapa base del PDF', () => {
  it('mundoPx pone el cruce 0,0 en el centro del mundo', () => {
    const p = mundoPx(0, 0, 1);
    expect(p.x).toBeCloseTo(256, 3);
    expect(p.y).toBeCloseTo(256, 3);
  });

  it('metrosPorPx en el ecuador a zoom 0 es el del mundo completo', () => {
    expect(metrosPorPx(0, 0)).toBeCloseTo(156543.03, 1);
  });

  it('elige un zoom en que caben los puntos y pide pocas teselas', () => {
    const plan = planearMapaBase(
      [{ lat: -2.19, lng: -79.89 }, { lat: -2.44, lng: -79.52 }],
      { ancho: 532, alto: 440, margen: 40 },
    );
    expect(plan).not.toBeNull();
    expect(plan!.z).toBeGreaterThan(8);
    expect(plan!.teselas.length).toBeLessThanOrEqual(36);
    // Todas las teselas del plan existen en ese zoom.
    for (const t of plan!.teselas) {
      expect(t.x).toBeGreaterThanOrEqual(0);
      expect(t.x).toBeLessThan(2 ** plan!.z);
    }
  });

  it('un solo punto usa el zoom máximo (16) y devuelve teselas', () => {
    const plan = planearMapaBase([{ lat: -2.19, lng: -79.89 }], { ancho: 532, alto: 440, margen: 40 });
    expect(plan!.z).toBe(16);
    expect(plan!.teselas.length).toBeGreaterThan(0);
  });

  it('sin puntos no hay plan', () => {
    expect(planearMapaBase([], { ancho: 100, alto: 100, margen: 10 })).toBeNull();
  });
});
