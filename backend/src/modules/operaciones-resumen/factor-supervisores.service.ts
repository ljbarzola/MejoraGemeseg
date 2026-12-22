import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { provinciaDeNombreEntidad } from '../personal/utils/entidad-folder-format.util';
import {
  claveSupervisor,
  SIN_PROVINCIA,
  UMBRAL_FACTOR_DEFECTO,
  UMBRAL_FACTOR_MAX,
  UMBRAL_FACTOR_MIN,
  umbralValido,
  type TipoNegocio,
} from './factor-supervisores.util';

/** Tabla de ajustes de indicadores de Operaciones por empresa (nueva, sin modelo Prisma; se crea al arrancar). */
const DDL = [
  `CREATE TABLE IF NOT EXISTS "OpIndicadorConfig" (
    "companyId" INTEGER NOT NULL,
    "factorSupervisoresUmbral" NUMERIC(4,2) NOT NULL DEFAULT 2,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OpIndicadorConfig_pkey" PRIMARY KEY ("companyId")
  )`,
];

const esTipo = (t: string | null | undefined): TipoNegocio => (t === 'PRIVADA' ? 'PRIVADA' : 'PUBLICA');

/**
 * Indicador «Puestos por supervisor» del Resumen de Operaciones. Criterio:
 *  - Puestos: los de contratos ACTIVOS de entidades no archivadas; provincia de la entidad (o la que encabeza su nombre); público/privado
 *    según el tipo de la entidad.
 *  - Supervisor de un puesto: la persona que le asignó Operaciones → Supervisión en el cronograma VIGENTE (hoy, hora de Ecuador, entre su
 *    inicio y su fin) de ese contrato. Un puesto sin cronograma vigente o sin persona asignada queda «sin supervisor».
 *  - Cada supervisor cuenta una sola vez, aunque tenga puestos de los dos tipos y de varias provincias.
 */
@Injectable()
export class FactorSupervisoresService implements OnModuleInit {
  private readonly logger = new Logger(FactorSupervisoresService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    try {
      for (const sql of DDL) await this.prisma.$executeRawUnsafe(sql);
    } catch (err) {
      this.logger.warn(`No se pudo asegurar la tabla de ajustes de indicadores: ${(err as Error).message}`);
    }
  }

  async umbral(companyId: number): Promise<number> {
    const f = await this.prisma.$queryRaw<{ u: unknown }[]>`
      SELECT "factorSupervisoresUmbral" AS u FROM "OpIndicadorConfig" WHERE "companyId" = ${companyId}`;
    const n = f[0] ? Number(f[0].u) : NaN;
    return umbralValido(n) ? n : UMBRAL_FACTOR_DEFECTO;
  }

  async guardarUmbral(companyId: number, umbral: number) {
    if (!umbralValido(umbral))
      throw new BadRequestException(`El máximo debe estar entre ${UMBRAL_FACTOR_MIN} y ${UMBRAL_FACTOR_MAX} puestos por supervisor.`);
    const valor = Math.round(umbral * 100) / 100;
    await this.prisma.$executeRaw`
      INSERT INTO "OpIndicadorConfig" ("companyId", "factorSupervisoresUmbral", "updatedAt") VALUES (${companyId}, ${valor}, NOW())
      ON CONFLICT ("companyId") DO UPDATE SET "factorSupervisoresUmbral" = EXCLUDED."factorSupervisoresUmbral", "updatedAt" = NOW()`;
    return this.obtener(companyId);
  }

  async obtener(companyId: number) {
    const umbral = await this.umbral(companyId);
    const [puestosBd, asignados] = await Promise.all([
      this.prisma.$queryRaw<{ id: number; puesto: string; entidad: string; provincia: string | null; tipo: string | null; contratoId: number; contrato: string }[]>`
        SELECT ps."id", ps."nombre" AS puesto, e."nombre" AS entidad, e."provincia", e."tipo", ct."id" AS "contratoId", ct."numero" AS contrato
          FROM "CPPuestoServicio" ps
          JOIN "CPContrato" ct ON ct."id" = ps."contratoId"
          JOIN "CPEntidadPublica" e ON e."id" = ct."entidadId"
         WHERE ps."companyId" = ${companyId} AND ct."estado" = 'ACTIVO' AND e."archivada" = false
           AND (NOW() AT TIME ZONE 'America/Guayaquil')::date BETWEEN ct."fechaInicio" AND ct."fechaFin"
         ORDER BY e."nombre", ct."numero", ps."nombre"`,
      this.prisma.$queryRaw<{ puestoId: number; userId: number | null; nombre: string | null; usuario: string | null }[]>`
        SELECT p."puestoId", p."supervisorUserId" AS "userId", p."supervisorNombre" AS nombre, u."fullName" AS usuario
          FROM "CPSupervisionPunto" p
          JOIN "CPSupervisionCronograma" c ON c."id" = p."cronogramaId"
          LEFT JOIN "User" u ON u."id" = p."supervisorUserId"
         WHERE c."companyId" = ${companyId}
           AND (NOW() AT TIME ZONE 'America/Guayaquil')::date BETWEEN c."fechaInicio" AND c."fechaFin"
         ORDER BY c."fechaInicio" DESC, p."id"`,
    ]);

    // Un puesto tiene un solo supervisor vigente; si por error hubiera dos cronogramas, vale el más reciente (el primero de la lista).
    const supervisorDe = new Map<number, { clave: string; nombre: string }>();
    for (const a of asignados) {
      if (supervisorDe.has(a.puestoId)) continue;
      const clave = claveSupervisor(a.userId, a.nombre);
      if (!clave) continue;
      supervisorDe.set(a.puestoId, { clave, nombre: (a.usuario || a.nombre || '').trim() });
    }

    const puestos = puestosBd.map((p) => {
      const s = supervisorDe.get(p.id);
      return {
        id: p.id,
        puesto: p.puesto,
        entidad: p.entidad,
        contratoId: p.contratoId,
        contrato: p.contrato,
        provincia: p.provincia?.trim() || provinciaDeNombreEntidad(p.entidad) || SIN_PROVINCIA,
        tipo: esTipo(p.tipo),
        supervisorClave: s?.clave ?? null,
        supervisorNombre: s?.nombre ?? null,
      };
    });

    return {
      umbral,
      umbralPorDefecto: UMBRAL_FACTOR_DEFECTO,
      umbralMin: UMBRAL_FACTOR_MIN,
      umbralMax: UMBRAL_FACTOR_MAX,
      /** Todos los puestos de contratos vigentes hoy (misma regla que «Hoy en los puestos») con su supervisor vigente (o null). El front filtra por tipo y provincia y agrupa por supervisor. */
      puestos,
    };
  }
}
