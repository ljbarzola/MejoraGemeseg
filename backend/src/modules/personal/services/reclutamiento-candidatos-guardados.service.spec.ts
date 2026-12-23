import { PrismaService } from '../../../prisma/prisma.service';
import { ReclutamientoCandidatosGuardadosService } from './reclutamiento-candidatos-guardados.service';

describe('ReclutamientoCandidatosGuardadosService', () => {
  let prisma: { $executeRawUnsafe: jest.Mock; $executeRaw: jest.Mock; $queryRaw: jest.Mock };
  let service: ReclutamientoCandidatosGuardadosService;

  beforeEach(() => {
    prisma = { $executeRawUnsafe: jest.fn().mockResolvedValue(0), $executeRaw: jest.fn().mockResolvedValue(1), $queryRaw: jest.fn() };
    service = new ReclutamientoCandidatosGuardadosService(prisma as unknown as PrismaService);
  });

  it('guardar crea la tabla una sola vez y reemplaza la lista de la empresa (upsert), sin duplicar', async () => {
    await service.guardar(1, [{ id: 'a' }]);
    await service.guardar(1, [{ id: 'a' }, { id: 'b' }]);
    expect(prisma.$executeRawUnsafe).toHaveBeenCalledTimes(1);
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(2);
    const sql = (prisma.$executeRaw.mock.calls[1][0] as string[]).join('?');
    expect(sql).toContain('ON CONFLICT ("companyId") DO UPDATE');
    expect(prisma.$executeRaw.mock.calls[1][2]).toBe(JSON.stringify([{ id: 'a' }, { id: 'b' }]));
  });

  it('guardar nunca lanza aunque la base falle', async () => {
    prisma.$executeRaw.mockRejectedValue(new Error('boom'));
    await expect(service.guardar(1, [])).resolves.toBeUndefined();
  });

  it('guardar ignora una empresa vacía o una lista que no es lista', async () => {
    await service.guardar(0, []);
    await service.guardar(1, null as unknown as unknown[]);
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('obtener devuelve la lista y la fecha, o null si no hay nada', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([{ candidatos: [{ id: 'a' }], sincronizadoEn: new Date('2026-12-20T15:00:00Z') }]);
    expect(await service.obtener(1)).toEqual({ candidatos: [{ id: 'a' }], sincronizadoEn: '2026-12-20T15:00:00.000Z' });
    prisma.$queryRaw.mockResolvedValueOnce([]);
    expect(await service.obtener(1)).toBeNull();
  });

  it('obtener devuelve null (no lanza) si la lectura falla', async () => {
    prisma.$queryRaw.mockRejectedValue(new Error('boom'));
    expect(await service.obtener(1)).toBeNull();
  });
});
