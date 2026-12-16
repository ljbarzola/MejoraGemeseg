import { acumuladoAnio, cifraDelMes, mesCorto } from './cp-economista.util';

// Facturación real vs. proyección (decisión de la dueña, 2026-12-16): las cifras deben cuadrar con el informe validado del área
// (enero–noviembre 2026 facturado; diciembre = proyección aparte).
const FACTURADO_2026: [string, number][] = [
  ['2026-01', 123913.78], ['2026-02', 130217.52], ['2026-03', 136044.75], ['2026-04', 142308.18], ['2026-05', 143884.92],
  ['2026-06', 156409.69], ['2026-07', 185976.95], ['2026-08', 180785.53], ['2026-09', 150225.1], ['2026-10', 144463.71],
  ['2026-11', 190702.4],
];
const facturado = new Map(FACTURADO_2026);
const calcular = () => 222676.35;

describe('cifraDelMes', () => {
  it('mes cerrado sin filtros: lo facturado', () => {
    expect(cifraDelMes('2026-11', '2026-12', true, facturado, calcular)).toEqual({ valor: 190702.4, origen: 'real' });
  });
  it('mes cerrado sin dato cargado: null («sin dato»), no el cálculo', () => {
    expect(cifraDelMes('2025-12', '2026-12', true, facturado, calcular)).toEqual({ valor: null, origen: 'sin_dato' });
  });
  it('mes cerrado con filtros: el cálculo con las órdenes', () => {
    expect(cifraDelMes('2026-11', '2026-12', false, facturado, () => 1000)).toEqual({ valor: 1000, origen: 'calculado' });
  });
  it('mes en curso: proyección con las órdenes aunque hubiera dato', () => {
    expect(cifraDelMes('2026-12', '2026-12', true, new Map([['2026-12', 5]]), calcular)).toEqual({ valor: 222676.35, origen: 'estimado' });
  });
});

describe('acumuladoAnio', () => {
  const meses = [...FACTURADO_2026.map(([m]) => m), '2026-12'].map((m) => ({ mes: m, etiqueta: mesCorto(m), ...cifraDelMes(m, '2026-12', true, facturado, calcular) }));
  const a = acumuladoAnio(meses);
  it('acumulado y promedio ene–nov iguales al informe validado; la proyección no se suma', () => {
    expect(a.total).toBe(1684932.53);
    expect(a.promedio).toBe(153175.68);
    expect(a.meses).toBe(11);
    expect(a.desde).toBe('2026-01');
    expect(a.hasta).toBe('2026-11');
    expect(a.estimado).toEqual({ mes: '2026-12', valor: 222676.35 });
    expect(a.pico?.valor).toBe(190702.4);
    expect(a.real).toBe(true);
    expect(a.sinDato).toEqual([]);
  });
  it('un mes sin dato no cuenta en el promedio y se informa', () => {
    const b = acumuladoAnio([{ mes: '2026-01', etiqueta: 'Ene 26', valor: null, origen: 'sin_dato' }, { mes: '2026-02', etiqueta: 'Feb 26', valor: 100, origen: 'real' }]);
    expect(b).toMatchObject({ total: 100, meses: 1, promedio: 100, sinDato: ['2026-01'] });
  });
});
