import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';

export const UMBRAL_PROVINCIA_POR_DEFECTO = 10;

/**
 * Ajustes del Dashboard de Contratación Pública (2026-12-17). Hoy uno solo: desde cuántos contratos vigentes en una provincia
 * el Dashboard avisa que conviene un asesor comercial ahí (10 por defecto). Una fila por empresa, tabla propia creada al arrancar
 * (cp-economista.schema.ts); sin fila vale el valor por defecto.
 */
@Injectable()
export class CPConfigDashboardService {
  private readonly logger = new Logger(CPConfigDashboardService.name);

  constructor(private readonly prisma: PrismaService) {}

  async umbralProvincia(companyId: number): Promise<number> {
    try {
      const filas = await this.prisma.$queryRawUnsafe<{ umbral: number }[]>(
        'SELECT "umbralContratosProvincia" AS umbral FROM "CPConfigDashboard" WHERE "companyId" = $1',
        companyId,
      );
      const n = Number(filas[0]?.umbral);
      return Number.isInteger(n) && n >= 1 ? n : UMBRAL_PROVINCIA_POR_DEFECTO;
    } catch (e) {
      this.logger.warn(`No se pudo leer el ajuste del Dashboard: ${(e as Error).message}`);
      return UMBRAL_PROVINCIA_POR_DEFECTO;
    }
  }

  async obtener(companyId: number) {
    return { umbralContratosProvincia: await this.umbralProvincia(companyId), porDefecto: UMBRAL_PROVINCIA_POR_DEFECTO };
  }

  async guardar(companyId: number, umbral: unknown) {
    const n = Number(umbral);
    if (!Number.isInteger(n) || n < 1 || n > 500) {
      throw new BadRequestException('Escribe un número entero entre 1 y 500.');
    }
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO "CPConfigDashboard" ("companyId", "umbralContratosProvincia") VALUES ($1, $2)
       ON CONFLICT ("companyId") DO UPDATE SET "umbralContratosProvincia" = EXCLUDED."umbralContratosProvincia", "updatedAt" = now()`,
      companyId,
      n,
    );
    return this.obtener(companyId);
  }
}
