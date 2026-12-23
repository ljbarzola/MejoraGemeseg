import { NotFoundException } from '@nestjs/common';
import { ConciliacionService } from './conciliacion.service';

// Nota libre de un movimiento del banco: se guarda aparte de la nota del «sin pareja» y vacía la quita.
describe('ConciliacionService.guardarNota', () => {
  function servicio(filas = 1) {
    const prisma = { $executeRaw: jest.fn().mockResolvedValue(filas) };
    return { s: new ConciliacionService(prisma as never, {} as never, {} as never), prisma };
  }

  it('guarda el texto recortado a 500 y devuelve ok', async () => {
    const { s, prisma } = servicio();
    await expect(s.guardarNota(1, 7, 10, `  ${'a'.repeat(600)}  `)).resolves.toEqual({ ok: true });
    const valores = prisma.$executeRaw.mock.calls[0].slice(1) as unknown[];
    expect(valores[0]).toBe('a'.repeat(500));
    expect(valores).toContain(7);
  });

  it('con texto vacío borra la nota (sin autor ni fecha)', async () => {
    const { s, prisma } = servicio();
    await s.guardarNota(1, 7, 10, '   ');
    const plantilla = (prisma.$executeRaw.mock.calls[0][0] as string[]).join('?');
    expect(plantilla).toContain('"notaLibre" = NULL');
    expect(plantilla).toContain('"notaPor" = NULL');
  });

  it('un movimiento de otra empresa o inexistente no se encuentra', async () => {
    const { s } = servicio(0);
    await expect(s.guardarNota(1, 7, 99, 'hola')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('no toca el estado y limpia la nota antigua del «sin pareja» (ya es una sola nota)', async () => {
    const { s, prisma } = servicio();
    await s.guardarNota(1, 7, 10, 'x');
    const plantilla = (prisma.$executeRaw.mock.calls[0][0] as string[]).join('?');
    expect(plantilla).not.toContain('"estado"');
    expect(plantilla).toContain("\"nota\" = ''");
  });
});
