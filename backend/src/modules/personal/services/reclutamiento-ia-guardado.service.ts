import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';

/**
 * Lo que "Analizar con IA" y "Revisar con IA" dejan para no repetir la llamada al volver a abrir un candidato:
 * la última propuesta de separación, la última revisión de archivos y la huella de lo que se aplicó (2026-12-22).
 * Antes se escribía como archivos sueltos dentro de la carpeta del postulante en Drive; ahora vive en la base
 * de datos y Drive queda solo para los documentos de la persona.
 *
 * Tabla nueva y aditiva, creada la primera vez que se usa (los deploys no corren migraciones).
 * Guardar es un extra: nunca lanza, para no frenar el análisis.
 */
const DDL = `CREATE TABLE IF NOT EXISTS "ReclutamientoIaGuardado" (
  "companyId" INTEGER NOT NULL,
  "folderId" TEXT NOT NULL,
  "tipo" TEXT NOT NULL,
  "contenido" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "guardadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("companyId", "folderId", "tipo")
)`;

export type TipoIaGuardado = 'propuesta' | 'revision' | 'huella';

@Injectable()
export class ReclutamientoIaGuardadoService {
  private readonly logger = new Logger(ReclutamientoIaGuardadoService.name);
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

  async guardar(companyId: number, folderId: string, tipo: TipoIaGuardado, contenido: unknown): Promise<void> {
    if (!companyId || !folderId) return;
    try {
      await this.asegurarTabla();
      await this.prisma.$executeRaw`
        INSERT INTO "ReclutamientoIaGuardado" ("companyId", "folderId", "tipo", "contenido", "guardadoEn")
        VALUES (${companyId}, ${folderId}, ${tipo}, ${JSON.stringify(contenido ?? {})}::jsonb, now())
        ON CONFLICT ("companyId", "folderId", "tipo") DO UPDATE
          SET "contenido" = EXCLUDED."contenido", "guardadoEn" = EXCLUDED."guardadoEn"`;
    } catch (err) {
      this.logger.warn(`No se pudo guardar el resultado de la IA (${tipo}) de ${folderId}: ${(err as Error).message}`);
    }
  }

  async obtener(companyId: number, folderId: string, tipo: TipoIaGuardado): Promise<any | null> {
    if (!companyId || !folderId) return null;
    try {
      await this.asegurarTabla();
      const filas = await this.prisma.$queryRaw<{ contenido: any }[]>`
        SELECT "contenido" FROM "ReclutamientoIaGuardado"
        WHERE "companyId" = ${companyId} AND "folderId" = ${folderId} AND "tipo" = ${tipo}`;
      return filas[0]?.contenido ?? null;
    } catch (err) {
      this.logger.warn(`No se pudo leer el resultado de la IA (${tipo}) de ${folderId}: ${(err as Error).message}`);
      return null;
    }
  }

  async borrar(companyId: number, folderId: string, tipo: TipoIaGuardado): Promise<void> {
    if (!companyId || !folderId) return;
    try {
      await this.asegurarTabla();
      await this.prisma.$executeRaw`
        DELETE FROM "ReclutamientoIaGuardado"
        WHERE "companyId" = ${companyId} AND "folderId" = ${folderId} AND "tipo" = ${tipo}`;
    } catch (err) {
      this.logger.warn(`No se pudo borrar el resultado de la IA (${tipo}) de ${folderId}: ${(err as Error).message}`);
    }
  }
}
