import {
  Injectable,
  Logger,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  BadRequestException,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateToolDto } from './dto/create-tool.dto';
import { AssignToolDto } from './dto/assign-tool.dto';
import { UpdateAssignmentDto } from './dto/update-assignment.dto';
import { CreateLicenciaDto, UpdateLicenciaDto } from './dto/licencia-renovacion.dto';
import { LICENCIA_RENOVACION_DDL } from './licencias-renovacion.schema';

/** Quién llama (forma de `req.user`): rol y empresa deciden qué ve y toca. */
export interface Actor {
  role: string;
  companyId: number | null;
}

/** Una licencia con renovación (tabla `LicenciaRenovacion`; la fecha sale como `AAAA-MM-DD`). */
export interface LicenciaRenovacion {
  id: number;
  companyId: number;
  nombre: string;
  empresa: string | null;
  renovacion: string;
  avisoDias: number;
  notas: string | null;
}

const COLUMNAS_LICENCIA = `"id", "companyId", "nombre", "empresa", to_char("renovacion", 'YYYY-MM-DD') AS "renovacion", "avisoDias", "notas"`;

@Injectable()
export class ToolsService implements OnModuleInit {
  private readonly logger = new Logger(ToolsService.name);

  constructor(private prisma: PrismaService) {}

  // El despliegue no corre migraciones: la tabla de licencias se asegura al arrancar (ver licencias-renovacion.schema.ts).
  // Si falla, el servicio arranca igual: solo se pierden las licencias, no las herramientas.
  async onModuleInit() {
    try {
      for (const sql of LICENCIA_RENOVACION_DDL) {
        await this.prisma.$executeRawUnsafe(sql);
      }
    } catch (err) {
      this.logger.warn(`No se pudo asegurar la tabla LicenciaRenovacion: ${(err as Error).message}`);
    }
  }

  // `Tool` es un catálogo compartido (sin companyId, y no se agrega la columna:
  // el despliegue no corre migraciones). Lo que sí pertenece a una empresa son
  // las asignaciones, a través de la persona a la que se asignan.
  private esSuperAdmin(actor: Actor): boolean {
    return actor.role === 'ADMIN' && !actor.companyId;
  }

  /** Filtro de usuario por empresa; el super administrador lo ve todo. */
  private filtroEmpresa(actor: Actor): { companyId?: number } {
    return this.esSuperAdmin(actor) ? {} : { companyId: actor.companyId ?? -1 };
  }

  private assertMismaEmpresa(actor: Actor, companyId: number | null) {
    if (this.esSuperAdmin(actor)) return;
    if (!actor.companyId || companyId !== actor.companyId) {
      throw new ForbiddenException('No tienes acceso a este recurso');
    }
  }

  async findAllTools(actor: Actor) {
    return this.prisma.tool.findMany({
      orderBy: { name: 'asc' },
      include: {
        _count: {
          select: {
            assignments: { where: { user: this.filtroEmpresa(actor) } },
          },
        },
      },
    });
  }

  async createTool(dto: CreateToolDto) {
    const existing = await this.prisma.tool.findUnique({
      where: { name: dto.name },
    });
    if (existing)
      throw new ConflictException('Ya existe una herramienta con ese nombre');
    return this.prisma.tool.create({
      data: { name: dto.name, category: dto.category },
    });
  }

  async removeTool(id: number, actor: Actor) {
    const tool = await this.prisma.tool.findUnique({ where: { id } });
    if (!tool) throw new NotFoundException('Herramienta no encontrada');
    // Borrar la herramienta borra en cascada TODAS sus asignaciones: si otra
    // empresa la usa, no es decisión de esta.
    if (!this.esSuperAdmin(actor)) {
      const deOtras = await this.prisma.toolAssignment.count({
        where: {
          toolId: id,
          user: {
            OR: [{ companyId: null }, { companyId: { not: actor.companyId } }],
          },
        },
      });
      if (deOtras > 0) {
        throw new ConflictException(
          'Esta herramienta también la usan otras empresas; no se puede eliminar.',
        );
      }
    }
    await this.prisma.tool.delete({ where: { id } });
    return { message: 'Herramienta eliminada' };
  }

