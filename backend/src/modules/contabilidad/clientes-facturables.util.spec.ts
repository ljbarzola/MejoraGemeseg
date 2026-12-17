import { clientesFacturablesWhere } from './clientes-facturables.util';

describe('clientesFacturablesWhere', () => {
  it('deja pasar ACEPTADO, los creados solo con datos (sin etapa) y los que tienen contrato', () => {
    const w = clientesFacturablesWhere([]);
    expect(w.OR).toEqual([{ status: 'ACEPTADO' }, { status: null }, { contracts: { some: {} } }]);
  });

  it('suma a quien ya tiene custodias o facturas emitidas, aunque esté en otra etapa', () => {
    const w = clientesFacturablesWhere([7, 9]);
    expect(w.OR).toContainEqual({ id: { in: [7, 9] } });
  });

  it('no incluye ninguna condición por etapas de posible cliente', () => {
    const texto = JSON.stringify(clientesFacturablesWhere([3]));
    for (const etapa of ['RECIBIDO', 'RECHAZADO', 'COTIZADO', 'CONTACTADO']) expect(texto).not.toContain(etapa);
  });
});
