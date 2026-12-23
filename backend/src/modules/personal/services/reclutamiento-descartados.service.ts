import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';

/**
 * Candidatos descartados de Reclutamiento (2026-12-22). «Descartar» es solo una marca de RRHH con su motivo: NO borra nada,
 * NO mueve ni renombra la carpeta de Drive del candidato y NO envía ningún correo. «Reactivar» quita la marca.
 *
 * La lista de candidatos se arma de nuevo en cada sincronización con Drive, así que la marca vive aparte, en una tabla nueva y
 * aditiva (se crea la primera vez que se usa; los deploys no corren migraciones), enlazada por el id de la carpeta del candidato.
 */
const DDL = `CREATE TABLE IF NOT EXISTS "ReclutamientoCandidatoDescartado" (
  "companyId" INTEGER NOT NULL,
  "candidatoId" TEXT NOT NULL,
  "motivo" TEXT NOT NULL,
  "descartadoPor" INTEGER,
  "descartadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "reactivadoEn" TIMESTAMPTZ(3),
  PRIMARY KEY ("companyId", "candidatoId")
)`;

export interface CandidatoDescartado {
  candidatoId: string;
  motivo: string;
  descartadoEn: string;
  descartadoPorNombre: string | null;
}

@Injectable()
export class ReclutamientoDescartadosService {
  private readonly logger = new Logger(ReclutamientoDescartadosService.name);
  private tabla: Promise<void> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  private asegurarTabla(): Promise<void> {
    if (!this.tabla) {
      this.tabla = this.prisma.$executeRawUnsafe(DDL).then(() => undefined);
      this.tabla.catch(() => { this.tabla = null; });
    }
    return this.tabla;
  }

  async listar(companyId: number): Promise<CandidatoDescartado[]> {
    try {
      await this.asegurarTabla();
      const filas = await this.prisma.$queryRaw<{ candidatoId: string; motivo: string; descartadoEn: Date; nombre: string | null }[]>`
        SELECT d."candidatoId", d."motivo", d."descartadoEn", u."fullName" AS "nombre"
          FROM "ReclutamientoCandidatoDescartado" d
          LEFT JOIN "User" u ON u."id" = d."descartadoPor"
         WHERE d."companyId" = ${companyId} AND d."reactivadoEn" IS NULL
         ORDER BY d."descartadoEn" DESC`;
      return filas.map((f) => ({
        candidatoId: f.candidatoId,
        motivo: f.motivo,
        descartadoEn: new Date(f.descartadoEn).toISOString(),
        descartadoPorNombre: f.nombre,
      }));
    } catch (err) {
      this.logger.warn(`No se pudo leer los candidatos descartados de la empresa ${companyId}: ${(err as Error).message}`);
      return [];
    }
  }

  async estaDescartado(companyId: number, candidatoId: string): Promise<boolean> {
    return (await this.listar(companyId)).some((d) => d.candidatoId === candidatoId);
  }

  async descartar(companyId: number, userId: number, candidatoId: string, motivoCrudo: unknown): Promise<CandidatoDescartado[]> {
    const motivo = typeof motivoCrudo === 'string' ? motivoCrudo.trim().slice(0, 500) : '';
    if (!candidatoId?.trim()) throw new BadRequestException('Falta el candidato.');
    if (motivo.length < 3) throw new BadRequestException('Escribe el motivo por el que se descarta al candidato.');
    try {
      await this.asegurarTabla();
      await this.prisma.$executeRaw`
        INSERT INTO "ReclutamientoCandidatoDescartado" ("companyId", "candidatoId", "motivo", "descartadoPor", "descartadoEn", "reactivadoEn")
        VALUES (${companyId}, ${candidatoId}, ${motivo}, ${userId ?? null}, now(), NULL)
        ON CONFLICT ("companyId", "candidatoId") DO UPDATE
          SET "motivo" = EXCLUDED."motivo", "descartadoPor" = EXCLUDED."descartadoPor", "descartadoEn" = now(), "reactivadoEn" = NULL`;
    } catch (err) {
      this.logger.error(`No se pudo descartar al candidato ${candidatoId}: ${(err as Error).message}`);
      throw new BadRequestException('No se pudo descartar al candidato. Inténtalo de nuevo.');
    }
    return this.listar(companyId);
  }

  async reactivar(companyId: number, candidatoId: string): Promise<CandidatoDescartado[]> {
    try {
      await this.asegurarTabla();
      await this.prisma.$executeRaw`
        UPDATE "ReclutamientoCandidatoDescartado" SET "reactivadoEn" = now()
         WHERE "companyId" = ${companyId} AND "candidatoId" = ${candidatoId} AND "reactivadoEn" IS NULL`;
    } catch (err) {
      this.logger.error(`No se pudo reactivar al candidato ${candidatoId}: ${(err as Error).message}`);
      throw new BadRequestException('No se pudo reactivar al candidato. Inténtalo de nuevo.');
    }
    return this.listar(companyId);
  }
}
