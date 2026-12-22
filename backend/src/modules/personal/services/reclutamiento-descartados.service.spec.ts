import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { ReclutamientoDescartadosService } from './reclutamiento-descartados.service';

describe('ReclutamientoDescartadosService', () => {
  let prisma: { $executeRawUnsafe: jest.Mock; $executeRaw: jest.Mock; $queryRaw: jest.Mock };
  let service: ReclutamientoDescartadosService;

  beforeEach(() => {
    prisma = { $executeRawUnsafe: jest.fn().mockResolvedValue(0), $executeRaw: jest.fn().mockResolvedValue(1), $queryRaw: jest.fn().mockResolvedValue([]) };
    service = new ReclutamientoDescartadosService(prisma as unknown as PrismaService);
  });

  it('descartar exige un motivo y no escribe nada si falta', async () => {
    await expect(service.descartar(1, 7, 'carpeta-1', '  ')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.descartar(1, 7, 'carpeta-1', undefined)).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('descartar guarda la marca (upsert por empresa y candidato) y devuelve la lista', async () => {
    prisma.$queryRaw.mockResolvedValue([{ candidatoId: 'carpeta-1', motivo: 'No cumple', descartadoEn: new Date('2026-12-22T10:00:00Z'), nombre: 'Ana' }]);
    const lista = await service.descartar(1, 7, 'carpeta-1', ' No cumple ');
    const sql = (prisma.$executeRaw.mock.calls[0][0] as string[]).join('?');
    expect(sql).toContain('ON CONFLICT ("companyId", "candidatoId") DO UPDATE');
    expect(prisma.$executeRaw.mock.calls[0][3]).toBe('No cumple');
    expect(lista).toEqual([{ candidatoId: 'carpeta-1', motivo: 'No cumple', descartadoEn: '2026-12-22T10:00:00.000Z', descartadoPorNombre: 'Ana' }]);
  });

  it('reactivar solo marca la fecha de reactivación (no borra el motivo)', async () => {
    await service.reactivar(1, 'carpeta-1');
    const sql = (prisma.$executeRaw.mock.calls[0][0] as string[]).join('?');
    expect(sql).toContain('"reactivadoEn" = now()');
    expect(sql).not.toContain('DELETE');
  });

  it('listar no lanza si la base falla', async () => {
    prisma.$queryRaw.mockRejectedValue(new Error('boom'));
    await expect(service.listar(1)).resolves.toEqual([]);
  });
});
