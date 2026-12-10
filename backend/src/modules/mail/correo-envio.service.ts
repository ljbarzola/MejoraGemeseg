import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

/**
 * Correo de envío por módulo (2026-12-09). Cada módulo puede tener su propia casilla desde la que salen sus correos
 * (en Operaciones la de Operaciones, en Ventas la de Ventas…). Si un módulo no tiene la suya se usa la general de la
 * empresa (Mi Empresa → Correo de envío, `NotificationConfig.senderEmail`).
 *
 * Operaciones y Custodias comparten UNA casilla («Operaciones y Custodias»): se guarda bajo OPERACIONES.
 */
export const MODULOS_CORREO = ['VENTAS', 'OPERACIONES', 'CONTRATACION_PUBLICA', 'RRHH', 'CONTABILIDAD'] as const;
export type ModuloAlmacen = (typeof MODULOS_CORREO)[number];

/** Quien llama dice desde qué parte del sistema envía; CUSTODIAS usa la casilla de OPERACIONES. */
export type ModuloCorreo = ModuloAlmacen | 'CUSTODIAS';

export const esModuloAlmacen = (m: string): m is ModuloAlmacen => (MODULOS_CORREO as readonly string[]).includes(m);

export const almacenDe = (m: ModuloCorreo): ModuloAlmacen => (m === 'CUSTODIAS' ? 'OPERACIONES' : m);

/** Pantalla donde se configura la casilla de cada módulo; sale en el aviso cuando falta. */
export const PANTALLA_CORREO: Record<ModuloCorreo, string> = {
  VENTAS: 'Ventas → Configuración',
  OPERACIONES: 'Operaciones → Configuración',
  CUSTODIAS: 'Custodias → Configuración',
  CONTRATACION_PUBLICA: 'Contratación pública → Configuración',
  RRHH: 'RRHH → Configuración',
  CONTABILIDAD: 'Contabilidad → Configuración',
};

// Número arbitrario y fijo (mismo patrón que VentasSchemaService): al arrancar varias instancias a la vez, una sola crea la tabla.
const LOCK_ID = 7_190_311;

/**
 * Tabla nueva, sin modelo en schema.prisma (se lee con SQL): el despliegue no corre migraciones y así no hay columnas
 * nuevas sobre tablas que producción ya tiene. Todo es idempotente.
 */
const DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "CorreoEnvioModulo" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "modulo" TEXT NOT NULL,
    "senderEmail" TEXT NOT NULL,
    "senderName" TEXT,
    "updatedBy" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CorreoEnvioModulo_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CorreoEnvioModulo_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CorreoEnvioModulo_companyId_modulo_key" ON "CorreoEnvioModulo"("companyId", "modulo")`,
];

/**
 * Último respaldo de un módulo, después de su casilla y de la general. Contratación pública salía de esta casilla fija
 * de Sistemas antes del correo por módulo; en producción no hay `GMAIL_SENDER_ADDRESS`, así que se conserva para que sus
 * avisos no dejen de salir hasta que alguien configure la casilla de CP o la general.
 */
export const RESPALDO_FIJO: Partial<Record<ModuloAlmacen, string>> = {
  CONTRATACION_PUBLICA: 'sistemas@gemeseg.com',
};

export interface CasillaCorreo {
  senderEmail: string | null;
  senderName: string | null;
}

export interface CasillaModulo extends CasillaCorreo {
  /** La casilla general de la empresa (la que se usa si el módulo no tiene la suya). */
  general: CasillaCorreo;
}

export interface RemitenteResuelto {
  from: string | null;
  fromName: string | null;
  origen: 'MODULO' | 'GENERAL' | 'RESPALDO' | null;
}

