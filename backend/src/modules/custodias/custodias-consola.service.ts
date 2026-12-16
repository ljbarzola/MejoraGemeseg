import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { PermissionsService } from '../permissions/permissions.service';

/**
 * Perfil «Consola» de Custodias (M-086, 2026-12-15). La consola da seguimiento en Monitoreo, atiende las alertas y
 * marca la salida de un viaje, pero NO edita ni programa viajes. Se resuelve con el permiso de siempre: la persona
 * tiene «Ver» en Custodias (para abrir Monitoreo y los viajes) y, además, se la marca como consola en
 * Configuración → Seguimiento. Quien ya tenía «Escribir» en Custodias sigue haciendo todo lo de antes; el perfil
 * solo AMPLÍA lo que puede hacer alguien que antes solo veía. Tabla nueva `CustodiaConsola` (sin modelo de Prisma).
 */
@Injectable()
export class CustodiasConsolaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
  ) {}

  /** ¿Esta persona está marcada como consola en su empresa? */
  async esConsola(companyId: number, userId: number): Promise<boolean> {
    const filas = await this.prisma.$queryRaw<{ n: number }[]>`
      SELECT 1 AS "n" FROM "CustodiaConsola" WHERE "companyId" = ${companyId} AND "userId" = ${userId} LIMIT 1`;
    return filas.length > 0;
  }

  /**
   * Escribe en Custodias (todo) o es consola (solo seguimiento). El super admin pasa siempre. Se llama desde las
   * rutas que dejan trabajar a la consola; las demás siguen pidiendo «Escribir».
   */
  async puedeOperarConsola(user: { userId: number; role: string; companyId: number | null }): Promise<boolean> {
    if (this.permissions.isSuperAdmin(user)) return true;
    if (!user.companyId) return false;
    if (await this.permissions.hasSectionAccess(user, 'CUSTODIAS', 'write')) return true;
    if (!(await this.permissions.hasSectionAccess(user, 'CUSTODIAS', 'view'))) return false;
    return this.esConsola(user.companyId, user.userId);
  }

  /** «Escribir» en Custodias (o super admin). */
  async tieneEscritura(user: { userId: number; role: string; companyId: number | null }): Promise<boolean> {
    if (this.permissions.isSuperAdmin(user)) return true;
    return this.permissions.hasSectionAccess(user, 'CUSTODIAS', 'write');
  }

  async exigirOperarConsola(user: { userId: number; role: string; companyId: number | null }) {
    if (!(await this.puedeOperarConsola(user))) {
      throw new ForbiddenException('No tienes permiso para modificar esto');
    }
  }

  /** Personas de la empresa con acceso a Custodias y si son consola (para la pantalla de Configuración). */
  async listar(companyId: number) {
    const [accesos, marcadas] = await Promise.all([
      this.permissions.getUsersWithSectionAccess(['CUSTODIAS']),
      this.prisma.$queryRaw<{ userId: number }[]>`SELECT "userId" FROM "CustodiaConsola" WHERE "companyId" = ${companyId}`,
    ]);
    const consola = new Set(marcadas.map((m) => m.userId));
    const usuarios = accesos
      .filter((u) => u.companyId === companyId)
      .map((u) => ({ id: u.id, nombre: u.fullName, correo: u.email, esConsola: consola.has(u.id) }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    return { usuarios };
  }

  /** Deja marcadas EXACTAMENTE estas personas (solo de esta empresa y con acceso a Custodias). */
  async guardar(companyId: number, userIds: unknown, porUserId: number) {
    if (!Array.isArray(userIds) || userIds.some((x) => typeof x !== 'number' || !Number.isInteger(x) || x <= 0)) {
      throw new BadRequestException('La lista de personas no es válida.');
    }
    const pedidos = [...new Set(userIds as number[])];
    if (pedidos.length > 200) throw new BadRequestException('Son demasiadas personas.');
    const validos = new Set((await this.listar(companyId)).usuarios.map((u) => u.id));
    if (pedidos.some((id) => !validos.has(id))) {
      throw new BadRequestException('Solo puedes elegir personas de tu empresa con acceso a Custodias.');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`DELETE FROM "CustodiaConsola" WHERE "companyId" = ${companyId}`;
      for (const id of pedidos) {
        await tx.$executeRaw`
          INSERT INTO "CustodiaConsola" ("companyId", "userId", "porUserId") VALUES (${companyId}, ${id}, ${porUserId})`;
      }
    });
    return this.listar(companyId);
  }
}
