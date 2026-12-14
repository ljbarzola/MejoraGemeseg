import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { VentasService } from './ventas.service';

// Quién ve y toca qué en Planificación y Campo (2026-12-14): ADMIN y MANAGER ven las visitas de todos los
// vendedores de SU empresa; un vendedor solo las suyas, mande lo que mande en `userId`.
describe('VentasService — alcance de las visitas por rol', () => {
  let prisma: any;
  let servicio: VentasService;

  const vendedor = { userId: 7, role: 'EMPLOYEE' };
  const gerente = { userId: 2, role: 'MANAGER' };
  const admin = { userId: 1, role: 'ADMIN' };

  beforeEach(() => {
    prisma = {
      clientVisit: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        update: jest.fn(),
        delete: jest.fn(),
        groupBy: jest.fn().mockResolvedValue([{ userId: 7 }]),
      },
      salesClient: { findMany: jest.fn().mockResolvedValue([]) },
      salesOpportunity: { findMany: jest.fn().mockResolvedValue([]) },
      user: {
        findMany: jest.fn().mockResolvedValue([{ id: 7, fullName: 'Ana' }]),
        findUnique: jest.fn().mockResolvedValue({ id: 7, fullName: 'Ana' }),
      },
    };
    servicio = new VentasService(prisma as unknown as PrismaService);
  });

  const whereListado = () => prisma.clientVisit.findMany.mock.calls[0][0].where;

  it('un vendedor solo recibe sus visitas aunque mande el userId de otro', async () => {
    await servicio.getVisits(1, { userId: 99 }, vendedor);
    expect(whereListado()).toEqual({ companyId: 1, userId: 7 });
  });

  it('un vendedor sin filtro también recibe solo las suyas', async () => {
    await servicio.getVisits(1, undefined, vendedor);
    expect(whereListado()).toEqual({ companyId: 1, userId: 7 });
  });

  it.each([
    ['MANAGER', gerente],
    ['ADMIN', admin],
  ])('%s recibe las de todos los vendedores de su empresa por defecto', async (_n, actor) => {
    await servicio.getVisits(1, {}, actor);
    expect(whereListado()).toEqual({ companyId: 1 });
  });

  it('gerencia puede acotar a un vendedor con userId, siempre dentro de su empresa', async () => {
    await servicio.getVisits(1, { userId: 7 }, gerente);
    expect(whereListado()).toEqual({ companyId: 1, userId: 7 });
  });

  it('el super admin (sin empresa) no filtra por empresa', async () => {
    await servicio.getVisits(null, {}, admin);
    expect(whereListado()).toEqual({});
  });

  it('un vendedor no puede editar, cancelar, borrar ni cerrar la visita de otro: «no encontrada»', async () => {
    await expect(servicio.deleteVisit(5, 1, vendedor)).rejects.toBeInstanceOf(NotFoundException);
    await expect(servicio.cancelVisit(5, 1, 'Reprogramada', undefined, vendedor)).rejects.toBeInstanceOf(NotFoundException);
    await expect(servicio.updateVisit(5, 1, { notes: 'x' }, vendedor)).rejects.toBeInstanceOf(NotFoundException);
    await expect(servicio.completeVisit(5, 1, 7, {}, vendedor)).rejects.toBeInstanceOf(NotFoundException);
    await expect(servicio.checkInVisit(5, 1, 7, 0, 0, false, vendedor)).rejects.toBeInstanceOf(NotFoundException);
    for (const [args] of prisma.clientVisit.findFirst.mock.calls) {
      expect(args.where).toEqual({ id: 5, companyId: 1, userId: 7 });
    }
    expect(prisma.clientVisit.delete).not.toHaveBeenCalled();
    expect(prisma.clientVisit.update).not.toHaveBeenCalled();
  });

  it('gerencia encuentra la visita de cualquier vendedor de su empresa (sin filtrar por persona)', async () => {
    await servicio.deleteVisit(5, 1, gerente).catch(() => undefined);
    expect(prisma.clientVisit.findFirst.mock.calls[0][0].where).toEqual({ id: 5, companyId: 1 });
  });

  it('el check-in lo registra solo quien tiene la visita: gerencia ve el de otro pero no lo hace por él', async () => {
    prisma.clientVisit.findFirst.mockResolvedValue({ id: 5, userId: 7, companyId: 1 });
    await expect(servicio.checkInVisit(5, 1, gerente.userId, 0, 0, false, gerente)).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.clientVisit.update).not.toHaveBeenCalled();
  });

  it('las listas de «Vendedor»: gerencia ve al equipo; un vendedor solo se ve a él', async () => {
    const equipo = await servicio.getVendedoresVisitas(1, gerente);
    expect(equipo).toEqual([{ id: 7, nombre: 'Ana' }]);
    expect(prisma.user.findMany.mock.calls[1][0].where).toMatchObject({ companyId: 1 });
    prisma.user.findMany.mockClear();
    const yo = await servicio.getVendedoresVisitas(1, vendedor);
    expect(yo).toEqual([{ id: 7, nombre: 'Ana' }]);
    expect(prisma.user.findMany).not.toHaveBeenCalled();
  });
});