@Injectable()
export class CorreoEnvioService implements OnModuleInit {
  private readonly logger = new Logger(CorreoEnvioService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    try {
      await this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRawUnsafe(`SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(${LOCK_ID})) AS candado`);
          const previa = await tx.$queryRawUnsafe<{ existe: string | null }[]>(
            `SELECT to_regclass('"CorreoEnvioModulo"')::text AS existe`,
          );
          const yaExistia = !!previa[0]?.existe;
          for (const sql of DDL) await tx.$executeRawUnsafe(sql);
          // Solo la primera vez: la casilla que ya tenía la empresa (la que se veía en RRHH → Configuración) pasa a ser la
          // de RRHH. Las demás empiezan vacías y usan la general. No se repite para no resucitar una casilla que alguien quitó.
          if (!yaExistia) {
            await tx.$executeRawUnsafe(
              `INSERT INTO "CorreoEnvioModulo" ("companyId", "modulo", "senderEmail", "senderName")
               SELECT "companyId", 'RRHH', "senderEmail", "senderName" FROM "NotificationConfig"
               WHERE "senderEmail" IS NOT NULL AND btrim("senderEmail") <> ''
               ON CONFLICT DO NOTHING`,
            );
          }
        },
        { timeout: 60_000, maxWait: 60_000 },
      );
    } catch (err) {
      // El servidor arranca igual: sin la tabla, todos los envíos usan la casilla general como hasta hoy.
      this.logger.error(`No se pudo preparar la tabla del correo de envío por módulo: ${(err as Error).message}`);
    }
  }

  private async general(companyId: number): Promise<CasillaCorreo> {
    const c = await this.prisma.notificationConfig.findUnique({ where: { companyId } });
    return { senderEmail: c?.senderEmail?.trim() || null, senderName: c?.senderName?.trim() || null };
  }

  private async propia(companyId: number, modulo: ModuloAlmacen): Promise<CasillaCorreo | null> {
    try {
      const filas = await this.prisma.$queryRaw<{ senderEmail: string; senderName: string | null }[]>`
        SELECT "senderEmail", "senderName" FROM "CorreoEnvioModulo"
        WHERE "companyId" = ${companyId} AND "modulo" = ${modulo}`;
      const f = filas[0];
      if (!f?.senderEmail?.trim()) return null;
      return { senderEmail: f.senderEmail.trim(), senderName: f.senderName?.trim() || null };
    } catch (err) {
      this.logger.error(`No se pudo leer el correo de envío del módulo ${modulo}: ${(err as Error).message}`);
      return null;
    }
  }

  /** Lo que se ve en la pantalla de Configuración de un módulo: su casilla y la general (por si queda vacía). */
  async obtener(companyId: number, modulo: ModuloAlmacen): Promise<CasillaModulo> {
    const [propia, general] = await Promise.all([this.propia(companyId, modulo), this.general(companyId)]);
    return { senderEmail: propia?.senderEmail ?? null, senderName: propia?.senderName ?? null, general };
  }

  /** Guarda la casilla de un módulo. Vacía = se quita y el módulo vuelve a usar la general. */
  async guardar(companyId: number, modulo: ModuloAlmacen, datos: { senderEmail?: string; senderName?: string }, userId?: number) {
    const email = (datos.senderEmail ?? '').trim();
    const nombre = (datos.senderName ?? '').trim() || null;
    if (!email) {
      await this.prisma.$executeRaw`DELETE FROM "CorreoEnvioModulo" WHERE "companyId" = ${companyId} AND "modulo" = ${modulo}`;
    } else {
      await this.prisma.$executeRaw`
        INSERT INTO "CorreoEnvioModulo" ("companyId", "modulo", "senderEmail", "senderName", "updatedBy")
        VALUES (${companyId}, ${modulo}, ${email}, ${nombre}, ${userId ?? null})
        ON CONFLICT ("companyId", "modulo")
        DO UPDATE SET "senderEmail" = EXCLUDED."senderEmail", "senderName" = EXCLUDED."senderName",
                      "updatedBy" = EXCLUDED."updatedBy", "updatedAt" = CURRENT_TIMESTAMP`;
    }
    return this.obtener(companyId, modulo);
  }

  /**
   * Desde dónde envía un módulo: su casilla; si no tiene, la general; si tampoco, `from` nulo (y el servicio de correo
   * avisa qué configurar). El nombre acompaña a SU casilla: no se mezcla el nombre de una con el correo de otra.
   */
  async resolver(companyId: number, modulo: ModuloCorreo): Promise<RemitenteResuelto> {
    const propia = await this.propia(companyId, almacenDe(modulo));
    if (propia?.senderEmail) return { from: propia.senderEmail, fromName: propia.senderName, origen: 'MODULO' };
    const general = await this.general(companyId);
    if (general.senderEmail) return { from: general.senderEmail, fromName: general.senderName, origen: 'GENERAL' };
    const respaldo = RESPALDO_FIJO[almacenDe(modulo)];
    if (respaldo) return { from: respaldo, fromName: null, origen: 'RESPALDO' };
    return { from: null, fromName: null, origen: null };
  }
}