  async findAllAssignments(
    actor: Actor,
    toolFilter?: string,
    userFilter?: string,
  ) {
    const where: any = {};
    if (toolFilter) {
      where.tool = { name: { contains: toolFilter, mode: 'insensitive' } };
    }
    where.user = {
      ...this.filtroEmpresa(actor),
      ...(userFilter
        ? {
            OR: [
              { fullName: { contains: userFilter, mode: 'insensitive' } },
              { email: { contains: userFilter, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    return this.prisma.toolAssignment.findMany({
      where,
      include: {
        tool: { select: { id: true, name: true, category: true } },
        user: { select: { id: true, fullName: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async assignTool(dto: AssignToolDto, actor: Actor, performedBy: number) {
    const tool = await this.prisma.tool.findUnique({
      where: { id: dto.toolId },
    });
    if (!tool) throw new NotFoundException('Herramienta no encontrada');

    const user = await this.prisma.user.findUnique({
      where: { id: dto.userId },
    });
    if (!user) throw new NotFoundException('Usuario no encontrado');
    this.assertMismaEmpresa(actor, user.companyId);

    const existing = await this.prisma.toolAssignment.findUnique({
      where: { toolId_userId: { toolId: dto.toolId, userId: dto.userId } },
    });
    if (existing)
      throw new ConflictException(
        'Esta herramienta ya está asignada a este usuario',
      );

    const assignment = await this.prisma.toolAssignment.create({
      data: {
        toolId: dto.toolId,
        userId: dto.userId,
        version: dto.version,
        licenseKey: dto.licenseKey,
      },
      include: {
        tool: { select: { id: true, name: true, category: true } },
        user: { select: { id: true, fullName: true, email: true } },
      },
    });

    await this.prisma.toolAuditLog.create({
      data: {
        assignmentId: assignment.id,
        action: 'ASSIGNED',
        performedBy,
        details: `Herramienta "${tool.name}" asignada a ${user.fullName}`,
      },
    });

    return assignment;
  }

  async updateAssignment(
    id: number,
    dto: UpdateAssignmentDto,
    actor: Actor,
    performedBy: number,
  ) {
    const assignment = await this.prisma.toolAssignment.findUnique({
      where: { id },
      include: { tool: true, user: true },
    });
    if (!assignment) throw new NotFoundException('Asignación no encontrada');
    this.assertMismaEmpresa(actor, assignment.user.companyId);

    const data: any = {};
    if (dto.version !== undefined) data.version = dto.version;
    if (dto.licenseKey !== undefined) data.licenseKey = dto.licenseKey;

    const updated = await this.prisma.toolAssignment.update({
      where: { id },
      data,
      include: {
        tool: { select: { id: true, name: true, category: true } },
        user: { select: { id: true, fullName: true, email: true } },
      },
    });

    const changes = Object.keys(data)
      .map((k) => `${k}: ${data[k]}`)
      .join(', ');
    await this.prisma.toolAuditLog.create({
      data: {
        assignmentId: id,
        action: 'UPDATED',
        performedBy,
        details: `Actualizado: ${changes}`,
      },
    });

    return updated;
  }

  async removeAssignment(id: number, actor: Actor, performedBy: number) {
    const assignment = await this.prisma.toolAssignment.findUnique({
      where: { id },
      include: { tool: true, user: true },
    });
    if (!assignment) throw new NotFoundException('Asignación no encontrada');
    this.assertMismaEmpresa(actor, assignment.user.companyId);

    await this.prisma.toolAuditLog.create({
      data: {
        assignmentId: id,
        action: 'REMOVED',
        performedBy,
        details: `Herramienta "${assignment.tool.name}" retirada de ${assignment.user.fullName}`,
      },
    });

    await this.prisma.toolAssignment.delete({ where: { id } });
    return { message: 'Asignación eliminada' };
  }

  async getAuditLog(assignmentId: number, actor: Actor) {
    const assignment = await this.prisma.toolAssignment.findUnique({
      where: { id: assignmentId },
      select: { user: { select: { companyId: true } } },
    });
    if (!assignment) throw new NotFoundException('Asignación no encontrada');
    this.assertMismaEmpresa(actor, assignment.user.companyId);

    return this.prisma.toolAuditLog.findMany({
      where: { assignmentId },
      include: {
        performer: { select: { id: true, fullName: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ---------------- Licencias con renovación ----------------
  // Cada licencia pertenece a una empresa (la de quien la crea); el super admin ve todas, pero para crear una
  // necesita entrar con un usuario de empresa.

  /** Licencias de la empresa ordenadas por la fecha de renovación más próxima. */
  async listarLicencias(actor: Actor): Promise<LicenciaRenovacion[]> {
    if (this.esSuperAdmin(actor)) {
      return this.prisma.$queryRawUnsafe<LicenciaRenovacion[]>(
        `SELECT ${COLUMNAS_LICENCIA} FROM "LicenciaRenovacion" ORDER BY "renovacion" ASC, "id" ASC`,
      );
    }
    return this.prisma.$queryRawUnsafe<LicenciaRenovacion[]>(
      `SELECT ${COLUMNAS_LICENCIA} FROM "LicenciaRenovacion" WHERE "companyId" = $1 ORDER BY "renovacion" ASC, "id" ASC`,
      actor.companyId ?? -1,
    );
  }

  private validarFecha(texto: string) {
    const d = new Date(`${texto}T12:00:00.000Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== texto) {
      throw new BadRequestException('La fecha de renovación no es válida.');
    }
  }

  async crearLicencia(dto: CreateLicenciaDto, actor: Actor): Promise<LicenciaRenovacion> {
    if (!actor.companyId) {
      throw new BadRequestException('Entra con un usuario de una empresa para registrar licencias.');
    }
    const nombre = dto.nombre.trim();
    if (!nombre) throw new BadRequestException('Escribe el nombre de la licencia.');
    this.validarFecha(dto.renovacion);
    const filas = await this.prisma.$queryRawUnsafe<LicenciaRenovacion[]>(
      `INSERT INTO "LicenciaRenovacion" ("companyId", "nombre", "empresa", "renovacion", "avisoDias", "notas")
       VALUES ($1, $2, $3, $4::date, $5, $6) RETURNING ${COLUMNAS_LICENCIA}`,
      actor.companyId,
      nombre,
      dto.empresa?.trim() || null,
      dto.renovacion,
      dto.avisoDias ?? 30,
      dto.notas?.trim() || null,
    );
    return filas[0];
  }

  async actualizarLicencia(id: number, dto: UpdateLicenciaDto, actor: Actor): Promise<LicenciaRenovacion> {
    const actuales = await this.prisma.$queryRawUnsafe<LicenciaRenovacion[]>(
      `SELECT ${COLUMNAS_LICENCIA} FROM "LicenciaRenovacion" WHERE "id" = $1`,
      id,
    );
    const actual = actuales[0];
    if (!actual) throw new NotFoundException('Licencia no encontrada');
    this.assertMismaEmpresa(actor, actual.companyId);
    if (dto.renovacion !== undefined) this.validarFecha(dto.renovacion);
    const nombre = dto.nombre !== undefined ? dto.nombre.trim() : actual.nombre;
    if (!nombre) throw new BadRequestException('Escribe el nombre de la licencia.');
    const filas = await this.prisma.$queryRawUnsafe<LicenciaRenovacion[]>(
      `UPDATE "LicenciaRenovacion"
         SET "nombre" = $2, "empresa" = $3, "renovacion" = $4::date, "avisoDias" = $5, "notas" = $6, "updatedAt" = CURRENT_TIMESTAMP
       WHERE "id" = $1 RETURNING ${COLUMNAS_LICENCIA}`,
      id,
      nombre,
      dto.empresa !== undefined ? dto.empresa.trim() || null : actual.empresa,
      dto.renovacion ?? actual.renovacion,
      dto.avisoDias ?? actual.avisoDias,
      dto.notas !== undefined ? dto.notas.trim() || null : actual.notas,
    );
    return filas[0];
  }

  async eliminarLicencia(id: number, actor: Actor) {
    const actuales = await this.prisma.$queryRawUnsafe<{ companyId: number }[]>(
      'SELECT "companyId" FROM "LicenciaRenovacion" WHERE "id" = $1',
      id,
    );
    if (!actuales[0]) throw new NotFoundException('Licencia no encontrada');
    this.assertMismaEmpresa(actor, actuales[0].companyId);
    await this.prisma.$executeRawUnsafe('DELETE FROM "LicenciaRenovacion" WHERE "id" = $1', id);
    return { message: 'Licencia eliminada' };
  }

  async getUsersWithTools(actor: Actor) {
    const users = await this.prisma.user.findMany({
      where: { isActive: true, ...this.filtroEmpresa(actor) },
      select: {
        id: true,
        fullName: true,
        email: true,
        role: true,
        toolAssignments: {
          include: {
            tool: { select: { id: true, name: true, category: true } },
          },
        },
      },
      orderBy: { fullName: 'asc' },
    });
    return users;
  }
}
