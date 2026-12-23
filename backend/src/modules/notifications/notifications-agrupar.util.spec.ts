import { agruparNotificaciones, type FilaNotificacion } from './notifications-agrupar.util';

const fila = (id: number, over: Partial<FilaNotificacion> = {}): FilaNotificacion => ({
  id,
  title: 'Custodia sin iniciar',
  message: 'GEM-0004 sigue sin iniciar',
  link: '/custodias/monitoreo',
  leida: false,
  createdAt: new Date(2026, 11, 22, 10, 0, 0 - id),
  ...over,
});

describe('agruparNotificaciones', () => {
  it('junta los avisos idénticos en uno solo con su contador', () => {
    const r = agruparNotificaciones([fila(4), fila(3), fila(2), fila(1)]);
    expect(r).toHaveLength(1);
    expect(r[0].cantidad).toBe(4);
    expect(r[0].ids).toEqual([4, 3, 2, 1]);
    expect(r[0].id).toBe(4);
  });

  it('no junta avisos con otro texto o enlace y conserva el orden', () => {
    const r = agruparNotificaciones([
      fila(5, { message: 'GEM-0009 sigue sin iniciar' }),
      fila(4),
      fila(3, { link: null }),
      fila(2),
    ]);
    expect(r.map((x) => [x.id, x.cantidad])).toEqual([[5, 1], [4, 2], [3, 1]]);
  });

  it('el grupo está sin leer si alguna de sus filas lo está', () => {
    const r = agruparNotificaciones([fila(3, { leida: true }), fila(2, { leida: false }), fila(1, { leida: true })]);
    expect(r[0].leida).toBe(false);
    const todas = agruparNotificaciones([fila(2, { leida: true }), fila(1, { leida: true })]);
    expect(todas[0].leida).toBe(true);
  });

  it('una lista vacía da una lista vacía', () => {
    expect(agruparNotificaciones([])).toEqual([]);
  });
});
