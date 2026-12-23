import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { SupervisoresService } from '../contratacion-publica/supervision/supervisores.service';
import { PrismaService } from '../../prisma/prisma.service';
import { provinciaDeNombreEntidad } from '../personal/utils/entidad-folder-format.util';
import {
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
 *  - Supervisor de un puesto: quien lo tiene fijo en Supervisión → Supervisores (titular; el suplente solo si no hay titular). Un puesto sin
 *    supervisor fijo queda «sin supervisor». Es la misma cuenta que muestra la pestaña Supervisores.
 *  - Cada supervisor cuenta una sola vez, aunque tenga puestos de los dos tipos y de varias provincias.
 */
@Injectable()
export class FactorSupervisoresService implements OnModuleInit {
  private readonly logger = new Logger(FactorSupervisoresService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly supervisores: SupervisoresService,
  ) {}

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
      this.supervisores.puestos(companyId),
    ]);

    // Una sola cuenta con la pestaña Supervisión → Supervisores (2026-12-22): el supervisor de un puesto es quien tiene ese puesto fijo
    // (titular primero; el suplente solo cuenta si no hay titular). Así Resumen y Supervisión dan las mismas cifras.
    const supervisorDe = new Map<number, { clave: string; nombre: string }>();
    for (const f of asignados) {
      const a = [...f.asignados].sort((x, y) => (x.rol === y.rol ? 0 : x.rol === 'TITULAR' ? -1 : 1))[0];
      if (a) supervisorDe.set(f.puestoId, { clave: `g${a.guardiaId}`, nombre: a.nombre });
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
