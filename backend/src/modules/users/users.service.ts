import {
  Injectable,
  Logger,
  OnModuleInit,
  NotFoundException,
  ConflictException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UpdateMeDto } from './dto/update-me.dto';
import { limpiarTelefono } from './phone.const';
import { PREFERENCE_KEY_PATTERN } from './dto/set-preference.dto';
import { USER_PREFERENCE_DDL } from './user-preference.schema';
import { CLAVE_CAMBIO_CONTRASENA } from '../auth/password-rotation.service';
import { columnasQueApuntanAUsuarios, correoEliminado, historialDe, sqlBorrarPersonales } from './user-eliminar.util';
import * as bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import {
  ALL_SECTIONS,
  SECCIONES_SIEMPRE_VISIBLES,
  SECCIONES_ABIERTAS_SI_ACTIVA,
  SECCIONES_BASE_DEL_ADMIN,
} from '../permissions/permissions.service';

@Injectable()
export class UsersService implements OnModuleInit {
  private readonly logger = new Logger(UsersService.name);

  constructor(private prisma: PrismaService) {}

  // El despliegue no corre migraciones: se asegura aquí la tabla de
  // preferencias (ver user-preference.schema.ts). Si falla, el servicio arranca
  // igual — solo se pierde guardar las preferencias en la cuenta, y el
  // frontend sigue con su caché local.
  async onModuleInit() {
    try {
      for (const sql of USER_PREFERENCE_DDL) {
        await this.prisma.$executeRawUnsafe(sql);
      }
    } catch (err) {
      this.logger.warn(
        `No se pudo asegurar la tabla UserPreference: ${(err as Error).message}`,
      );
    }
  }

