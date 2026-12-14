import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { TasksService } from './tasks.service';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { GmailMailService } from '../mail/gmail-mail.service';

// El correo no se usa aquí (los avisos de avance van solo a la app): se evita cargar nodemailer.
jest.mock('../mail/gmail-mail.service', () => ({ GmailMailService: class {} }));
import {
  mismosPapeles,
  papelesDeseados,
  permisosDeTarea,
} from './tareas-permisos.util';

// Usuarios de la prueba: A crea, B es responsable, C está en copia, D es miembro del proyecto sin papel
// en la tarea, V es observador, X es dueño del proyecto, ADM es administrador de la empresa 1.
const A = { userId: 1, role: UserRole.EMPLOYEE, companyId: 1 };
const B = { userId: 2, role: UserRole.EMPLOYEE, companyId: 1 };
const C = { userId: 3, role: UserRole.EMPLOYEE, companyId: 1 };
const D = { userId: 4, role: UserRole.EMPLOYEE, companyId: 1 };
const V = { userId: 5, role: UserRole.EMPLOYEE, companyId: 1 };
const X = { userId: 6, role: UserRole.EMPLOYEE, companyId: 1 };
const ADM = { userId: 7, role: UserRole.ADMIN, companyId: 1 };

const rolEnProyecto: Record<number, 'OWNER' | 'MEMBER' | 'VIEWER'> = {
  1: 'MEMBER',
  2: 'MEMBER',
  3: 'MEMBER',
  4: 'MEMBER',
  5: 'VIEWER',
  6: 'OWNER',
};

function tarea(createdById: number | null, projectId: number | null = 10) {
  return {
    id: 99,
    title: 'EJEMPLO tarea',
    description: 'desc',
    status: 'TODO',
    priority: 'MEDIUM',
    progress: null as number | null,
    endDate: null,
    startDate: null,
    projectId,
    createdById,
    assignees: [
      { userId: 2, role: 'RESPONSABLE' },
      { userId: 3, role: 'EN_COPIA' },
    ],
  };
}

