import { describe, expect, it } from 'vitest';
import { fraseTop3 } from './informeComun';

describe('fraseTop3', () => {
  it('suma las tres primeras filas tal como se ven (redondeadas) y dice que es del mes', () => {
    const f = fraseTop3('diciembre', [{ pct: 20.04 }, { pct: 17.26 }, { pct: 15.3 }, { pct: 9 }], 53.5);
    expect(f).toContain('Las 3 primeras de diciembre suman el 52.6%');
    expect(f).toContain('En todo el año, las 3 mayores: 53.5%');
  });
  it('con menos de tres filas no falla', () => {
    expect(fraseTop3('diciembre', [{ pct: 100 }], 100)).toContain('suman el 100.0%');
    expect(fraseTop3('diciembre', [], 0)).toContain('suman el 0.0%');
  });
});
