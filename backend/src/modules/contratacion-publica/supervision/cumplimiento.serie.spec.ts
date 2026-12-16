import { serieDelPeriodo, unidadDeSerie } from './cumplimiento.service';

describe('serie del tablero de cumplimiento', () => {
  it('elige día, semana o mes según el largo del periodo', () => {
    expect(unidadDeSerie(7)).toBe('dia');
    expect(unidadDeSerie(30)).toBe('semana');
    expect(unidadDeSerie(90)).toBe('semana');
    expect(unidadDeSerie(180)).toBe('mes');
  });

  it('7 días: un tramo por día hasta ayer', () => {
    const s = serieDelPeriodo('2026-12-09', '2026-12-16', 7);
    expect(s).toHaveLength(7);
    expect(s[0]).toMatchObject({ inicio: '2026-12-09', fin: '2026-12-09' });
    expect(s[6]).toMatchObject({ inicio: '2026-12-15', fin: '2026-12-15' });
  });

  it('30 días: semanas de lunes a domingo recortadas al periodo', () => {
    // 16/11/2026 es lunes; ayer es martes 15/12.
    const s = serieDelPeriodo('2026-11-16', '2026-12-16', 30);
    expect(s[0]).toMatchObject({ inicio: '2026-11-16', fin: '2026-11-22' });
    expect(s[s.length - 1]).toMatchObject({ inicio: '2026-12-14', fin: '2026-12-15' });
    expect(s).toHaveLength(5);
  });

  it('6 meses: el primer mes empieza donde empieza el periodo', () => {
    const s = serieDelPeriodo('2026-06-19', '2026-12-16', 180);
    expect(s[0]).toMatchObject({ inicio: '2026-06-19', fin: '2026-06-30' });
    expect(s[s.length - 1]).toMatchObject({ inicio: '2026-12-01', fin: '2026-12-15' });
    expect(s).toHaveLength(7);
  });
});
