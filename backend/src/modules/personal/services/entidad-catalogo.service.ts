import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { normalizarTexto } from '../../contratacion-publica/horarios/horarios-importar.util';
import { provinciaDeNombreEntidad } from '../utils/entidad-folder-format.util';

/**
 * Un solo catálogo de entidades (2026-12-11). El catálogo de verdad es el de Contratación Pública («CPEntidadPublica»: el
 * mismo que usan Operaciones y los contratos). La tabla «Entidad» de RRHH NO se borra ni se reemplaza: sigue guardando lo que
 * es solo de RRHH (los requisitos de documentos de cada entidad, el historial de asignaciones de guardias y la carpeta de
 * Drive del cumplimiento) y ahora cada fila se ENLAZA con su entidad de Contratación Pública por la columna nueva
 * «cpEntidadId» (aditiva y opcional, creada al arrancar).
 *
 * Qué pasa con las entidades que RRHH ya tenía:
 *  - Si el nombre coincide con el de una entidad de Contratación Pública (sin tildes, mayúsculas ni el «Provincia - » del
 *    inicio) se enlazan solas: conservan sus requisitos y asignaciones.
 *  - Si no coincide, quedan como «Sin enlazar»: no se pierde nada y RRHH las enlaza a mano con una de Contratación Pública.
 *  - A cada entidad de Contratación Pública que RRHH no tenía se le crea su fila vacía en RRHH (sin requisitos propios).
 * El nombre, el tipo y si está activa salen siempre de Contratación Pública.
 */
@Injectable()
export class EntidadCatalogoService implements OnModuleInit {
  private readonly logger = new Logger(EntidadCatalogoService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    try {
      await this.prisma.$executeRawUnsafe(`ALTER TABLE "Entidad" ADD COLUMN IF NOT EXISTS "cpEntidadId" INTEGER`);
      await this.prisma.$executeRawUnsafe(
        `CREATE UNIQUE INDEX IF NOT EXISTS "Entidad_cpEntidadId_key" ON "Entidad" ("cpEntidadId") WHERE "cpEntidadId" IS NOT NULL`,
      );
    } catch (err) {
      this.logger.warn(`No se pudo asegurar el enlace de entidades de RRHH con Contratación Pública: ${(err as Error).message}`);
    }
  }

  /** Clave para comparar nombres: sin tildes ni mayúsculas y sin el «Provincia - » del inicio. */
  static clave(nombre: string): string {
    const n = (nombre ?? '').trim();
    const sinProvincia = provinciaDeNombreEntidad(n) ? n.split('-').slice(1).join('-') : n;
    return normalizarTexto(sinProvincia);
  }

  /** Une los dos catálogos (idempotente y aditivo): enlaza por nombre, crea la fila de RRHH que falte y copia tipo/estado. */
  async sincronizar(companyId: number): Promise<void> {
    try {
      const cps = await this.prisma.$queryRaw<{ id: number; nombre: string; tipo: string; archivada: boolean }[]>`
        SELECT "id", "nombre", "tipo", "archivada" FROM "CPEntidadPublica" WHERE "companyId" = ${companyId} ORDER BY "id"`;
      const ents = await this.prisma.$queryRaw<{ id: number; nombre: string; cpEntidadId: number | null }[]>`
        SELECT "id", "nombre", "cpEntidadId" FROM "Entidad" WHERE "companyId" = ${companyId} ORDER BY "id"`;
      const enlazadas = new Set(ents.filter((e) => e.cpEntidadId != null).map((e) => e.cpEntidadId as number));
      const libres = ents.filter((e) => e.cpEntidadId == null);
      // Las que solo tienen órdenes terminadas no crean fila en RRHH (ver entidad-historica.util).
      const historicas = await this.historicas(companyId);
      for (const cp of cps) {
        if (enlazadas.has(cp.id)) continue;
        const k = EntidadCatalogoService.clave(cp.nombre);
        const idx = k ? libres.findIndex((e) => EntidadCatalogoService.clave(e.nombre) === k) : -1;
        if (idx >= 0) {
          const [e] = libres.splice(idx, 1);
          await this.prisma.$executeRaw`UPDATE "Entidad" SET "cpEntidadId" = ${cp.id} WHERE "id" = ${e.id} AND "companyId" = ${companyId} AND "cpEntidadId" IS NULL`;
        } else if (!cp.archivada && !historicas.has(cp.id)) {
          await this.prisma.$executeRaw`
            INSERT INTO "Entidad" ("nombre", "tipo", "activo", "companyId", "cpEntidadId", "updatedAt")
            VALUES (${cp.nombre}, ${cp.tipo}, true, ${companyId}, ${cp.id}, now())
            ON CONFLICT DO NOTHING`;
        }
      }
      // Tipo y estado salen de Contratación Pública (el nombre no se toca: la sincronización de Drive lo compara con la carpeta).
      await this.prisma.$executeRaw`
        UPDATE "Entidad" e SET "tipo" = c."tipo", "activo" = NOT c."archivada", "updatedAt" = now()
          FROM "CPEntidadPublica" c
         WHERE e."cpEntidadId" = c."id" AND e."companyId" = ${companyId} AND c."companyId" = ${companyId}
           AND (e."tipo" <> c."tipo" OR e."activo" = c."archivada")`;
    } catch (err) {
      // Sin el catálogo unido la lista de RRHH sigue funcionando con lo que ya tenía.
      this.logger.warn(`No se pudo unir el catálogo de entidades de RRHH con el de Contratación Pública: ${(err as Error).message}`);
    }
  }

