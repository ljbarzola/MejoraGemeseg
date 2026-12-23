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
    // Dos escrituras: el historial de puestos se cierra y los turnos futuros se marcan.
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(2);
    const historial = prisma.$executeRaw.mock.calls[0] as unknown[];
    expect((historial[0] as string[]).join('?')).toContain('"PersonaPuestoHistorial"');
    expect(historial).toContainEqual(['0912345678']);
    // Las dos claves (la de la asignación y la extra de RRHH) viajan a la consulta; ningún DELETE sobre CPHorarioCelda.
    const llamada = prisma.$executeRaw.mock.calls[1] as unknown[];
    expect((llamada[0] as string[]).join('?')).toContain('"porReasignar" = true');
    expect((llamada[0] as string[]).join('?')).not.toMatch(/DELETE/i);
    expect(llamada).toContainEqual(['0912345678', 'ID-P3']);
    expect(r.turnosPorReasignar).toBe(12);
  });

  it('quitar de un puesto con otro origen guarda ese origen en el cierre del historial', async () => {
    await service.removeGuardia(5, 7, 1, [], { userId: 3, origen: 'FICHA_RRHH' });
    const historial = prisma.$executeRaw.mock.calls[0] as unknown[];
    expect(historial).toContain('FICHA_RRHH');
    expect(historial).toContain(3);
  });

  it('asignar a alguien abre su fila de historial con el origen recibido', async () => {
    prisma.cPPuestoGuardia.findFirst.mockResolvedValue(null);
    (prisma as unknown as { cPPuestoGuardia: { create: jest.Mock } }).cPPuestoGuardia.create = jest.fn().mockResolvedValue({ id: 8, puestoId: 5, cedula: '0912345678', nombreGuardia: 'ANA MORA' });
    prisma.$queryRaw.mockResolvedValue([]);
    await service.asignarGuardia(5, { cedula: '0912345678', nombreGuardia: 'ANA MORA' }, 1, { userId: 4, origen: 'FICHA_OPERACIONES' });
    const abrir = prisma.$executeRaw.mock.calls.map((c) => c as unknown[]).find((c) => (c[0] as string[]).join('?').includes('INSERT INTO "PersonaPuestoHistorial"'));
    expect(abrir).toBeDefined();
    expect(abrir).toContain('0912345678');
    expect(abrir).toContain('FICHA_OPERACIONES');
  });

  it('asignar con un «Desde» anterior al ingreso o futuro NO se bloquea; solo una fecha fuera de 1950-2100 se rechaza antes de guardar', async () => {
    prisma.cPPuestoGuardia.findFirst.mockResolvedValue(null);
    const crear = jest.fn().mockResolvedValue({ id: 1, cedula: '0912345678' });
    (prisma as unknown as { cPPuestoGuardia: { create: jest.Mock } }).cPPuestoGuardia.create = crear;
    prisma.$queryRaw.mockResolvedValue([]);
    await expect(service.asignarGuardia(5, { cedula: '0912345678', nombreGuardia: 'ANA MORA' }, 1, { desde: '2101-01-01' })).rejects.toThrow('posterior a 2100');
    expect(crear).not.toHaveBeenCalled();
    await service.asignarGuardia(5, { cedula: '0912345678', nombreGuardia: 'ANA MORA' }, 1, { desde: '2023-01-01', fechaIngreso: '2024-05-10' });
    await service.asignarGuardia(5, { cedula: '0912345678', nombreGuardia: 'ANA MORA' }, 1, { desde: '2031-01-01' });
    expect(crear).toHaveBeenCalledTimes(2);
  });

  it('quitar con un «Hasta» anterior al «Desde» del puesto se rechaza y no borra la asignación', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([{ desde: '2024-05-10' }]);
    await expect(service.removeGuardia(5, 7, 1, [], { hasta: '2024-05-01' })).rejects.toThrow('no puede ser anterior');
    expect(prisma.cPPuestoGuardia.delete).not.toHaveBeenCalled();
  });

  it('quitar con un «Hasta» pasado cierra el historial en ese día', async () => {
    prisma.$queryRaw.mockResolvedValueOnce([{ desde: '2024-05-10' }]);
    await service.removeGuardia(5, 7, 1, [], { hasta: '2024-12-31', userId: 2, origen: 'FICHA_RRHH' });
    const cierre = prisma.$executeRaw.mock.calls[0] as unknown[];
    expect(cierre).toContain('2024-12-31');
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

// Eliminar un puesto (revisión 2026-12-22): hay que escribir su nombre y lo entregado vuelve al rastrillo antes de borrar.
describe('CPPuestosService: eliminar un puesto con lo que tiene dentro', () => {
  const puesto = { id: 5, nombre: 'Garita norte', contrato: { numero: 'CE-1', entidad: { nombre: 'Entidad X' } } };
  let prisma: any;
  let inventario: { entregadoEnPuestos: jest.Mock; devolverTodoDePuesto: jest.Mock };
  let service: CPPuestosService;

  beforeEach(() => {
    prisma = {
      cPPuestoServicio: { findFirst: jest.fn().mockResolvedValue(puesto), delete: jest.fn().mockResolvedValue({ id: 5 }) },
      cPPuestoGuardia: { count: jest.fn().mockResolvedValue(3) },
      user: { findUnique: jest.fn().mockResolvedValue({ fullName: 'Admin' }) },
      $queryRaw: jest.fn().mockResolvedValue([{ dias: 4, horarios: 1 }]),
      $executeRaw: jest.fn().mockResolvedValue(0),
    };
    inventario = {
      entregadoEnPuestos: jest.fn().mockResolvedValue({ armas: [{ serie: 'A1', clase: 'PISTOLA' }], equipo: [{ articulo: 'Chaleco', variante: null, cantidad: 2 }] }),
      devolverTodoDePuesto: jest.fn().mockResolvedValue({ armas: 1, equipo: 1 }),
    };
    service = new CPPuestosService(prisma as unknown as PrismaService, inventario as any);
  });

  it('dice qué se pierde: guardias, días de horario, armas y equipo', async () => {
    const r = await service.impactoEliminacion(5, 1);
    expect(r).toMatchObject({ guardias: 3, diasHorario: 4, horarios: 1 });
    expect(r.armas).toEqual([{ serie: 'A1', clase: 'PISTOLA' }]);
    expect(r.equipo[0]).toMatchObject({ articulo: 'Chaleco', cantidad: 2 });
  });

  it('no borra nada si no se escribe el nombre (o es otro)', async () => {
    await expect(service.remove(5, 1, 9)).rejects.toThrow('Escribe el nombre del puesto');
    await expect(service.remove(5, 1, 9, 'otro')).rejects.toThrow('Escribe el nombre del puesto');
    expect(prisma.cPPuestoServicio.delete).not.toHaveBeenCalled();
    expect(inventario.devolverTodoDePuesto).not.toHaveBeenCalled();
  });

  it('un puesto vacío (sin guardias, horario ni equipo) se elimina sin escribir el nombre', async () => {
    prisma.cPPuestoGuardia.count.mockResolvedValue(0);
    prisma.$queryRaw.mockResolvedValue([{ dias: 0, horarios: 0 }]);
    inventario.entregadoEnPuestos.mockResolvedValue({ armas: [], equipo: [] });
    expect((await service.impactoEliminacion(5, 1)).vacio).toBe(true);
    await service.remove(5, 1, 9);
    expect(prisma.cPPuestoServicio.delete).toHaveBeenCalledWith({ where: { id: 5 } });
  });

  it('con el nombre correcto (sin importar mayúsculas) devuelve armas y equipo al rastrillo y luego borra', async () => {
    const r = await service.remove(5, 1, 9, ' garita NORTE ');
    expect(inventario.devolverTodoDePuesto).toHaveBeenCalledTimes(1);
    expect(prisma.cPPuestoServicio.delete).toHaveBeenCalledWith({ where: { id: 5 } });
    expect(r.devuelto).toEqual({ armas: 1, equipo: 1 });
  });

  it('si hay armas pero no se puede devolverlas, no borra el puesto', async () => {
    await expect(service.remove(5, 1, null, 'Garita norte')).rejects.toThrow('No se pudo devolver');
    expect(prisma.cPPuestoServicio.delete).not.toHaveBeenCalled();
  });

  it('un puesto vacío se borra sin tocar el inventario', async () => {
    inventario.entregadoEnPuestos.mockResolvedValue({ armas: [], equipo: [] });
    await service.remove(5, 1, 9, 'Garita norte');
    expect(inventario.devolverTodoDePuesto).not.toHaveBeenCalled();
    expect(prisma.cPPuestoServicio.delete).toHaveBeenCalled();
  });

  it('un puesto de otra empresa no existe para quien pregunta', async () => {
    prisma.cPPuestoServicio.findFirst.mockResolvedValue(null);
    await expect(service.impactoEliminacion(5, 2)).rejects.toBeInstanceOf(NotFoundException);
  });
});
