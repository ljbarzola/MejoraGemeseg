import { armaSirve, planDotacion, type FilaGuardada } from './inventario-dotacion.util';

const fila = (x: Partial<FilaGuardada>): FilaGuardada => ({ id: 1, contratoId: 1, puestoId: 10, articulo: 'ARMA', categoria: null, clase: null, armaId: null, cantidad: 1, serie: null, origen: 'REQUISITO', ...x });
const arma = { id: 5, contratoId: 1, puestoId: 10, categoria: 'LETAL', clase: 'PISTOLA' };
const puestos = new Map([[10, 1]]);

describe('planDotacion', () => {
  it('un arma entregada completa la fila vacía que la pide, y si no hay ninguna entra como fila nueva', () => {
    expect(planDotacion([fila({ clase: 'PISTOLA' })], [arma], [], puestos).ligar).toEqual([{ id: 1, armaId: 5 }]);
    expect(planDotacion([fila({ clase: 'ESCOPETA' })], [arma], [], puestos).insertar).toHaveLength(1);
  });
  it('al devolver el arma, el requisito queda sin serie y la fila nacida de la entrega se quita', () => {
    expect(planDotacion([fila({ armaId: 5 })], [], [], puestos).desligar).toEqual([1]);
    expect(planDotacion([fila({ armaId: 5, origen: 'ENTREGA' })], [], [], puestos).borrar).toEqual([1]);
  });
  it('una fila recién agregada no absorbe lo que ya estaba en el listado', () => {
    const filas = [fila({ id: 1, articulo: 'CHALECO', origen: 'ENTREGA' }), fila({ id: 2, articulo: 'CHALECO' })];
    const plan = planDotacion(filas, [], [{ contratoId: 1, puestoId: 10, articulo: 'CHALECO', cantidad: 1 }], puestos);
    expect(plan).toEqual({ borrar: [], desligar: [], ligar: [], cantidades: [], insertar: [] });
  });
  it('NO_LETAL admite traumática', () => {
    expect(armaSirve({ categoria: 'NO_LETAL', clase: null }, { categoria: 'TRAUMATICA', clase: 'PISTOLA' })).toBe(true);
    expect(armaSirve({ categoria: 'NO_LETAL', clase: null }, arma)).toBe(false);
  });
});
