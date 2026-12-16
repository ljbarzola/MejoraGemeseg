import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { DatosPendientesService } from './datos-pendientes.service';

describe('DatosPendientesService', () => {
  const nuevo = (n = 1) => {
    const mockPrisma = { $executeRaw: jest.fn().mockResolvedValue(n), $queryRaw: jest.fn().mockResolvedValue([]) };
    return { svc: new DatosPendientesService(mockPrisma as unknown as PrismaService), mockPrisma };
  };
  const base = { companyId: 1, cedula: '0900000000', nombre: 'EJEMPLO', detalle: 'x', datos: {} };

  it('registra un tipo conocido con su área y devuelve true si se creó', async () => {
    const { svc, mockPrisma } = nuevo(1);
    await expect(svc.registrar({ ...base, tipo: 'ESTADO_POR_CONFIRMAR' })).resolves.toBe(true);
    expect(mockPrisma.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it('devuelve false si el aviso ya estaba (no se repite)', async () => {
    const { svc } = nuevo(0);
    await expect(svc.registrar({ ...base, tipo: 'ESTADO_POR_CONFIRMAR' })).resolves.toBe(false);
  });

  it('rechaza un tipo conocido con el área de otra sección', async () => {
    const { svc, mockPrisma } = nuevo();
    await expect(svc.registrar({ ...base, tipo: 'ORDEN_REPETIDA', area: 'RRHH' })).rejects.toBeInstanceOf(BadRequestException);
    expect(mockPrisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('rechaza un área o un tipo inválidos y acepta un tipo nuevo con área válida', async () => {
    const { svc } = nuevo();
    await expect(svc.registrar({ ...base, tipo: 'RARO' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.registrar({ ...base, tipo: 'tipo malo', area: 'RRHH' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.registrar({ ...base, tipo: 'OTRO_DATO', area: 'RRHH' })).resolves.toBe(true);
  });

  it('marcar valida la empresa y avisa si no existe el aviso', async () => {
    const { svc } = nuevo(0);
    await expect(svc.marcar(1, 'RRHH', 99, true, 5)).rejects.toThrow('No se encontró ese aviso.');
  });
});
