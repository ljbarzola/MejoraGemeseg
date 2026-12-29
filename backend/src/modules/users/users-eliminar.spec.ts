import { BadRequestException, NotFoundException } from '@nestjs/common';
import { UsersService } from './users.service';
import { PrismaService } from '../../prisma/prisma.service';
import { NOMBRE_DE_PERSONA, correoEliminado, historialDe, sqlBorrarPersonales } from './user-eliminar.util';

// Catálogo simulado: una FK declarada personal (permisos), una de historial (tareas) y una columna sin FK de una
// tabla creada al arrancar («creadoPor»), más columnas enteras que NO son de personas.
const FKS = [
  { tabla: 'UserPermission', columna: 'userId', udt: 'int4' },
  { tabla: 'TaskAssignee', columna: 'userId', udt: 'int4' },
];
const ENTERAS = [
  { tabla: 'CPEntrega', columna: 'creadoPor', udt: 'int4' },
  { tabla: 'CPEntrega', columna: 'responsableIds', udt: '_int4' },
  { tabla: 'CPEntrega', columna: 'entidadId', udt: 'int4' },
  { tabla: 'OpFalta', columna: 'personaId', udt: 'int4' },
  { tabla: 'Config', columna: 'porSalirMin', udt: 'int4' },
];

function armar(opts: { usos?: Record<string, number>; usuario?: Record<string, unknown>; otrosAdmins?: number; falla?: boolean } = {}) {
  const usuario = { id: 7, email: 'ejemplo@x.com', role: 'EMPLOYEE', companyId: 1, eliminadoEn: null, ...opts.usuario };
  const tx = { $executeRawUnsafe: jest.fn().mockResolvedValue(1), user: { delete: jest.fn().mockResolvedValue({}) } };
  const prisma = {
    user: {
      findUnique: jest.fn().mockResolvedValue(usuario),
      count: jest.fn().mockResolvedValue(opts.otrosAdmins ?? 1),
      update: jest.fn().mockResolvedValue({}),
    },
    userSessionCutoff: { upsert: jest.fn().mockResolvedValue({}) },
    $queryRawUnsafe: jest.fn(async (sql: string) => {
      if (sql.includes('pg_constraint')) return FKS;
      if (sql.includes('information_schema.columns')) return ENTERAS;
      // historialDe: una fila por columna ajena, en el mismo orden en que se pidieron.
      const tablas = [...sql.matchAll(/FROM "([^"]+)" WHERE (?:\$1::int = ANY \()?"([^"]+)"/g)].map((m) => `${m[1]}.${m[2]}`);
      return tablas.map((k, i) => ({ i, n: opts.usos?.[k] ?? 0 }));
    }),
    $transaction: jest.fn(async (fn: (t: typeof tx) => Promise<unknown>) => {
      if (opts.falla) throw new Error('violates foreign key constraint');
      return fn(tx);
    }),
  };
  return { prisma, tx, service: new UsersService(prisma as unknown as PrismaService) };
}

describe('UsersService.remove — eliminar es definitivo', () => {
  it('sin historial: borra los datos personales y la fila', async () => {
    const { service, prisma, tx } = armar();
    const r = await service.remove(7, 1);
    expect(r.modo).toBe('borrado');
    expect(tx.$executeRawUnsafe).toHaveBeenCalledWith('DELETE FROM "UserPermission" WHERE "userId" = $1::int', 7);
    expect(tx.user.delete).toHaveBeenCalledWith({ where: { id: 7 } });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it('con historial (una tarea): no borra la fila; queda eliminado, sin acceso y con el correo libre', async () => {
    const { service, prisma } = armar({ usos: { 'TaskAssignee.userId': 1 } });
    const r = await service.remove(7, 1);
    expect(r.modo).toBe('eliminado');
    expect(prisma.$transaction).not.toHaveBeenCalled();
    const data = prisma.user.update.mock.calls[0][0].data;
    expect(data.isActive).toBe(false);
    expect(data.eliminadoEn).toBeInstanceOf(Date);
    expect(data.password).toBeNull();
    expect(data.email).toBe('eliminado-7-ejemplo@x.com');
    expect(prisma.userSessionCutoff.upsert).toHaveBeenCalled();
  });

  it('cuenta también las columnas sin FK de las tablas creadas al arrancar (creadoPor, arreglos de responsables)', async () => {
    for (const usos of [{ 'CPEntrega.creadoPor': 2 }, { 'CPEntrega.responsableIds': 1 }]) {
      const { service } = armar({ usos });
      expect((await service.remove(7, 1)).modo).toBe('eliminado');
    }
  });

  it('si al borrar salta una FK que no se vio, cae a eliminado en vez de fallar', async () => {
    const { service, prisma } = armar({ falla: true });
    expect((await service.remove(7, 1)).modo).toBe('eliminado');
    expect(prisma.user.update).toHaveBeenCalled();
  });

  it('nadie se elimina a sí mismo', async () => {
    const { service } = armar();
    await expect(service.remove(7, 7)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('no se elimina al último administrador activo de la empresa', async () => {
    const { service } = armar({ usuario: { role: 'ADMIN' }, otrosAdmins: 0 });
    await expect(service.remove(7, 1)).rejects.toThrow(/único administrador/);
  });

  it('un usuario ya eliminado no se vuelve a eliminar ni se edita', async () => {
    const { service } = armar({ usuario: { eliminadoEn: new Date() } });
    await expect(service.remove(7, 1)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.update(7, { isActive: true }, 1)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('user-eliminar.util', () => {
  it('reconoce los nombres de columna de personas y deja fuera los que no lo son', () => {
    for (const c of ['userId', 'usuarioId', 'supervisorUserId', 'creadoPor', 'decididoPorId', 'proveedorAsignadoBy', 'responsableIds', 'asignadoA'])
      expect(NOMBRE_DE_PERSONA.test(c)).toBe(true);
    for (const c of ['entidadId', 'personaId', 'porSalirMin', 'opportunityId', 'id'])
      expect(NOMBRE_DE_PERSONA.test(c)).toBe(false);
  });

  it('no consulta las tablas personales como historial', async () => {
    const prisma = { $queryRawUnsafe: jest.fn().mockResolvedValue([]) };
    await historialDe(prisma, 7, [{ tabla: 'Notification', columna: 'userId', esArreglo: false }]);
    expect(prisma.$queryRawUnsafe).not.toHaveBeenCalled();
    expect(sqlBorrarPersonales([{ tabla: 'Notification', columna: 'userId', esArreglo: false }])).toHaveLength(1);
    expect(correoEliminado(3, 'a@b.com')).toBe('eliminado-3-a@b.com');
  });
});
