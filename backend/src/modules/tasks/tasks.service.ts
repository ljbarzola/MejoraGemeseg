import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { CrearAvanceDto } from './dto/crear-avance.dto';
import { UserRole } from '@prisma/client';
import { TASK_REMINDER_DDL } from './task-reminder.schema';
import { TASK_COMMENT_DDL } from '../../prisma/task-avance.schema';
import {
  normalizarRecordatorios,
  RECORDATORIOS_POR_DEFECTO,
} from './task-reminders.util';
import { textoDesdeFecha } from '../contratacion-publica/entregas/entregas.util';
import { NotificationsService } from '../notifications/notifications.service';
import { GmailMailService } from '../mail/gmail-mail.service';
import {
  AVISOS_CLAVES,
  personasConCorreo,
} from '../../common/utils/avisos-correo.util';
import {
  ActorTarea,
  MENSAJE_SOLO_CREADOR,
  PermisosTarea,
  ROL_EN_COPIA,
  ROL_RESPONSABLE,
  RolTarea,
  mismosPapeles,
  papelesDeseados,
  permisosDeTarea,
} from './tareas-permisos.util';
import { urlFrontend } from '../../common/utils/frontend-url.util';

export type { ActorTarea } from './tareas-permisos.util';

const ETIQUETA_ESTADO: Record<string, string> = {
  TODO: 'Por hacer',
  IN_PROGRESS: 'En progreso',
  IN_REVIEW: 'En revisión',
  DONE: 'Completado',
  CANCELLED: 'Cancelado',
};

/** AAAA-MM-DD → DD/MM/AAAA, para los textos del historial. */
function fechaLegible(texto: string): string {
  const [a, m, d] = texto.slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
}

/** Recorta un comentario para mostrarlo dentro de un aviso. */
function resumen(texto: string, max = 120): string {
  const limpio = texto.replace(/\s+/g, ' ').trim();
  return limpio.length > max ? `${limpio.slice(0, max - 1)}…` : limpio;
}

@Injectable()
export class TasksService implements OnModuleInit {
  private readonly logger = new Logger(TasksService.name);

  constructor(
    private prisma: PrismaService,
    private notifications: NotificationsService,
    private mail: GmailMailService,
  ) {}

  async onModuleInit() {
    try {
      for (const sql of TASK_REMINDER_DDL) {
        await this.prisma.$executeRawUnsafe(sql);
      }
    } catch (err) {
      this.logger.warn(
        `No se pudo asegurar la tabla TaskReminder: ${(err as Error).message}`,
      );
    }
    try {
      for (const sql of TASK_COMMENT_DDL) {
        await this.prisma.$executeRawUnsafe(sql);
      }
    } catch (err) {
      this.logger.warn(
        `No se pudo asegurar la tabla TaskComment: ${(err as Error).message}`,
      );
    }
  }

  /**
   * Deja los recordatorios de la tarea como los pidió el formulario.
   * - Sin fecha fin no hay recordatorios.
   * - Si cambió la fecha fin, los avisos ya enviados vuelven a quedar pendientes
   *   (contra la fecha nueva).
   * - Si no se mandó la lista y la tarea acaba de recibir fecha, queda el aviso
   *   por defecto (1 día antes).
   */
  private async sincronizarRecordatorios(
    taskId: number,
    opciones: {
      dias: number[] | undefined;
      tieneFecha: boolean;
      fechaCambio: boolean;
      teniaFecha: boolean;
    },
  ) {
    if (!opciones.tieneFecha) {
      await this.prisma.taskReminder.deleteMany({ where: { taskId } });
      return;
    }
    let deseados = opciones.dias;
    if (deseados === undefined && !opciones.teniaFecha) {
      deseados = RECORDATORIOS_POR_DEFECTO;
    }
    if (opciones.fechaCambio) {
      await this.prisma.taskReminder.updateMany({
        where: { taskId },
        data: { sentAt: null },
      });
    }
    if (deseados === undefined) return;

    const dias = normalizarRecordatorios(deseados);
    await this.prisma.taskReminder.deleteMany({
      where: { taskId, daysBefore: { notIn: dias } },
    });
    if (dias.length > 0) {
      await this.prisma.taskReminder.createMany({
        data: dias.map((daysBefore) => ({ taskId, daysBefore })),
        skipDuplicates: true,
      });
    }
  }

