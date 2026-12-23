import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CPCodigosTurnoService } from './codigos-turno.service';
import type { PrismaService } from '../../../prisma/prisma.service';

// Eliminar un código de turno (2026-12-22): si algo lo usa, pide un reemplazo y nunca deja horarios apuntando a un código borrado.
describe('CPCodigosTurnoService.remove', () => {
  let prisma: any;
  let tx: any;
  let service: CPCodigosTurnoService;
  const codigo = { id: 5, companyId: 1, codigo: 'NKG', nombre: 'Noche Kia Galpón' };

  beforeEach(() => {
    tx = { $executeRaw: jest.fn().mockResolvedValue(0), cPCodigoTurno: { delete: jest.fn().mockResolvedValue({}) } };
    prisma = {
      cPCodigoTurno: { findFirst: jest.fn(), delete: jest.fn() },
      $queryRaw: jest.fn(),
      $transaction: jest.fn(async (fn: any) => fn(tx)),
    };
    prisma.cPCodigoTurno.findFirst.mockImplementation(({ where }: any) =>
      Promise.resolve(where.id === 5 ? codigo : where.id === 6 ? { id: 6, codigo: 'N' } : null),
    );
    service = new CPCodigosTurnoService(prisma as unknown as PrismaService);
  });

  const usoMock = (celdas: number, patrones: unknown[] = []) => {
    prisma.$queryRaw
      .mockResolvedValueOnce([{ celdas, horarios: celdas ? 2 : 0, puestos: celdas ? 1 : 0 }]) // uso() → celdas
      .mockResolvedValueOnce(patrones); // uso() → patrones
  };

  it('sin uso se borra sin pedir reemplazo', async () => {
    usoMock(0);
    const r = await service.remove(5, 1);
    expect(tx.cPCodigoTurno.delete).toHaveBeenCalledWith({ where: { id: 5 } });
    expect(r.reemplazadoPor).toBeNull();
  });

  it('con uso y sin reemplazo no borra nada y dice cuántos días lo usan', async () => {
    usoMock(12);
    await expect(service.remove(5, 1)).rejects.toThrow(/12 días de horario/);
    expect(tx.cPCodigoTurno.delete).not.toHaveBeenCalled();
  });

  it('con uso y reemplazo cambia las celdas y borra en una transacción', async () => {
    usoMock(12);
    prisma.$queryRaw.mockResolvedValueOnce([]); // patrones al borrar
    const r = await service.remove(5, 1, 6);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(tx.$executeRaw).toHaveBeenCalled();
    expect(tx.cPCodigoTurno.delete).toHaveBeenCalledWith({ where: { id: 5 } });
    expect(r).toMatchObject({ eliminado: 'NKG', reemplazadoPor: 'N', celdas: 12 });
  });

  it('no acepta reemplazarlo por sí mismo ni por un código que no existe', async () => {
    usoMock(3);
    await expect(service.remove(5, 1, 5)).rejects.toThrow(BadRequestException);
    usoMock(3);
    await expect(service.remove(5, 1, 99)).rejects.toThrow(/no existe/);
    expect(tx.cPCodigoTurno.delete).not.toHaveBeenCalled();
  });

  it('un código de otra empresa o inexistente es 404', async () => {
    await expect(service.remove(77, 1)).rejects.toThrow(NotFoundException);
  });

  it('los patrones de rotación cuentan como uso y se reescriben con el código nuevo', async () => {
    usoMock(0, [{ id: 9, tramos: [{ codigoTurno: 'NKG', dias: 2 }, { codigoTurno: 'L', dias: 2 }] }]);
    prisma.$queryRaw.mockResolvedValueOnce([{ id: 9, tramos: [{ codigoTurno: 'NKG', dias: 2 }, { codigoTurno: 'L', dias: 2 }] }]);
    const r = await service.remove(5, 1, 6);
    expect(r.patrones).toBe(1);
    const llamadas = tx.$executeRaw.mock.calls.map((c: any[]) => JSON.stringify(c).includes('CPPatronRotacion'));
    expect(llamadas.some(Boolean)).toBe(true);
  });
});
