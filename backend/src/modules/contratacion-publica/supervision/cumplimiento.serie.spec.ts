import { serieDelPeriodo, unidadDeSerie } from './cumplimiento.service';

describe('serie del tablero de cumplimiento', () => {
  it('elige día, semana o mes según el largo del periodo', () => {
    expect(unidadDeSerie(7)).toBe('dia');
    expect(unidadDeSerie(30)).toBe('semana');
    expect(unidadDeSerie(90)).toBe('semana');
    expect(unidadDeSerie(180)).toBe('mes');
  });

  it('7 días: un tramo por día hasta hoy (incluido)', () => {
    const s = serieDelPeriodo('2026-12-10', '2026-12-16', 7);
    expect(s).toHaveLength(7);
    expect(s[0]).toMatchObject({ inicio: '2026-12-10', fin: '2026-12-10' });
    expect(s[6]).toMatchObject({ inicio: '2026-12-16', fin: '2026-12-16' });
  });

  it('30 días: semanas de lunes a domingo recortadas al periodo', () => {
    // 17/11/2026 es martes; hoy es miércoles 16/12.
    const s = serieDelPeriodo('2026-11-17', '2026-12-16', 30);
    expect(s[0]).toMatchObject({ inicio: '2026-11-17', fin: '2026-11-22' });
    expect(s[s.length - 1]).toMatchObject({ inicio: '2026-12-14', fin: '2026-12-16' });
    expect(s).toHaveLength(5);
  });

  it('6 meses: el primer mes empieza donde empieza el periodo', () => {
    const s = serieDelPeriodo('2026-06-20', '2026-12-16', 180);
    expect(s[0]).toMatchObject({ inicio: '2026-06-20', fin: '2026-06-30' });
    expect(s[s.length - 1]).toMatchObject({ inicio: '2026-12-01', fin: '2026-12-16' });
    expect(s).toHaveLength(7);
  });
});
