import { puestosAlSalir } from './padron-puestos-salida.util';

const p = (entidad: string, desde: string, hasta: string | null) => ({ entidad, contrato: 'C1', puesto: 'Garita', desde, hasta });

describe('puestosAlSalir', () => {
  it('toma los puestos abiertos o vigentes el día de la salida', () => {
    expect(puestosAlSalir([p('A', '2026-01-01', null), p('B', '2026-01-01', '2026-02-01')], '2026-06-10').map((x) => x.entidad)).toEqual(['A']);
  });
  it('si ya se lo habían quitado, toma el último dentro del margen', () => {
    const r = puestosAlSalir([p('A', '2026-01-01', '2026-05-20'), p('B', '2026-01-01', '2026-06-01')], '2026-06-10');
    expect(r.map((x) => x.entidad)).toEqual(['B']);
  });
  it('no adivina: fuera del margen, o si empezó después, queda vacío', () => {
    expect(puestosAlSalir([p('A', '2026-01-01', '2026-03-01')], '2026-06-10')).toEqual([]);
    expect(puestosAlSalir([p('A', '2026-07-01', null)], '2026-06-10')).toEqual([]);
    expect(puestosAlSalir([], '2026-06-10')).toEqual([]);
  });
  it('no repite el mismo puesto', () => {
    expect(puestosAlSalir([p('A', '2026-01-01', null), p('A', '2026-02-01', null)], '2026-06-10')).toHaveLength(1);
  });
});