  /** La tarea con lo necesario para decidir permisos (papel del actor en la tarea y en el proyecto). */
  private async cargarConPermisos(id: number, actor: ActorTarea) {
    const task = await this.prisma.task.findUnique({
      where: { id },
      include: {
        assignees: { select: { userId: true, role: true } },
        project: {
          select: {
            id: true,
            createdBy: { select: { companyId: true } },
            members: {
              where: { userId: actor.userId },
              select: { role: true },
            },
          },
        },
      },
    });
    if (!task) {
      throw new NotFoundException(`Tarea con id ${id} no encontrada`);
    }
    const permisos = await this.permisosDe(task, actor);
    return { task, permisos };
  }

  /** Qué puede hacer `actor` con la tarea. Es la ÚNICA fuente de permisos: la pantalla solo la refleja. */
  private async permisosDe(
    task: {
      createdById: number | null;
      projectId: number | null;
      assignees: { userId: number; role: string }[];
      project?: {
        createdBy: { companyId: number | null };
        members: { role: string }[];
      } | null;
    },
    actor: ActorTarea,
  ): Promise<PermisosTarea> {
    let companyIdTarea: number | null = null;
    if (task.project) {
      companyIdTarea = task.project.createdBy.companyId;
    } else if (task.createdById != null) {
      const creador = await this.prisma.user.findUnique({
        where: { id: task.createdById },
        select: { companyId: true },
      });
      companyIdTarea = creador?.companyId ?? null;
    }
    const asignado = task.assignees.find((a) => a.userId === actor.userId);
    return permisosDeTarea(
      {
        createdById: task.createdById,
        projectId: task.projectId,
        rolEnTarea: asignado
          ? asignado.role === ROL_EN_COPIA
            ? ROL_EN_COPIA
            : ROL_RESPONSABLE
          : null,
        rolEnProyecto:
          (task.project?.members[0]?.role as
            | 'OWNER'
            | 'MEMBER'
            | 'VIEWER'
            | undefined) ?? null,
        companyIdTarea,
      },
      actor,
    );
  }

  /** Corta si el actor no puede mover/editar la tarea (con el mensaje de siempre según el caso). */
  private exigirMover(
    task: { projectId: number | null; project?: { members: unknown[] } | null },
    permisos: PermisosTarea,
    accion: 'editar' | 'eliminar',
  ) {
    if (permisos.mover) return;
    if (task.projectId == null) {
      throw new ForbiddenException(`No puedes ${accion} esta tarea`);
    }
    if (!task.project?.members[0]) {
      throw new ForbiddenException('No eres miembro de este proyecto');
    }
    throw new ForbiddenException(
      `Los observadores no pueden ${accion} tareas`,
    );
  }

  /** Avisa en la app a las personas indicadas (nunca a quien hizo el cambio). Un fallo no corta la operación. */
  private async avisar(
    userIds: number[],
    actorId: number,
    title: string,
    message: string,
    taskId: number | null,
    opciones: { correo?: boolean } = {},
  ) {
    const destinos = [...new Set(userIds)].filter((id) => id !== actorId);
    if (destinos.length === 0) return;
    try {
      const usuarios = await this.prisma.user.findMany({
        where: { id: { in: destinos }, isActive: true },
        select: { id: true, companyId: true, email: true, fullName: true },
      });
      // Correo solo a quien lo pidió en su Perfil (por defecto, solo la notificación en la app).
      // Los avisos de avance (comentarios, % y etapa) van solo a la app.
      const conCorreo =
        opciones.correo === false
          ? new Set<number>()
          : await personasConCorreo(
              this.prisma,
              usuarios.map((u) => u.id),
              AVISOS_CLAVES.TAREAS,
            );
      const base = urlFrontend();
      for (const u of usuarios) {
        if (conCorreo.has(u.id) && u.email) {
          try {
            await this.mail.sendMail({
              to: u.email,
              subject: `[Tareas GEMESEG] ${title}`,
              bodyText: `Hola ${u.fullName},\n\n${message}\n\nPuedes verla aquí: ${base}${taskId ? `/tasks/${taskId}` : ''}\n\nEste es un aviso automático del sistema de Gemeseg. Si prefieres recibirlo solo en las notificaciones de la app, cámbialo en tu Perfil: ${base}/profile`,
              from: 'sistemas@gemeseg.com',
              fromName: 'Tareas GEMESEG',
            });
          } catch (err) {
            this.logger.warn(
              `No se pudo enviar el correo a ${u.email}: ${(err as Error).message}`,
            );
          }
        }
        if (u.companyId == null) continue; // sin empresa no hay bandeja de notificaciones
        await this.notifications.create({
          userId: u.id,
          companyId: u.companyId,
          title,
          message,
          link: taskId ? `/tasks/${taskId}` : '/',
        });
      }
    } catch (err) {
      this.logger.warn(
        `No se pudo enviar la notificación de la tarea ${taskId ?? ''}: ${(err as Error).message}`,
      );
    }
  }

