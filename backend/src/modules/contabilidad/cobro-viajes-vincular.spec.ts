import { CobroViajesService } from './cobro-viajes.service';

/** El bloqueo de viajes facturados o pagados también rige al vincular el cliente desde Contabilidad. */
describe('CobroViajesService.vincularCliente', () => {
  const armar = (fila: { clienteId: number | null; conFactura: boolean; numero: string | null; pagado: boolean }) => {
    const prisma = {
      custodia: { findMany: jest.fn().mockResolvedValue([{ id: 1, cliente: 'EJEMPLO' }]) },
      salesClient: { findFirst: jest.fn().mockResolvedValue({ id: 9, name: 'EJEMPLO Nuevo' }) },
      $queryRaw: jest.fn().mockResolvedValue([fila]),
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
    const servicio = new CobroViajesService(prisma as never, {} as never, {} as never);
    return { prisma, vincular: () => servicio.vincularCliente(1, 2, { custodiaIds: [1], salesClientId: 9 }) };
  };

  it.each([
    ['facturado', { clienteId: 5, conFactura: true, numero: '001-900-000000001', pagado: false }, 'anula la factura'],
    ['en un borrador', { clienteId: null, conFactura: true, numero: null, pagado: false }, 'quítalo de ese borrador'],
    ['pagado y con otro cliente', { clienteId: 5, conFactura: false, numero: null, pagado: true }, 'deshaz esos pagos'],
  ])('rechaza un viaje %s', async (_n, fila, texto) => {
    const { prisma, vincular } = armar(fila);
    await expect(vincular()).rejects.toThrow(texto);
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('deja ponerle cliente a un viaje pagado que no tenía ninguno', async () => {
    const { vincular } = armar({ clienteId: null, conFactura: false, numero: null, pagado: true });
    await expect(vincular()).resolves.toMatchObject({ salesClientId: 9 });
  });
});
