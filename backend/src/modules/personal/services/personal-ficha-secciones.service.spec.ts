import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  MIGRACION_CAMPOS_SECCIONES,
  PersonalFichaSeccionesService,
  SQL_CAMPOS_A_EMERGENCIA,
  SQL_CAMPOS_A_FORMACION,
  SQL_CAMPOS_A_LABORAL,
} from './personal-ficha-secciones.service';

function crearPrisma() {
  const tx = {
    $executeRawUnsafe: jest.fn().mockResolvedValue(1),
    $queryRawUnsafe: jest.fn().mockResolvedValue([]),
  };
  const prisma = {
    $executeRawUnsafe: jest.fn().mockResolvedValue(0),
    $executeRaw: jest.fn().mockResolvedValue(1),
    $queryRaw: jest.fn().mockResolvedValue([]),
    $queryRawUnsafe: jest.fn().mockResolvedValue([{ n: 3 }]),
    $transaction: jest.fn((arg: unknown) => (typeof arg === 'function' ? (arg as (t: typeof tx) => unknown)(tx) : Promise.all(arg as unknown[]))),
    personalFieldDefinition: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      update: jest.fn((a: unknown) => a),
    },
  };
  return { prisma, tx, servicio: new PersonalFichaSeccionesService(prisma as unknown as PrismaService) };
}

describe('PersonalFichaSeccionesService', () => {
  it('ubica los campos en su sección una sola vez', async () => {
    const { tx, servicio } = crearPrisma();
    tx.$queryRawUnsafe.mockResolvedValueOnce([{ companyId: 1, scope: 'GUARDIA', label: 'Contacto de emergencia — nombre', category: 'EMERGENCIA' }])
      .mockResolvedValueOnce([{ companyId: 1, scope: 'GUARDIA', label: 'Nivel 1', category: 'ENTRENAMIENTO' }])
      .mockResolvedValueOnce([]);
    const movidos = await servicio.ubicarCamposEnSuSeccion();
    expect(tx.$executeRawUnsafe).toHaveBeenCalledWith(expect.stringContaining('MigracionDatos'), MIGRACION_CAMPOS_SECCIONES);
    expect(tx.$queryRawUnsafe.mock.calls.map((c) => c[0])).toEqual([SQL_CAMPOS_A_EMERGENCIA, SQL_CAMPOS_A_FORMACION, SQL_CAMPOS_A_LABORAL]);
    expect(movidos).toHaveLength(2);

    // Ya anotada: no vuelve a mover nada (respeta lo que la persona movió después).
    tx.$executeRawUnsafe.mockResolvedValueOnce(0);
    tx.$queryRawUnsafe.mockClear();
    expect(await servicio.ubicarCamposEnSuSeccion()).toBeNull();
    expect(tx.$queryRawUnsafe).not.toHaveBeenCalled();
  });

  it('las reglas solo tocan Datos personales y la de formación solo Guardias', () => {
    expect(SQL_CAMPOS_A_FORMACION).toContain(`scope = 'GUARDIA' AND category = 'PERSONAL'`);
    expect(SQL_CAMPOS_A_FORMACION).toContain('\\m(nivel');
    expect(SQL_CAMPOS_A_LABORAL).toContain(`WHERE category = 'PERSONAL'`);
    expect(SQL_CAMPOS_A_EMERGENCIA).toContain(`category = 'PERSONAL'`);
  });

  it('reordena por posición y no mueve de sección los campos con lugar fijo', async () => {
    const { prisma, servicio } = crearPrisma();
    prisma.personalFieldDefinition.findMany
      .mockResolvedValueOnce([
        { id: 1, key: 'altura', category: 'PERSONAL' },
        { id: 2, key: 'email', category: 'PERSONAL' },
      ])
      .mockResolvedValueOnce([]);
    await servicio.reordenar(1, { scope: 'GUARDIA', campos: [{ id: 2, category: 'LABORAL' }, { id: 1, category: 'EMERGENCIA' }] });
    expect(prisma.personalFieldDefinition.update).toHaveBeenNthCalledWith(1, { where: { id: 2 }, data: { order: 0, category: 'PERSONAL' } });
    expect(prisma.personalFieldDefinition.update).toHaveBeenNthCalledWith(2, { where: { id: 1 }, data: { order: 1, category: 'EMERGENCIA' } });
  });

  it('rechaza un orden con campos de otra empresa o repetidos', async () => {
    const { prisma, servicio } = crearPrisma();
    prisma.personalFieldDefinition.findMany.mockResolvedValueOnce([{ id: 1, key: 'altura', category: 'PERSONAL' }]);
    await expect(servicio.reordenar(1, { scope: 'GUARDIA', campos: [{ id: 1, category: 'PERSONAL' }, { id: 99, category: 'PERSONAL' }] })).rejects.toBeInstanceOf(BadRequestException);
    await expect(servicio.reordenar(1, { scope: 'GUARDIA', campos: [{ id: 1, category: 'PERSONAL' }, { id: 1, category: 'PERSONAL' }] })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('cuenta las fichas con dato en la tabla de su grupo', async () => {
    const { prisma, servicio } = crearPrisma();
    prisma.personalFieldDefinition.findFirst.mockResolvedValueOnce({ key: 'altura', scope: 'PERSONAL_ADMIN' });
    expect(await servicio.uso(5, 1)).toEqual({ conDato: 3 });
    expect(prisma.$queryRawUnsafe.mock.calls[0][0]).toContain('"AdministrativeStaffFicha"');
    expect(prisma.$queryRawUnsafe.mock.calls[0].slice(1)).toEqual([1, 'altura']);
  });

  it('solo oculta los datos de la ficha permitidos', async () => {
    const { servicio } = crearPrisma();
    await expect(servicio.ocultar(1, { scope: 'GUARDIA', clave: 'cargo', oculto: true })).rejects.toBeInstanceOf(BadRequestException);
    await expect(servicio.ocultar(1, { scope: 'GUARDIA', clave: 'estado_civil', oculto: true })).resolves.toEqual([]);
  });
});
