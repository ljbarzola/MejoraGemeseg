import { FacturacionService } from './facturacion.service';

describe('FacturacionService.buscarClientes (solo quien se puede facturar)', () => {
  function armar(custodias: { clienteId: number }[] = [], facturas: { id: number }[] = []) {
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma: any = {
      salesClient: { findMany },
      custodia: { findMany: jest.fn().mockResolvedValue(custodias) },
      $queryRaw: jest.fn().mockResolvedValue(facturas),
    };
    return { servicio: new FacturacionService(prisma, {} as any), findMany };
  }

  it('filtra en la consulta: ACEPTADO, sin etapa, con contrato, con custodias o con facturas emitidas', async () => {
    const { servicio, findMany } = armar([{ clienteId: 5 }, { clienteId: 5 }], [{ id: 8 }]);
    await servicio.buscarClientes(1, '');
    const where = findMany.mock.calls[0][0].where;
    expect(where.companyId).toBe(1);
    const or = where.AND[0].OR;
    expect(or).toContainEqual({ status: 'ACEPTADO' });
    expect(or).toContainEqual({ status: null });
    expect(or).toContainEqual({ contracts: { some: {} } });
    expect(or).toContainEqual({ id: { in: expect.arrayContaining([5, 8]) } });
    expect(where.AND).toHaveLength(1); // sin texto no hay condición de búsqueda
  });

  it('con texto, añade la búsqueda por nombre, razón social o RUC sin perder el filtro de etapas', async () => {
    const { servicio, findMany } = armar();
    await servicio.buscarClientes(1, '  vending ');
    const where = findMany.mock.calls[0][0].where;
    expect(where.AND).toHaveLength(2);
    expect(where.AND[0].OR).toContainEqual({ status: 'ACEPTADO' });
    expect(where.AND[1].OR[0]).toEqual({ name: { contains: 'vending', mode: 'insensitive' } });
  });

  it('un prospecto no entra por ninguna rama del filtro', async () => {
    const { servicio, findMany } = armar();
    await servicio.buscarClientes(1, 'x');
    const ramas: any[] = findMany.mock.calls[0][0].where.AND[0].OR;
    expect(ramas.some((r) => r.status === 'RECIBIDO' || r.status === 'RECHAZADO')).toBe(false);
  });
});