  /** Las entidades de RRHH con el nombre, tipo y estado del catálogo único. `enlazada` = false → entidad vieja sin enlazar. */
  async listar(companyId: number) {
    await this.sincronizar(companyId);
    const filas = await this.prisma.$queryRaw<
      {
        id: number; nombre: string; tipo: string; activo: boolean; driveFolderId: string | null; companyId: number; createdAt: Date; updatedAt: Date;
        cpEntidadId: number | null; cpNombre: string | null; cpTipo: string | null; cpArchivada: boolean | null;
      }[]
    >`
      SELECT e."id", e."nombre", e."tipo", e."activo", e."driveFolderId", e."companyId", e."createdAt", e."updatedAt", e."cpEntidadId",
             c."nombre" AS "cpNombre", c."tipo" AS "cpTipo", c."archivada" AS "cpArchivada"
        FROM "Entidad" e
        LEFT JOIN "CPEntidadPublica" c ON c."id" = e."cpEntidadId" AND c."companyId" = e."companyId"
       WHERE e."companyId" = ${companyId}`;
    return filas
      .map((f) => {
        const enlazada = f.cpEntidadId != null && f.cpNombre != null;
        return {
          id: f.id,
          nombre: enlazada ? (f.cpNombre as string) : f.nombre,
          tipo: enlazada ? (f.cpTipo as string) : f.tipo,
          activo: enlazada ? !f.cpArchivada : f.activo,
          driveFolderId: f.driveFolderId,
          companyId: f.companyId,
          createdAt: f.createdAt,
          updatedAt: f.updatedAt,
          cpEntidadId: enlazada ? f.cpEntidadId : null,
          enlazada,
          // Nombre con el que RRHH la tenía antes (carpeta de Drive), solo si es distinto del oficial.
          nombreRrhh: enlazada && f.nombre !== f.cpNombre ? f.nombre : null,
        };
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  /** ¿Esta fila de RRHH está enlazada con una entidad de Contratación Pública? */
  async cpIdDe(id: number, companyId: number): Promise<number | null> {
    const f = await this.prisma.$queryRaw<{ cpEntidadId: number | null }[]>`
      SELECT "cpEntidadId" FROM "Entidad" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return f[0]?.cpEntidadId ?? null;
  }

  /** Entidades de Contratación Pública a las que se puede enlazar una entidad vieja de RRHH. */
  async opcionesParaEnlazar(companyId: number) {
    await this.sincronizar(companyId);
    const historicas = await this.historicas(companyId);
    const opciones = await this.prisma.$queryRaw<{ id: number; nombre: string; tipo: string; archivada: boolean; libre: boolean }[]>`
      SELECT c."id", c."nombre", c."tipo", c."archivada",
             COALESCE(NOT EXISTS (
               SELECT 1 FROM "Entidad" e
                WHERE e."cpEntidadId" = c."id" AND e."companyId" = ${companyId}
                  AND (e."driveFolderId" IS NOT NULL
                       OR EXISTS (SELECT 1 FROM "RequisitoDocumento" r WHERE r."entidadId" = e."id")
                       OR EXISTS (SELECT 1 FROM "AsignacionGuardia" a WHERE a."entidadId" = e."id"))
             ), true) AS "libre"
        FROM "CPEntidadPublica" c
       WHERE c."companyId" = ${companyId}
       ORDER BY c."nombre"`;
    return opciones.filter((o) => !historicas.has(o.id));
  }

  /** Vigencias de los contratos de la entidad enlazada (solo lectura para RRHH: sin montos). */
  async contratos(id: number, companyId: number) {
    const cpId = await this.cpIdDe(id, companyId);
    if (cpId == null) return [];
    return this.prisma.$queryRaw<{ id: number; numero: string; objeto: string | null; estado: string; fechaInicio: Date; fechaFin: Date }[]>`
      SELECT "id", "numero", "objeto", "estado"::text AS "estado", "fechaInicio", "fechaFin"
        FROM "CPContrato" WHERE "entidadId" = ${cpId} AND "companyId" = ${companyId}
       ORDER BY "fechaFin" DESC`;
  }

  private async historicas(companyId: number): Promise<Set<number>> {
    const filas = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT "entidadId" AS "id" FROM "CPContrato" WHERE "companyId" = ${companyId}
       GROUP BY "entidadId" HAVING bool_and("estado" = 'FINALIZADO')`;
    return new Set((filas ?? []).map((f) => f.id));
  }

  /**
   * Enlaza una entidad vieja de RRHH (sin enlazar) con una de Contratación Pública. Si esa ya tenía su fila vacía en RRHH
   * (creada sola, sin requisitos, asignaciones ni carpeta) se quita esa fila vacía; si tuviera algo propio no se junta
   * nada solo: se avisa para no mezclar datos.
   */
  async enlazar(id: number, companyId: number, cpEntidadId: number) {
    const vieja = (await this.prisma.$queryRaw<{ id: number; cpEntidadId: number | null }[]>`
      SELECT "id", "cpEntidadId" FROM "Entidad" WHERE "id" = ${id} AND "companyId" = ${companyId}`)[0];
    if (!vieja) throw new NotFoundException('Entidad no encontrada');
    if (vieja.cpEntidadId != null) throw new BadRequestException('Esta entidad ya está enlazada con Contratación Pública.');
    const cp = (await this.prisma.$queryRaw<{ id: number; tipo: string; archivada: boolean }[]>`
      SELECT "id", "tipo", "archivada" FROM "CPEntidadPublica" WHERE "id" = ${cpEntidadId} AND "companyId" = ${companyId}`)[0];
    if (!cp) throw new NotFoundException('No se encontró esa entidad en Contratación Pública.');
    const destino = (await this.prisma.$queryRaw<{ id: number; propio: boolean }[]>`
      SELECT e."id",
             (e."driveFolderId" IS NOT NULL
              OR EXISTS (SELECT 1 FROM "RequisitoDocumento" r WHERE r."entidadId" = e."id")
              OR EXISTS (SELECT 1 FROM "AsignacionGuardia" a WHERE a."entidadId" = e."id")) AS "propio"
        FROM "Entidad" e WHERE e."cpEntidadId" = ${cp.id} AND e."companyId" = ${companyId}`)[0];
    if (destino?.propio) {
      throw new BadRequestException('Esa entidad de Contratación Pública ya tiene requisitos, asignaciones o carpeta propios en RRHH. Elige otra o pide a Sistemas que las junte.');
    }
    if (destino) await this.prisma.$executeRaw`DELETE FROM "Entidad" WHERE "id" = ${destino.id} AND "companyId" = ${companyId}`;
    await this.prisma.$executeRaw`
      UPDATE "Entidad" SET "cpEntidadId" = ${cp.id}, "tipo" = ${cp.tipo}, "activo" = ${!cp.archivada}, "updatedAt" = now()
       WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return { ok: true };
  }
}