  /** Avisa a quien la creó, a los Responsables y a los En copia, menos a quien hizo el cambio. Solo en la app. */
  private async avisarAvance(
    task: {
      id: number;
      createdById: number | null;
      assignees: { userId: number }[];
    },
    actorId: number,
    mensaje: (quien: string) => string,
  ) {
    const destinos = [
      ...(task.createdById != null ? [task.createdById] : []),
      ...task.assignees.map((a) => a.userId),
    ];
    if (destinos.filter((d) => d !== actorId).length === 0) return;
    const quien = await this.nombreDe(actorId);
    await this.avisar(
      destinos,
      actorId,
      'Avance en una tarea',
      mensaje(quien),
      task.id,
      { correo: false },
    );
  }

  private async nombreDe(userId: number): Promise<string> {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { fullName: true },
    });
    return u?.fullName ?? 'Alguien';
  }

  /** Anota en el historial de la tarea. Un fallo no corta la operación principal. */
  private async anotar(
    taskId: number,
    authorId: number,
    kind: 'COMMENT' | 'PROGRESS' | 'STATUS' | 'ASSIGNEES' | 'DUE_DATE',
    text: string | null,
    progress: number | null = null,
  ) {
    try {
      return await this.prisma.taskComment.create({
        data: { taskId, authorId, kind, text, progress },
        include: { author: { select: { id: true, fullName: true } } },
      });
    } catch (err) {
      this.logger.warn(
        `No se pudo anotar en el historial de la tarea ${taskId}: ${(err as Error).message}`,
      );
      return null;
    }
  }

  /** Solo se puede asignar a gente de la misma empresa (en tareas sin proyecto no hay equipo que filtre). */
  private async validarAsignados(ids: number[], companyId: number | null) {
    if (ids.length === 0) return;
    const validos = await this.prisma.user.count({
      where: { id: { in: ids }, companyId: companyId ?? null, isActive: true },
    });
    if (validos !== new Set(ids).size) {
      throw new ForbiddenException(
        'Solo puedes asignar tareas a personas activas de tu empresa',
      );
    }
  }

  /** La fecha fin no puede ir antes que la de inicio (AAAA-MM-DD). */
  private validarFechas(inicio?: string | null, fin?: string | null) {
    if (inicio && fin && fin.slice(0, 10) < inicio.slice(0, 10)) {
      throw new BadRequestException(
        'La fecha fin no puede ser anterior a la fecha de inicio.',
      );
    }
  }

  private assigneeSelect = {
    select: { id: true, fullName: true, email: true },
  };

  /** Responsables y En copia de la tarea, cada uno con su papel. */
  private asignadosSelect = {
    select: { role: true, user: this.assigneeSelect },
  };

  /** Agrega `createdBy` (nombre de quien creó la tarea; nulo en las tareas anteriores al 2026-11-18). */
  private async conCreador<T extends { createdById: number | null }>(
    tareas: T[],
  ): Promise<(T & { createdBy: { id: number; fullName: string } | null })[]> {
    const ids = [
      ...new Set(
        tareas.map((t) => t.createdById).filter((x): x is number => x != null),
      ),
    ];
    const usuarios = ids.length
      ? await this.prisma.user.findMany({
          where: { id: { in: ids } },
          select: { id: true, fullName: true },
        })
      : [];
    const porId = new Map(usuarios.map((u) => [u.id, u]));
    return tareas.map((t) => ({
      ...t,
      createdBy: t.createdById != null ? (porId.get(t.createdById) ?? null) : null,
    }));
  }

  async findByProject(projectId: number) {
    const tareas = await this.prisma.task.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      include: {
        assignees: this.asignadosSelect,
      },
    });
    return this.conCreador(tareas);
  }

  async findOne(id: number, actor?: ActorTarea) {
    const task = await this.prisma.task.findUnique({
      where: { id },
      include: {
        assignees: {
          select: { userId: true, role: true, user: this.assigneeSelect },
        },
        project: {
          select: {
            id: true,
            name: true,
            createdBy: { select: { companyId: true } },
            members: {
              where: { userId: actor?.userId ?? -1 },
              select: { role: true },
            },
          },
        },
        reminders: { select: { daysBefore: true } },
      },
    });

    if (!task) {
      throw new NotFoundException(`Tarea con id ${id} no encontrada`);
    }

    const permisos = actor ? await this.permisosDe(task, actor) : null;

    if (task.projectId == null && (!permisos || !permisos.mover)) {
      throw new NotFoundException(`Tarea con id ${id} no encontrada`);
    }

    const { reminders, project, ...resto } = task;
    const [conCreador] = await this.conCreador([resto]);
    return {
      ...conCreador,
      project: project ? { id: project.id, name: project.name } : null,
      reminderDays: reminders.map((r) => r.daysBefore).sort((a, b) => b - a),
      permisos: permisos
        ? {
            mover: permisos.mover,
            comentar: permisos.comentar,
            editarCampos: permisos.editarCampos,
          }
        : undefined,
    };
  }

  async create(
    projectId: number | null,
    dto: CreateTaskDto,
    userId: number,
    userRole: UserRole,
    companyId: number | null = null,
  ) {
    const personas = papelesDeseados([], dto.assigneeIds, dto.ccIds);
    this.validarFechas(dto.startDate, dto.endDate);

    if (projectId == null) {
      await this.validarAsignados(
        personas.map((p) => p.userId),
        companyId,
      );
    } else {
      const membership = await this.prisma.projectMember.findUnique({
        where: {
          projectId_userId: { projectId, userId },
        },
      });

      if (!membership) {
        throw new ForbiddenException('No eres miembro de este proyecto');
      }

      if ((membership.role as string) === 'VIEWER') {
        throw new ForbiddenException('Los observadores no pueden crear tareas');
      }
    }

    const task = await this.prisma.task.create({
      data: {
        title: dto.title,
        description: dto.description,
        priority: (dto.priority as any) || 'MEDIUM',
        complexity: dto.complexity ?? null,
        status: (dto.status as any) || 'TODO',
        startDate: dto.startDate
          ? new Date(dto.startDate + 'T12:00:00.000Z')
          : null,
        endDate: dto.endDate ? new Date(dto.endDate + 'T12:00:00.000Z') : null,
        estimatedHours: dto.estimatedHours ?? 0,
        projectId,
        createdById: userId,
        assignees:
          personas.length > 0
            ? {
                create: personas.map((p) => ({
                  userId: p.userId,
                  role: p.role,
                })),
              }
            : undefined,
      },
      include: {
        assignees: this.asignadosSelect,
      },
    });

    await this.sincronizarRecordatorios(task.id, {
      dias: dto.reminderDays,
      tieneFecha: !!task.endDate,
      fechaCambio: false,
      teniaFecha: false,
    });

    await this.avisarPapeles(personas, userId, task.title, task.id);

    const [conCreador] = await this.conCreador([task]);
    return conCreador;
  }

  /** «Te asignaron» a los Responsables y «Te pusieron en copia» a los En copia. */
  private async avisarPapeles(
    personas: { userId: number; role: RolTarea }[],
    actorId: number,
    titulo: string,
    taskId: number,
  ) {
    await this.avisar(
      personas.filter((p) => p.role === ROL_RESPONSABLE).map((p) => p.userId),
      actorId,
      'Te asignaron una tarea',
      `Te asignaron la tarea "${titulo}".`,
      taskId,
    );
    await this.avisar(
      personas.filter((p) => p.role === ROL_EN_COPIA).map((p) => p.userId),
      actorId,
      'Te pusieron en copia de una tarea',
      `Te pusieron en copia de la tarea "${titulo}". Solo estás al tanto: puedes ver el avance y comentar.`,
      taskId,
    );
  }

  async update(
    id: number,
    dto: UpdateTaskDto,
    userId: number,
    userRole: UserRole,
    companyId: number | null = null,
  ) {
    const actor: ActorTarea = { userId, role: userRole, companyId };
    const { task, permisos } = await this.cargarConPermisos(id, actor);

    this.exigirMover(task, permisos, 'editar');

    // Reglas de edición validadas en el servidor (la pantalla solo las refleja): todos los miembros
    // mueven la tarea de etapa y cambian la prioridad, pero título, descripción, fecha límite y
    // personas son de quien la creó (o un administrador). Solo cuenta lo que DE VERDAD cambia: un
    // formulario que reenvía el mismo título no es un intento de edición.
    const fechaFinActual = task.endDate ? textoDesdeFecha(task.endDate) : null;
    const personasNuevas =
      dto.assigneeIds !== undefined || dto.ccIds !== undefined
        ? papelesDeseados(task.assignees, dto.assigneeIds, dto.ccIds)
        : null;
    const tocaCamposDelCreador =
      (dto.title !== undefined && dto.title !== task.title) ||
      (dto.description !== undefined &&
        (dto.description ?? '') !== (task.description ?? '')) ||
      (dto.endDate !== undefined &&
        (dto.endDate ? dto.endDate.slice(0, 10) : null) !== fechaFinActual) ||
      (personasNuevas !== null && !mismosPapeles(task.assignees, personasNuevas));
    if (tocaCamposDelCreador && !permisos.editarCampos) {
      throw new ForbiddenException(MENSAJE_SOLO_CREADOR);
    }

    this.validarFechas(
      dto.startDate !== undefined
        ? dto.startDate
        : task.startDate
          ? textoDesdeFecha(task.startDate)
          : null,
      dto.endDate !== undefined ? dto.endDate : fechaFinActual,
    );

    const data: any = {};
    if (dto.title !== undefined) data.title = dto.title;
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.status !== undefined) data.status = dto.status;
    if (dto.priority !== undefined) data.priority = dto.priority;
    if (dto.complexity !== undefined) data.complexity = dto.complexity;
    if (dto.startDate !== undefined)
      data.startDate = dto.startDate
        ? new Date(dto.startDate + 'T12:00:00.000Z')
        : null;
    if (dto.endDate !== undefined)
      data.endDate = dto.endDate
        ? new Date(dto.endDate + 'T12:00:00.000Z')
        : null;
    if (dto.estimatedHours !== undefined)
      data.estimatedHours = dto.estimatedHours;

    // Personas: solo se tocan las que cambian (agregar, quitar o cambiar de papel).
    const antes = new Map(task.assignees.map((a) => [a.userId, a.role]));
    let ahora = task.assignees.map((a) => ({
      userId: a.userId,
      role: (a.role === ROL_EN_COPIA ? ROL_EN_COPIA : ROL_RESPONSABLE) as RolTarea,
    }));
    const agregados: { userId: number; role: RolTarea }[] = [];
    const cambiadosDePapel: { userId: number; role: RolTarea }[] = [];
    let quitados: number[] = [];
    if (personasNuevas && !mismosPapeles(task.assignees, personasNuevas)) {
      ahora = personasNuevas;
      for (const p of personasNuevas) {
        if (!antes.has(p.userId)) agregados.push(p);
        else if (antes.get(p.userId) !== p.role) cambiadosDePapel.push(p);
      }
      quitados = [...antes.keys()].filter(
        (u) => !personasNuevas.some((p) => p.userId === u),
      );
      if (task.projectId == null) {
        await this.validarAsignados(
          agregados.map((p) => p.userId),
          companyId,
        );
      }
      if (quitados.length > 0) {
        await this.prisma.taskAssignee.deleteMany({
          where: { taskId: id, userId: { in: quitados } },
        });
      }
      for (const p of cambiadosDePapel) {
        await this.prisma.taskAssignee.updateMany({
          where: { taskId: id, userId: p.userId },
          data: { role: p.role },
        });
      }
      if (agregados.length > 0) {
        await this.prisma.taskAssignee.createMany({
          data: agregados.map((p) => ({
            taskId: id,
            userId: p.userId,
            role: p.role,
          })),
          skipDuplicates: true,
        });
      }
    }

    const updated = await this.prisma.task.update({
      where: { id },
      data,
      include: {
        assignees: this.asignadosSelect,
      },
    });

    if (dto.endDate !== undefined || dto.reminderDays !== undefined) {
      const fechaAhora = updated.endDate
        ? textoDesdeFecha(updated.endDate)
        : null;
      await this.sincronizarRecordatorios(id, {
        dias: dto.reminderDays,
        tieneFecha: !!updated.endDate,
        fechaCambio: fechaFinActual !== fechaAhora,
        teniaFecha: !!task.endDate,
      });
    }

    // Historial: etapa, fecha límite y personas (lo que escribe cada quien va por `registrarAvance`).
    const estadoCambio = dto.status !== undefined && dto.status !== task.status;
    if (estadoCambio) {
      await this.anotar(
        id,
        userId,
        'STATUS',
        `Cambió la etapa de «${ETIQUETA_ESTADO[task.status] ?? task.status}» a «${ETIQUETA_ESTADO[dto.status as string] ?? dto.status}».`,
      );
    }
    const fechaAhora = updated.endDate ? textoDesdeFecha(updated.endDate) : null;
    if (dto.endDate !== undefined && fechaAhora !== fechaFinActual) {
      await this.anotar(
        id,
        userId,
        'DUE_DATE',
        fechaAhora && fechaFinActual
          ? `Cambió la fecha límite de ${fechaLegible(fechaFinActual)} a ${fechaLegible(fechaAhora)}.`
          : fechaAhora
            ? `Puso la fecha límite el ${fechaLegible(fechaAhora)}.`
            : 'Quitó la fecha límite.',
      );
    }
    if (
      agregados.length + cambiadosDePapel.length + quitados.length > 0
    ) {
      const ids = [
        ...agregados.map((p) => p.userId),
        ...cambiadosDePapel.map((p) => p.userId),
        ...quitados,
      ];
      const nombres = new Map(
        (
          await this.prisma.user.findMany({
            where: { id: { in: ids } },
            select: { id: true, fullName: true },
          })
        ).map((u) => [u.id, u.fullName]),
      );
      const n = (uid: number) => nombres.get(uid) ?? 'una persona';
      const etiqueta = (r: RolTarea) =>
        r === ROL_EN_COPIA ? 'en copia' : 'como responsable';
      const frases = [
        ...agregados.map((p) => `Agregó a ${n(p.userId)} ${etiqueta(p.role)}`),
        ...cambiadosDePapel.map(
          (p) => `Pasó a ${n(p.userId)} ${etiqueta(p.role)}`,
        ),
        ...quitados.map((u) => `Quitó a ${n(u)} de la tarea`),
      ];
      await this.anotar(id, userId, 'ASSIGNEES', `${frases.join('. ')}.`);
    }

    // Avisos: a los recién asignados o en copia, y a los que ya estaban si cambió algo de la tarea.
    await this.avisarPapeles(
      [...agregados, ...cambiadosDePapel],
      userId,
      updated.title,
      id,
    );
    const siguen = ahora
      .map((p) => p.userId)
      .filter((u) => antes.has(u) && !cambiadosDePapel.some((c) => c.userId === u));
    if (estadoCambio) {
      // Cambio de etapa = un avance: le llega a quien la creó, a los Responsables y a los En copia.
      await this.avisarAvance(
        { id, createdById: task.createdById, assignees: ahora },
        userId,
        (quien) =>
          `${quien} pasó la tarea "${updated.title}" a ${ETIQUETA_ESTADO[dto.status as string] ?? dto.status}.`,
      );
    } else if (
      dto.title !== undefined ||
      dto.description !== undefined ||
      dto.priority !== undefined ||
      dto.complexity !== undefined ||
      dto.startDate !== undefined ||
      dto.endDate !== undefined
    ) {
      await this.avisar(
        siguen,
        userId,
        'Se editó una tarea',
        `Se actualizó la tarea "${updated.title}".`,
        id,
      );
    }
    await this.avisar(
      quitados,
      userId,
      'Ya no tienes una tarea',
      `Te quitaron de la tarea "${updated.title}".`,
      id,
    );

    const [conCreador] = await this.conCreador([updated]);
    return conCreador;
  }

  async remove(
    id: number,
    userId: number,
    userRole: UserRole,
    companyId: number | null = null,
  ) {
    const actor: ActorTarea = { userId, role: userRole, companyId };
    const { task, permisos } = await this.cargarConPermisos(id, actor);

    this.exigirMover(task, permisos, 'eliminar');
    // Borrar es solo de quien la creó o un administrador (o, en tareas viejas sin creador, un dueño del proyecto).
    if (!permisos.editarCampos) {
      throw new ForbiddenException(MENSAJE_SOLO_CREADOR);
    }

    await this.prisma.task.delete({ where: { id } });
    await this.avisar(
      [
        ...task.assignees.map((a) => a.userId),
        ...(task.createdById != null ? [task.createdById] : []),
      ],
      userId,
      'Se eliminó una tarea',
      `Se eliminó la tarea "${task.title}".`,
      null,
    );
    return { message: 'Tarea eliminada' };
  }

  /** Historial de la tarea (comentarios, avance y cambios), lo más nuevo primero. */
  async listarAvance(id: number, actor: ActorTarea) {
    const { permisos } = await this.cargarConPermisos(id, actor);
    if (!permisos.ver) {
      throw new ForbiddenException('No tienes acceso a esta tarea');
    }
    return this.prisma.taskComment.findMany({
      where: { taskId: id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 200,
      include: { author: { select: { id: true, fullName: true } } },
    });
  }

  /**
   * Un avance nuevo: comentario, porcentaje o ambos. Pueden hacerlo los miembros del proyecto
   * (no observadores) y cualquiera que esté en la tarea (Responsable o En copia). Avisa en la app a quien
   * la creó, a los Responsables y a los En copia, nunca a quien lo escribió.
   */
  async registrarAvance(id: number, dto: CrearAvanceDto, actor: ActorTarea) {
    const texto = dto.comment?.trim() || null;
    if (!texto && dto.progress === undefined) {
      throw new BadRequestException(
        'Escribe un comentario o indica el porcentaje de avance.',
      );
    }
    const { task, permisos } = await this.cargarConPermisos(id, actor);
    if (!permisos.comentar) {
      throw new ForbiddenException(
        'No puedes comentar ni poner el avance de esta tarea',
      );
    }
    const cambiaPorcentaje =
      dto.progress !== undefined && dto.progress !== task.progress;
    if (!texto && !cambiaPorcentaje) {
      throw new BadRequestException(
        'La tarea ya tiene ese porcentaje. Escribe un comentario o cambia el porcentaje.',
      );
    }
    if (cambiaPorcentaje) {
      await this.prisma.task.update({
        where: { id },
        data: { progress: dto.progress },
      });
    }
    const entrada = await this.prisma.taskComment.create({
      data: {
        taskId: id,
        authorId: actor.userId,
        kind: texto ? 'COMMENT' : 'PROGRESS',
        text: texto,
        progress: dto.progress ?? null,
      },
      include: { author: { select: { id: true, fullName: true } } },
    });

    await this.avisarAvance(task, actor.userId, (quien) => {
      const pct = dto.progress !== undefined ? ` (${dto.progress} %)` : '';
      return texto
        ? `${quien} comentó en "${task.title}"${pct}: «${resumen(texto)}»`
        : `${quien} puso el avance de "${task.title}" en ${dto.progress} %.`;
    });
    return entrada;
  }

  async getProjectMembers(projectId: number) {
    return this.prisma.projectMember.findMany({
      where: { projectId },
      include: {
        user: {
          select: { id: true, fullName: true, email: true },
        },
      },
    });
  }

  async findMyTasks(
    userId: number,
    role: UserRole,
    filters: {
      status?: string;
      assignedToMe?: boolean;
      projectId?: number;
      sinProyecto?: boolean;
    },
  ) {
    // Mis tareas = TODAS las de los proyectos donde soy miembro (participe o no en cada una) + las «Sin proyecto»
    // que creé o que me asignaron (como Responsable o En copia) + las de OTROS proyectos donde aparezco como
    // creador, Responsable o En copia. Un administrador ve exactamente lo de antes (no se le amplía nada).
    const mias = [{ createdById: userId }, { assignees: { some: { userId } } }];
    const sinProyectoMias = { projectId: null, OR: mias };
    const alcance: any[] = [
      { project: { members: { some: { userId } } } },
      sinProyectoMias,
    ];
    if (role !== UserRole.ADMIN) alcance.push(...mias);
    const and: any[] = [{ OR: alcance }];

    if (filters.status) {
      and.push({ status: filters.status });
    }

    if (filters.assignedToMe) {
      and.push({ assignees: { some: { userId } } });
    }

    if (filters.sinProyecto) {
      and.push({ projectId: null });
    } else if (filters.projectId) {
      and.push({ projectId: filters.projectId });
    }

    const tareas = await this.prisma.task.findMany({
      where: { AND: and },
      orderBy: { createdAt: 'desc' },
      include: {
        assignees: this.asignadosSelect,
        project: {
          select: { id: true, name: true },
        },
      },
    });
    return this.conCreador(tareas);
  }
}
