import { NotFoundException } from '@nestjs/common';
import { CPPuestosService } from './puestos.service';
import { PrismaService } from '../../../prisma/prisma.service';

// Quitar a alguien de un puesto NO borra sus turnos de hoy en adelante: los deja «por reasignar» (2026-12-14).
describe('CPPuestosService: quitar guardia y turnos por reasignar', () => {
  let service: CPPuestosService;
  let prisma: {
    cPPuestoServicio: { findFirst: jest.Mock };
    cPPuestoGuardia: { findFirst: jest.Mock; delete: jest.Mock };
    $queryRaw: jest.Mock;
    $executeRaw: jest.Mock;
  };

  beforeEach(() => {
    prisma = {
      cPPuestoServicio: { findFirst: jest.fn().mockResolvedValue({ id: 5, guardias: [] }) },
      cPPuestoGuardia: {
        findFirst: jest.fn().mockResolvedValue({ id: 7, puestoId: 5, cedula: '0912345678', nombreGuardia: 'ANA MORA' }),
        delete: jest.fn().mockResolvedValue({ id: 7, puestoId: 5, cedula: '0912345678', nombreGuardia: 'ANA MORA' }),
      },
      $queryRaw: jest.fn().mockResolvedValue([]),
      $executeRaw: jest.fn().mockResolvedValue(12),
    };
    service = new CPPuestosService(prisma as unknown as PrismaService);
  });

  it('borra solo la asignación, marca sus turnos futuros y dice cuántos quedaron por reasignar', async () => {
    const r = await service.removeGuardia(5, 7, 1, ['ID-P3']);
    expect(prisma.cPPuestoGuardia.delete).toHaveBeenCalledWith({ where: { id: 7 } });
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    // Las dos claves (la de la asignación y la extra de RRHH) viajan a la consulta; ningún DELETE sobre CPHorarioCelda.
    const llamada = prisma.$executeRaw.mock.calls[0] as unknown[];
    expect((llamada[0] as string[]).join('?')).toContain('"porReasignar" = true');
    expect((llamada[0] as string[]).join('?')).not.toMatch(/DELETE/i);
    expect(llamada).toContainEqual(['0912345678', 'ID-P3']);
    expect(r.turnosPorReasignar).toBe(12);
  });

  it('si la asignación no es de ese puesto, no toca nada', async () => {
    prisma.cPPuestoGuardia.findFirst.mockResolvedValue(null);
    await expect(service.removeGuardia(5, 99, 1)).rejects.toBeInstanceOf(NotFoundException);
    expect(prisma.cPPuestoGuardia.delete).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('turnosFuturos suma por horario y sin claves no consulta', async () => {
    prisma.$queryRaw.mockResolvedValue([
      { horarioId: 1, anio: 2026, mes: 12, turnos: 8, desde: '2026-12-20' },
      { horarioId: 2, anio: 2027, mes: 1, turnos: 5, desde: '2027-01-01' },
    ]);
    const t = await service.turnosFuturos(1, 5, ['0912345678', null, '0912345678']);
    expect(t.total).toBe(13);
    expect(t.desde).toBe('2026-12-20');
    prisma.$queryRaw.mockClear();
    expect((await service.turnosFuturos(1, 5, [null, ''])).total).toBe(0);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });
});
