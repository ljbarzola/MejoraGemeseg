import { ProjectsService } from './projects.service';
import { PrismaService } from '../../prisma/prisma.service';
import { UserRole } from '@prisma/client';

describe('ProjectsService.findAll', () => {
  let service: ProjectsService;
  let prisma: {
    project: { findMany: jest.Mock; count: jest.Mock };
  };

  beforeEach(() => {
    prisma = {
      project: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
    };
    service = new ProjectsService(prisma as unknown as PrismaService);
  });

  // Bug real: un EMPLOYEE con companyId (el caso normal) veía todos los
  // proyectos creados por cualquiera en su empresa, sin importar si era
  // miembro — el chequeo de companyId iba antes que el de rol y capturaba
  // también a los no-admin. Ver AGENTS.md, "Projects":
  // "Listar proyectos (filtrado por membresia)".
  it('EMPLOYEE con companyId solo ve proyectos propios o donde es miembro, scoped a su empresa', async () => {
    await service.findAll(42, UserRole.EMPLOYEE, 1, {});

    const where = prisma.project.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([
      { createdById: 42 },
      { members: { some: { userId: 42 } } },
    ]);
    expect(where.createdBy).toEqual({ companyId: 1 });
  });

  it('MANAGER con companyId también queda scoped a membresia (no solo ADMIN)', async () => {
    await service.findAll(7, UserRole.MANAGER, 1, {});

    const where = prisma.project.findMany.mock.calls[0][0].where;
    expect(where.OR).toEqual([
      { createdById: 7 },
      { members: { some: { userId: 7 } } },
    ]);
  });

  it('ADMIN ve todos los proyectos de su empresa, sin filtro de membresia', async () => {
    await service.findAll(1, UserRole.ADMIN, 1, {});

    const where = prisma.project.findMany.mock.calls[0][0].where;
    expect(where.createdBy).toEqual({ companyId: 1 });
    expect(where.OR).toBeUndefined();
  });

  it('super-admin (companyId null) ADMIN ve todo, sin ningún filtro de empresa', async () => {
    await service.findAll(1, UserRole.ADMIN, null, {});

    const where = prisma.project.findMany.mock.calls[0][0].where;
    expect(where.createdBy).toBeUndefined();
    expect(where.OR).toBeUndefined();
  });

  it('aplica el filtro de status además del de membresia', async () => {
    await service.findAll(42, UserRole.EMPLOYEE, 1, {
      status: 'ACTIVO',
    } as any);

    const where = prisma.project.findMany.mock.calls[0][0].where;
    expect(where.status).toBe('ACTIVO');
  });
});

// Cifras de la cabecera de «Proyectos» (2026-12-29): deben usar EXACTAMENTE la misma visibilidad que la lista,
// para que un no-ADMIN nunca vea cifras de proyectos ajenos y cada número coincida con lo que filtra la lista.
describe('ProjectsService.getStats', () => {
  let service: ProjectsService;
  let prisma: {
    project: { findMany: jest.Mock; count: jest.Mock; groupBy: jest.Mock };
    task: { groupBy: jest.Mock };
  };

  beforeEach(() => {
    prisma = {
      project: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(3),
        groupBy: jest.fn().mockResolvedValue([{ status: 'ACTIVE', _count: { id: 3 } }]),
      },
      task: {
        groupBy: jest.fn().mockResolvedValue([
          { status: 'DONE', _count: { id: 1 } },
          { status: 'TODO', _count: { id: 3 } },
        ]),
      },
    };
    service = new ProjectsService(prisma as unknown as PrismaService);
  });

  it.each([UserRole.EMPLOYEE, UserRole.MANAGER])('%s: cifras solo de sus proyectos (propios o donde es miembro) y de su empresa', async (rol) => {
    await service.getStats(42, rol, 1);
    const esperado = { OR: [{ createdById: 42 }, { members: { some: { userId: 42 } } }], createdBy: { companyId: 1 } };
    expect(prisma.project.count.mock.calls[0][0].where).toEqual(esperado);
    expect(prisma.project.groupBy.mock.calls[0][0].where).toEqual(esperado);
    expect(prisma.task.groupBy.mock.calls[0][0].where).toEqual({ project: { is: esperado } });
  });

  it('la regla de las cifras es la misma que la de la lista', async () => {
    await service.getStats(42, UserRole.EMPLOYEE, 1);
    await service.findAll(42, UserRole.EMPLOYEE, 1, {});
    expect(prisma.project.count.mock.calls[0][0].where).toEqual(prisma.project.findMany.mock.calls[0][0].where);
  });

  it('ADMIN: toda su empresa, sin filtro de membresía', async () => {
    const r = await service.getStats(1, UserRole.ADMIN, 5);
    expect(prisma.project.count.mock.calls[0][0].where).toEqual({ createdBy: { companyId: 5 } });
    expect(r.totalProjects).toBe(3);
    expect(r.tasks).toEqual(expect.objectContaining({ total: 4, completed: 1, completionRate: 25 }));
  });
});