describe('TasksService: permisos de edición en el servidor', () => {
  let service: TasksService;
  let prisma: any;
  let notifications: { create: jest.Mock };
  let actual: ReturnType<typeof tarea>;

  beforeEach(() => {
    actual = tarea(1);
    prisma = {
      task: {
        findUnique: jest.fn(async (args: any) => ({
          ...actual,
          project:
            actual.projectId == null
              ? null
              : { id: 10, createdBy: { companyId: 1 }, members: [] },
          // `members` se completa según quien pregunte (ver abajo)
          __args: args,
        })),
        update: jest.fn(async (args: any) => ({
          ...actual,
          ...args.data,
          assignees: [],
        })),
        delete: jest.fn(async () => ({})),
      },
      taskAssignee: {
        deleteMany: jest.fn(),
        updateMany: jest.fn(),
        createMany: jest.fn(),
      },
      taskReminder: {
        deleteMany: jest.fn(),
        updateMany: jest.fn(),
        createMany: jest.fn(),
      },
      taskComment: {
        create: jest.fn(async (args: any) => ({ id: 1, ...args.data })),
        findMany: jest.fn(async () => []),
      },
      user: {
        findUnique: jest.fn(async ({ where }: any) => ({
          id: where.id,
          fullName: `Persona ${where.id}`,
          companyId: 1,
        })),
        findMany: jest.fn(async ({ where }: any) =>
          (where.id.in as number[]).map((id) => ({
            id,
            fullName: `Persona ${id}`,
            email: `p${id}@ejemplo.test`,
            companyId: 1,
          })),
        ),
        count: jest.fn(async () => 0),
      },
      userPreference: { findMany: jest.fn(async () => []) },
    };
    // La membresía depende de quién pregunta: se reescribe findUnique para leer el filtro.
    prisma.task.findUnique = jest.fn(async (args: any) => {
      const uid = args.include?.project?.select?.members?.where?.userId;
      const rol = uid != null ? rolEnProyecto[uid] : undefined;
      return {
        ...actual,
        project:
          actual.projectId == null
            ? null
            : {
                id: 10,
                createdBy: { companyId: 1 },
                members: rol ? [{ role: rol }] : [],
              },
      };
    });
    notifications = { create: jest.fn() };
    service = new TasksService(
      prisma as unknown as PrismaService,
      notifications as unknown as NotificationsService,
      { sendMail: jest.fn() } as unknown as GmailMailService,
    );
  });

  const editar = (dto: any, who = B) =>
    service.update(99, dto, who.userId, who.role, who.companyId);

  it('quien NO la creó recibe 403 al cambiar el título', async () => {
    await expect(editar({ title: 'Otro título' })).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(prisma.task.update).not.toHaveBeenCalled();
  });

  it('quien NO la creó recibe 403 al cambiar descripción, fecha límite o personas', async () => {
    await expect(editar({ description: 'nueva' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(editar({ endDate: '2026-12-30' })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(editar({ assigneeIds: [2, 4] })).rejects.toBeInstanceOf(ForbiddenException);
    await expect(editar({ ccIds: [] })).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.task.update).not.toHaveBeenCalled();
  });

  it('reenviar el MISMO título o las mismas personas no cuenta como edición', async () => {
    await editar({ title: 'EJEMPLO tarea', assigneeIds: [2], ccIds: [3], status: 'IN_PROGRESS' });
    expect(prisma.task.update).toHaveBeenCalled();
  });

  it('cualquier miembro (también En copia) puede mover la tarea de etapa y cambiar la prioridad', async () => {
    await editar({ status: 'IN_PROGRESS' }, B);
    await editar({ priority: 'URGENT' }, D);
    await editar({ status: 'DONE' }, C);
    expect(prisma.task.update).toHaveBeenCalledTimes(3);
  });

  it('un observador no puede mover la tarea', async () => {
    await expect(editar({ status: 'DONE' }, V)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('quien la creó edita título y personas, y se anota en el historial', async () => {
    await editar({ title: 'Nuevo', assigneeIds: [2, 4], ccIds: [] }, A);
    expect(prisma.task.update).toHaveBeenCalled();
    expect(prisma.taskAssignee.createMany).toHaveBeenCalled();
    expect(prisma.taskAssignee.deleteMany).toHaveBeenCalled(); // quitó a C (en copia)
    const tipos = prisma.taskComment.create.mock.calls.map((c: any) => c[0].data.kind);
    expect(tipos).toContain('ASSIGNEES');
  });

  it('un administrador de la empresa edita los campos del creador', async () => {
    await editar({ title: 'Cambio admin' }, ADM);
    expect(prisma.task.update).toHaveBeenCalled();
  });

  it('borrar: no-creador 403 (miembro, responsable y en copia); creador y admin sí', async () => {
    for (const who of [B, C, D]) {
      await expect(service.remove(99, who.userId, who.role, who.companyId)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    }
    expect(prisma.task.delete).not.toHaveBeenCalled();
    await service.remove(99, A.userId, A.role, A.companyId);
    await service.remove(99, ADM.userId, ADM.role, ADM.companyId);
    expect(prisma.task.delete).toHaveBeenCalledTimes(2);
  });

  it('tarea vieja SIN creador: solo admin o dueño del proyecto editan campos y borran', async () => {
    actual = tarea(null);
    await expect(editar({ title: 'x' }, D)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.remove(99, B.userId, B.role, B.companyId)).rejects.toBeInstanceOf(ForbiddenException);
    await editar({ title: 'x' }, X);
    await editar({ title: 'y' }, ADM);
    await service.remove(99, X.userId, X.role, X.companyId);
    expect(prisma.task.delete).toHaveBeenCalledTimes(1);
  });

  it('el administrador de OTRA empresa no edita los campos del creador', async () => {
    const otro = { userId: 70, role: UserRole.ADMIN, companyId: 2 };
    await expect(editar({ title: 'x' }, otro)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('tarea sin proyecto: en copia mueve de etapa pero no edita el título ni borra', async () => {
    actual = tarea(1, null);
    await editar({ status: 'IN_PROGRESS' }, C);
    await expect(editar({ title: 'x' }, C)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.remove(99, C.userId, C.role, C.companyId)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(editar({ status: 'DONE' }, D)).rejects.toBeInstanceOf(ForbiddenException); // ni está en la tarea
  });
});

describe('TasksService: avance (comentarios y %)', () => {
  let service: TasksService;
  let prisma: any;
  let notifications: { create: jest.Mock };
  let actual: ReturnType<typeof tarea>;

  beforeEach(() => {
    actual = tarea(1);
    prisma = {
      task: {
        findUnique: jest.fn(async (args: any) => {
          const uid = args.include?.project?.select?.members?.where?.userId;
          const rol = uid != null ? rolEnProyecto[uid] : undefined;
          return {
            ...actual,
            project: { id: 10, createdBy: { companyId: 1 }, members: rol ? [{ role: rol }] : [] },
          };
        }),
        update: jest.fn(async () => ({})),
      },
      taskComment: {
        create: jest.fn(async (args: any) => ({ id: 1, ...args.data })),
        findMany: jest.fn(async () => []),
      },
      user: {
        findUnique: jest.fn(async ({ where }: any) => ({ id: where.id, fullName: `Persona ${where.id}`, companyId: 1 })),
        findMany: jest.fn(async ({ where }: any) =>
          (where.id.in as number[]).map((id) => ({ id, fullName: `Persona ${id}`, email: `p${id}@x.test`, companyId: 1 })),
        ),
      },
    };
    notifications = { create: jest.fn() };
    service = new TasksService(
      prisma as unknown as PrismaService,
      notifications as unknown as NotificationsService,
      { sendMail: jest.fn() } as unknown as GmailMailService,
    );
  });

  it('B comenta con 40 %: se guarda y avisa a A (creador) y a C (en copia), no a B', async () => {
    await service.registrarAvance(99, { comment: 'Voy a la mitad', progress: 40 }, B);
    expect(prisma.task.update).toHaveBeenCalledWith({ where: { id: 99 }, data: { progress: 40 } });
    const destinos = notifications.create.mock.calls.map((c) => c[0].userId).sort();
    expect(destinos).toEqual([1, 3]);
  });

  it('quien no está en la tarea pero es miembro del proyecto también puede comentar', async () => {
    await service.registrarAvance(99, { comment: 'Ojo con esto' }, D);
    const destinos = notifications.create.mock.calls.map((c) => c[0].userId).sort();
    expect(destinos).toEqual([1, 2, 3]);
  });

  it('un observador que no está en la tarea no puede comentar; uno En copia sí', async () => {
    await expect(service.registrarAvance(99, { comment: 'hola' }, V)).rejects.toBeInstanceOf(ForbiddenException);
    actual.assignees.push({ userId: 5, role: 'EN_COPIA' });
    await service.registrarAvance(99, { comment: 'hola' }, V);
  });

  it('nada que registrar o el mismo % sin comentario → 400', async () => {
    await expect(service.registrarAvance(99, {}, B)).rejects.toThrow();
    actual.progress = 40;
    await expect(service.registrarAvance(99, { progress: 40 }, B)).rejects.toThrow();
  });

  it('un cambio de etapa avisa al creador y a los demás, nunca a quien lo hizo', async () => {
    await service.update(99, { status: 'IN_REVIEW' } as any, B.userId, B.role, B.companyId);
    const destinos = notifications.create.mock.calls.map((c) => c[0].userId).sort();
    expect(destinos).toEqual([1, 3]);
    const tipos = prisma.taskComment.create.mock.calls.map((c: any) => c[0].data.kind);
    expect(tipos).toContain('STATUS');
  });
});

describe('tareas-permisos.util', () => {
  it('papelesDeseados: quien está en las dos listas queda como Responsable y lo no enviado se conserva', () => {
    const actuales = [
      { userId: 2, role: 'RESPONSABLE' },
      { userId: 3, role: 'EN_COPIA' },
    ];
    expect(papelesDeseados(actuales, [2, 3], undefined)).toEqual([
      { userId: 2, role: 'RESPONSABLE' },
      { userId: 3, role: 'RESPONSABLE' },
    ]);
    expect(papelesDeseados(actuales, undefined, [3, 9])).toEqual([
      { userId: 2, role: 'RESPONSABLE' },
      { userId: 3, role: 'EN_COPIA' },
      { userId: 9, role: 'EN_COPIA' },
    ]);
    expect(mismosPapeles(actuales, papelesDeseados(actuales, [2], [3]))).toBe(true);
  });

  it('permisosDeTarea: sin creador y sin ser admin ni dueño, no edita campos', () => {
    const ctx = { createdById: null, projectId: 10, rolEnTarea: null, rolEnProyecto: 'MEMBER' as const, companyIdTarea: 1 };
    expect(permisosDeTarea(ctx, D).editarCampos).toBe(false);
    expect(permisosDeTarea({ ...ctx, rolEnProyecto: 'OWNER' }, X).editarCampos).toBe(true);
  });
});

describe('TasksService.findMyTasks: alcance de «Mis tareas»', () => {
  const armar = () => {
    const prisma: any = {
      task: { findMany: jest.fn(async () => []) },
      user: { findMany: jest.fn(async () => []) },
    };
    const service = new TasksService(
      prisma as unknown as PrismaService,
      { create: jest.fn() } as unknown as NotificationsService,
      { sendMail: jest.fn() } as unknown as GmailMailService,
    );
    return { prisma, service };
  };

  it('un usuario normal ve las de sus proyectos, las sueltas suyas y las de otros proyectos donde aparece', async () => {
    const { prisma, service } = armar();
    await service.findMyTasks(7, UserRole.EMPLOYEE, {});
    const or = prisma.task.findMany.mock.calls[0][0].where.AND[0].OR;
    expect(or).toHaveLength(4);
    expect(or[0]).toEqual({ project: { members: { some: { userId: 7 } } } });
    expect(or).toContainEqual({ createdById: 7 });
    expect(or).toContainEqual({ assignees: { some: { userId: 7 } } });
  });

  it('un administrador ve lo mismo que antes: proyectos donde es miembro y sueltas suyas, sin ampliar', async () => {
    const { prisma, service } = armar();
    await service.findMyTasks(1, UserRole.ADMIN, {});
    const or = prisma.task.findMany.mock.calls[0][0].where.AND[0].OR;
    expect(or).toHaveLength(2);
    expect(or[1].projectId).toBeNull();
  });
});
