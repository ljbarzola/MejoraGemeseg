import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';

/**
 * Última lista de candidatos que se trajo al sincronizar Reclutamiento (2026-12-22). Antes la lista solo vivía en la memoria del
 * navegador (localStorage): al recargar en otro navegador, o con la caché llena, los candidatos desaparecían hasta volver a
 * sincronizar. Ahora cada sincronización exitosa deja aquí una foto COMPLETA por empresa (se reemplaza entera, así nunca se duplican)
 * y la pantalla la pide al abrir.
 *
 * Solo guarda lo que la sincronización ya devolvió (sin archivos: nombres y ids de Drive); no escribe nada en Drive.
 * Tabla nueva y aditiva, creada la primera vez que se usa (los deploys no corren migraciones).
 */
const DDL = `CREATE TABLE IF NOT EXISTS "ReclutamientoCandidatosGuardados" (
  "companyId" INTEGER PRIMARY KEY,
  "candidatos" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "total" INTEGER NOT NULL DEFAULT 0,
  "sincronizadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
)`;

export interface CandidatosGuardados {
  candidatos: unknown[];
  sincronizadoEn: string;
}

@Injectable()
export class ReclutamientoCandidatosGuardadosService {
  private readonly logger = new Logger(ReclutamientoCandidatosGuardadosService.name);
  private tabla: Promise<void> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  private asegurarTabla(): Promise<void> {
    if (!this.tabla) {
      this.tabla = this.prisma.$executeRawUnsafe(DDL).then(() => undefined);
      // Si falló, se reintenta la próxima vez (no se queda el rechazo guardado).
      this.tabla.catch(() => { this.tabla = null; });
    }
    return this.tabla;
  }

  /** Reemplaza la lista guardada de la empresa por la recién sincronizada. Nunca lanza: guardar es un extra, no debe romper la sincronización. */
  async guardar(companyId: number, candidatos: unknown[]): Promise<void> {
    if (!companyId || !Array.isArray(candidatos)) return;
    try {
      await this.asegurarTabla();
      await this.prisma.$executeRaw`
        INSERT INTO "ReclutamientoCandidatosGuardados" ("companyId", "candidatos", "total", "sincronizadoEn")
        VALUES (${companyId}, ${JSON.stringify(candidatos)}::jsonb, ${candidatos.length}, now())
        ON CONFLICT ("companyId") DO UPDATE
          SET "candidatos" = EXCLUDED."candidatos", "total" = EXCLUDED."total", "sincronizadoEn" = EXCLUDED."sincronizadoEn"`;
    } catch (err) {
      this.logger.warn(`No se pudo guardar la lista de candidatos de la empresa ${companyId}: ${(err as Error).message}`);
    }
  }

  /** La última lista guardada de la empresa, o null si aún no hay ninguna (o no se pudo leer). */
  async obtener(companyId: number): Promise<CandidatosGuardados | null> {
    if (!companyId) return null;
    try {
      await this.asegurarTabla();
      const filas = await this.prisma.$queryRaw<{ candidatos: unknown[]; sincronizadoEn: Date }[]>`
        SELECT "candidatos", "sincronizadoEn" FROM "ReclutamientoCandidatosGuardados" WHERE "companyId" = ${companyId}`;
      const f = filas[0];
      return f ? { candidatos: Array.isArray(f.candidatos) ? f.candidatos : [], sincronizadoEn: new Date(f.sincronizadoEn).toISOString() } : null;
    } catch (err) {
      this.logger.warn(`No se pudo leer la lista de candidatos de la empresa ${companyId}: ${(err as Error).message}`);
      return null;
    }
  }
}