  async create(dto: CreateUserDto, companyId?: number | null) {
    const existing = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (existing) {
      throw new ConflictException('Ya existe un usuario con ese correo');
    }

    const hashedPassword = await bcrypt.hash(dto.password, 10);
    const role = dto.role || 'EMPLOYEE';
    const resolvedCompanyId = companyId || null;

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          fullName: dto.fullName,
          email: dto.email,
          password: hashedPassword,
          role,
          documentNumber: dto.documentNumber,
          position: dto.position,
          phone: limpiarTelefono(dto.phone),
          departmentId: dto.departmentId || null,
          roleId: dto.roleId || null,
          companyId: resolvedCompanyId,
        },
        include: {
          department: true,
          roleRelation: true,
        },
      });

      // Sin esto, un usuario nuevo hereda el "permitido por defecto" que el
      // sistema de permisos aplica cuando no existe fila UserPermission (ver
      // section-permission.guard.ts) — quedaría con acceso total pese a que
      // /admin/user-permissions lo muestra sin nada marcado. Employee/Manager
      // arrancan denegados en todo lo que no sea fijo; Admin arranca con todo
      // permitido explícitamente (antes quedaba sin filas = mismo resultado,
      // pero ahora también se ve reflejado correctamente en esa pantalla).
      if (resolvedCompanyId) {
        const fixedRows = await tx.companySection.findMany({
          where: { companyId: resolvedCompanyId, fixedForAll: true },
          select: { section: true },
        });
        const fixedSections = new Set([
          ...SECCIONES_SIEMPRE_VISIBLES,
          ...fixedRows.map((r) => r.section),
        ]);
        const applicableSections = ALL_SECTIONS.filter(
          (s) =>
            !fixedSections.has(s.key) &&
            !SECCIONES_ABIERTAS_SI_ACTIVA.includes(s.key),
        );
        if (applicableSections.length > 0) {
          const allow = role === 'ADMIN';
          // El Gerente nace viendo Administración y Mi Empresa (como siempre, pero ahora es una casilla que
          // su administrador puede quitar o ampliar a «Escribir»). Un usuario normal nace sin nada.
          const gerenteVe = (key: string) =>
            role === 'MANAGER' && SECCIONES_BASE_DEL_ADMIN.includes(key);
          await tx.userPermission.createMany({
            data: applicableSections.map((s) => ({
              userId: user.id,
              section: s.key,
              canView: allow || gerenteVe(s.key),
              canWrite: allow,
            })),
            skipDuplicates: true,
          });
        }
      }

      return user;
    });
  }

  async findAll(
    companyId?: number | null,
    query?: { role?: string; isActive?: string; search?: string },
    viewerRole?: string,
  ) {
    // Los eliminados (con historial) no salen en ninguna lista ni selector.
    const where: any = { eliminadoEn: null };

    if (companyId) {
      where.companyId = companyId;
    } else if (viewerRole !== 'ADMIN') {
      // Sin empresa y sin ser super administrador (ADMIN sin empresa): antes
      // no se filtraba nada y se devolvían los usuarios de TODAS las empresas.
      return [];
    }

    if (query?.role) {
      where.role = query.role;
    }

    if (query?.isActive !== undefined) {
      where.isActive = query.isActive === 'true';
    }

    if (query?.search) {
      where.OR = [
        { fullName: { contains: query.search, mode: 'insensitive' } },
        { email: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    // Un empleado solo necesita elegir personas (responsables, destinatarios,
    // miembros): no ve cédula, rol del sistema, ubicación ni conteos de sus
    // compañeros. Administrador y Gerente ven la ficha completa.
    if (viewerRole === 'EMPLOYEE') {
      return this.prisma.user.findMany({
        where,
        select: {
          id: true,
          fullName: true,
          email: true,
          role: true,
          position: true,
          isActive: true,
          department: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
      });
    }

    const users = await this.prisma.user.findMany({
      where,
      include: {
        department: true,
        roleRelation: true,
        location: true,
        _count: {
          select: {
            createdProjects: true,
            projectMemberships: true,
            taskAssignees: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return users;
  }

  async findOne(id: number) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: {
        department: true,
        roleRelation: true,
        location: true,
        _count: {
          select: {
            createdProjects: true,
            projectMemberships: true,
            taskAssignees: true,
          },
        },
      },
    });

    if (!user) {
      throw new NotFoundException(`Usuario con id ${id} no encontrado`);
    }

    return user;
  }

  // `actorId` = quien edita. Si un administrador cambia la contraseña de OTRA
  // persona se cierran las sesiones abiertas de esa persona; si se la cambia a
  // sí mismo no, para no sacarlo de la app en medio del formulario.
  async update(id: number, dto: UpdateUserDto, actorId?: number) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    // Un eliminado no se edita ni se vuelve a activar: es definitivo.
    if (!user || user.eliminadoEn) {
      throw new NotFoundException(`Usuario con id ${id} no encontrado`);
    }

    if (dto.email && dto.email !== user.email) {
      const existing = await this.prisma.user.findUnique({
        where: { email: dto.email },
      });
      if (existing) {
        throw new ConflictException('Ya existe un usuario con ese correo');
      }
    }

    const data: any = {};
    if (dto.fullName !== undefined) data.fullName = dto.fullName;
    if (dto.email !== undefined) data.email = dto.email;
    if (dto.role !== undefined) data.role = dto.role;
    if (dto.documentNumber !== undefined)
      data.documentNumber = dto.documentNumber;
    if (dto.position !== undefined) data.position = dto.position;
    if (dto.phone !== undefined) data.phone = limpiarTelefono(dto.phone);
    if (dto.departmentId !== undefined) data.departmentId = dto.departmentId;
    if (dto.roleId !== undefined) data.roleId = dto.roleId;
    if (dto.isActive !== undefined) data.isActive = dto.isActive;

    if (dto.locationId !== undefined) {
      if (dto.locationId !== null) {
        // Punto real de aislamiento entre empresas: nunca confiar en un
        // locationId enviado por el cliente sin verificar que pertenece a
        // la misma empresa del usuario que se está editando.
        const location = await this.prisma.companyLocation.findUnique({
          where: { id: dto.locationId },
        });
        if (!location || location.companyId !== user.companyId) {
          throw new ForbiddenException('Ubicación inválida para esta empresa');
        }
      }
      data.locationId = dto.locationId;
    }

    if (dto.password) {
      data.password = await bcrypt.hash(dto.password, 10);
    }

    const actualizado = await this.prisma.user.update({
      where: { id },
      data,
      include: {
        department: true,
        roleRelation: true,
        location: true,
      },
    });

    if (dto.password && actorId !== id) {
      await this.cerrarSesionesDe(id);
    }

    return actualizado;
  }

  // Misma tabla que usa SessionCutoffService (auth): los tokens emitidos antes
  // de este instante dejan de valer. Falla abierto: si no se puede guardar, la
  // contraseña ya cambió y solo se pierde el cierre de sesiones.
  private async cerrarSesionesDe(userId: number) {
    try {
      const validAfter = new Date(Math.floor(Date.now() / 1000) * 1000);
      await this.prisma.userSessionCutoff.upsert({
        where: { userId },
        create: { userId, validAfter },
        update: { validAfter },
      });
    } catch (err) {
      this.logger.error(
        `No se pudieron cerrar las sesiones del usuario ${userId}: ${(err as Error).message}`,
      );
    }
  }

  /**
   * Eliminar es DEFINITIVO (desactivar es lo temporal, 2026-12-29). Sin historial se borra la fila; con historial
   * queda «eliminado»: sin acceso, fuera de las listas y con el correo libre, y sus registros conservan el nombre.
   * Qué es historial: ver user-eliminar.util.ts.
   */
  async remove(id: number, actorId?: number) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user || user.eliminadoEn) {
      throw new NotFoundException(`Usuario con id ${id} no encontrado`);
    }
    if (actorId === id) {
      throw new BadRequestException('No puedes eliminar tu propia cuenta.');
    }
    if (user.role === 'ADMIN' && user.companyId) {
      const otrosAdmins = await this.prisma.user.count({
        where: { companyId: user.companyId, role: 'ADMIN', isActive: true, eliminadoEn: null, id: { not: id } },
      });
      if (otrosAdmins === 0) {
        throw new BadRequestException(
          'Es el único administrador activo de la empresa. Nombra a otro administrador antes de eliminarlo.',
        );
      }
    }

    const refs = await columnasQueApuntanAUsuarios(this.prisma);
    const historial = await historialDe(this.prisma, id, refs);

    if (historial.length === 0) {
      try {
        await this.prisma.$transaction(async (tx) => {
          for (const sql of sqlBorrarPersonales(refs)) await tx.$executeRawUnsafe(sql, id);
          await tx.user.delete({ where: { id } });
        });
        return { modo: 'borrado' as const, message: 'Usuario eliminado definitivamente.' };
      } catch (err) {
        // Algo lo referencia y no lo vimos (p. ej. una tabla nueva con FK): se elimina sin borrar la fila.
        this.logger.warn(`No se pudo borrar la fila del usuario ${id}; queda como eliminado: ${(err as Error).message}`);
      }
    } else {
      this.logger.log(
        `Usuario ${id} con historial (${historial.map((h) => `${h.tabla}.${h.columna}=${h.n}`).join(', ')}): queda como eliminado`,
      );
    }

    await this.prisma.user.update({
      where: { id },
      data: { isActive: false, eliminadoEn: new Date(), email: correoEliminado(id, user.email), password: null },
    });
    await this.cerrarSesionesDe(id);
    return {
      modo: 'eliminado' as const,
      message:
        'Usuario eliminado. Tenía historial, así que su nombre se conserva en esos registros, pero ya no puede entrar ni aparece en las listas.',
    };
  }

  // Lo que una persona puede cambiar de SU propio perfil: solo el teléfono.
  async updateMe(userId: number, dto: UpdateMeDto) {
    if (dto.phone === undefined) return this.getPhone(userId);
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: { phone: limpiarTelefono(dto.phone) },
      select: { phone: true },
    });
    return { phone: user.phone };
  }

  private async getPhone(userId: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { phone: true },
    });
    if (!user) throw new NotFoundException('Usuario no encontrado');
    return { phone: user.phone };
  }

  async getMe(userId: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        fullName: true,
        email: true,
        role: true,
        position: true,
        phone: true,
        documentNumber: true,
        companyId: true,
        department: true,
        roleRelation: true,
        createdAt: true,
        // Solo para saber si tiene contraseña; el hash se quita abajo y nunca sale.
        password: true,
        toolAssignments: {
          include: {
            tool: { select: { id: true, name: true, category: true } },
          },
          orderBy: { createdAt: 'desc' },
        },
        _count: {
          select: {
            createdProjects: true,
            projectMemberships: true,
            taskAssignees: true,
          },
        },
      },
    });

    if (!user) throw new NotFoundException('Usuario no encontrado');
    // Las cuentas que entran solo con Google no tienen contraseña: el perfil
    // usa esto para no ofrecerles "Cambiar contraseña".
    const { password, ...resto } = user;
    return {
      ...resto,
      hasPassword: !!password,
      debeCambiarContrasena: !!password && (await this.cambioContrasenaPendiente(userId)),
    };
  }

  // Bandera que pone PasswordRotationService al arrancar (ver ese archivo).
  // Falla "cerrado": si no se puede leer, no se obliga a nadie.
  private async cambioContrasenaPendiente(userId: number): Promise<boolean> {
    try {
      const fila = await this.prisma.userPreference.findUnique({
        where: { userId_key: { userId, key: CLAVE_CAMBIO_CONTRASENA } },
        select: { value: true },
      });
      return Array.isArray(fila?.value) && fila.value[0] === 'pendiente';
    } catch {
      return false;
    }
  }

  async setActiveAgent(userId: number, agentId: number | null) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('Usuario no encontrado');

    if (agentId !== null) {
      const agent = await this.prisma.agent.findUnique({
        where: { id: agentId },
      });
      if (!agent) throw new NotFoundException('Agente no encontrado');
    }

    return this.prisma.user.update({
      where: { id: userId },
      data: { activeAgentId: agentId },
      select: { id: true, activeAgentId: true },
    });
  }

  async getStats(companyId?: number | null) {
    const where = companyId ? { companyId, eliminadoEn: null } : { eliminadoEn: null };

    const [total, active, byRole] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.count({ where: { ...where, isActive: true } }),
      this.prisma.user.groupBy({
        by: ['role'],
        where,
        _count: { id: true },
      }),
    ]);

    return {
      total,
      active,
      inactive: total - active,
      byRole: byRole.map((r) => ({ role: r.role, count: r._count.id })),
    };
  }

  async getLocations(companyId: number | null) {
    if (!companyId) {
      throw new ForbiddenException('Requiere una empresa asociada');
    }
    return this.prisma.companyLocation.findMany({
      where: { companyId },
      orderBy: { nombre: 'asc' },
    });
  }

  async createLocation(companyId: number | null, nombre: string) {
    if (!companyId) {
      throw new ForbiddenException('Requiere una empresa asociada');
    }
    const trimmed = nombre.trim();

    const existing = await this.prisma.companyLocation.findFirst({
      where: { companyId, nombre: { equals: trimmed, mode: 'insensitive' } },
    });
    if (existing) {
      throw new ConflictException('Ya existe una ubicación con ese nombre');
    }

    try {
      return await this.prisma.companyLocation.create({
        data: { companyId, nombre: trimmed },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        throw new ConflictException('Ya existe una ubicación con ese nombre');
      }
      throw err;
    }
  }

  /** Preferencia personal (null si la persona nunca la guardó). */
  async getPreference(userId: number, key: string) {
    this.assertPreferenceKey(key);
    const row = await this.prisma.userPreference.findUnique({
      where: { userId_key: { userId, key } },
      select: { value: true },
    });
    return { value: row ? (row.value as string[]) : null };
  }

  async setPreference(userId: number, key: string, value: string[]) {
    this.assertPreferenceKey(key);
    const row = await this.prisma.userPreference.upsert({
      where: { userId_key: { userId, key } },
      create: { userId, key, value },
      update: { value },
      select: { value: true },
    });
    return { value: row.value as string[] };
  }

  private assertPreferenceKey(key: string) {
    if (!PREFERENCE_KEY_PATTERN.test(key)) {
      throw new BadRequestException('Preferencia no válida');
    }
  }
}
