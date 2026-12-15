import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { MarketingService } from './marketing.service';

/**
 * Aprobación por pieza (M-164): BORRADOR → POR_APROBAR → APROBADO | RECHAZADO (con motivo).
 * No llama a ninguna IA ni genera archivos. «Aprobar todo» de la campaña sigue existiendo; cuando la última
 * pieza pendiente se aprueba una por una, la campaña queda aprobada sola (con lo mismo que «Aprobar todo»).
 */

interface FilaPieza {
  id: number;
  campaignId: number;
  estado: string;
  titulo: string | null;
  enviadoAprobacionPorId: number | null;
  campanaEstado: string;
  campanaNombre: string | null;
  campanaIdea: string;
  campanaCreadaPorId: number;
}

export interface PiezaPorAprobar {
  id: number;
  campaignId: number;
  campania: string;
  tipo: string;
  canal: string | null;
  titulo: string | null;
  extracto: string;
  enviadoPor: string | null;
  enviadoEn: Date | null;
  tieneArchivo: boolean;
}

@Injectable()
export class MarketingAprobacionService {
  private readonly logger = new Logger(MarketingAprobacionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly marketing: MarketingService,
    private readonly notifications: NotificationsService,
  ) {}

  private async pieza(companyId: number, pieceId: number): Promise<FilaPieza> {
    const filas = await this.prisma.$queryRaw<FilaPieza[]>`
      SELECT p."id", p."campaignId", p."estado", p."titulo", p."enviadoAprobacionPorId",
             c."estado" AS "campanaEstado", c."nombre" AS "campanaNombre", c."idea" AS "campanaIdea",
             c."createdById" AS "campanaCreadaPorId"
      FROM "MarketingPiece" p
      INNER JOIN "MarketingCampaign" c ON c."id" = p."campaignId"
      WHERE p."id" = ${pieceId} AND p."companyId" = ${companyId} LIMIT 1
    `;
    if (!filas.length) throw new NotFoundException('Pieza no encontrada');
    if (filas[0].campanaEstado === 'APROBADA') {
      throw new BadRequestException('La campaña está aprobada. Quita la aprobación para cambiar el estado de las piezas.');
    }
    return filas[0];
  }

  private nombreCampania(f: { campanaNombre: string | null; campanaIdea: string }) {
    return (f.campanaNombre?.trim() || f.campanaIdea).slice(0, 80);
  }

  /** Personas activas con permiso de escribir en Marketing (menos quien actúa): las que pueden aprobar. */
  private async otrosAprobadores(companyId: number, userId: number): Promise<number[]> {
    const filas = await this.prisma.$queryRaw<Array<{ id: number }>>`
      SELECT u."id" FROM "UserPermission" up
      INNER JOIN "User" u ON u."id" = up."userId"
      WHERE up."section" = 'MARKETING' AND up."canWrite" = true
        AND u."companyId" = ${companyId} AND u."isActive" = true AND u."id" <> ${userId}
    `;
    return filas.map((f) => f.id);
  }

  private async avisar(companyId: number, userIds: number[], title: string, message: string, link: string) {
    for (const userId of [...new Set(userIds)]) {
      await this.notifications
        .create({ userId, companyId, title, message, link })
        .catch((err) => this.logger.warn(`Aviso de aprobación de Marketing: ${(err as Error).message}`));
    }
  }

  /** Pasa piezas de borrador (o rechazadas, ya corregidas) a «por aprobar». Sin ids: todas las que estén en borrador. */
  async enviar(companyId: number, userId: number, campaignId: number, pieceIds?: number[]) {
    const campana = await this.prisma.$queryRaw<Array<{ estado: string; nombre: string | null; idea: string }>>`
      SELECT "estado", "nombre", "idea" FROM "MarketingCampaign"
      WHERE "id" = ${campaignId} AND "companyId" = ${companyId} LIMIT 1
    `;
    if (!campana.length) throw new NotFoundException('Campaña no encontrada');
    if (campana[0].estado === 'APROBADA') {
      throw new BadRequestException('La campaña ya está aprobada.');
    }
    const ids = pieceIds?.length ? [...new Set(pieceIds)] : null;
    const actualizadas = await this.prisma.$queryRaw<Array<{ id: number }>>`
      UPDATE "MarketingPiece"
      SET "estado" = 'POR_APROBAR', "enviadoAprobacionPorId" = ${userId}, "enviadoAprobacionEn" = CURRENT_TIMESTAMP,
          "motivoRechazo" = NULL, "rechazadoPorId" = NULL, "rechazadoEn" = NULL
      WHERE "campaignId" = ${campaignId} AND "companyId" = ${companyId}
        AND "estado" IN ('BORRADOR', 'RECHAZADO')
        AND (${ids}::int[] IS NULL OR "id" = ANY(${ids}::int[]))
      RETURNING "id"
    `;
    if (!actualizadas.length) {
      throw new BadRequestException('No hay piezas en borrador para enviar a aprobar.');
    }
    const aprobadores = await this.otrosAprobadores(companyId, userId);
    await this.avisar(
      companyId,
      aprobadores,
      'Piezas de Marketing por aprobar',
      `${actualizadas.length} pieza(s) de «${this.nombreCampania({ campanaNombre: campana[0].nombre, campanaIdea: campana[0].idea })}» esperan tu revisión.`,
      '/marketing/campanias?tab=por-aprobar',
    );
    return this.marketing.detalle(companyId, campaignId);
  }

  async aprobar(companyId: number, userId: number, pieceId: number) {
    const f = await this.pieza(companyId, pieceId);
    if (!['BORRADOR', 'POR_APROBAR'].includes(f.estado)) {
      throw new BadRequestException(
        f.estado === 'RECHAZADO'
          ? 'Esta pieza fue rechazada: primero corrígela y envíala otra vez a aprobar.'
          : 'Esta pieza no se puede aprobar en su estado actual.',
      );
    }
    const ajustes = await this.marketing.obtenerSetting(companyId);
    if (ajustes.aprobadorDistinto && (f.campanaCreadaPorId === userId || f.enviadoAprobacionPorId === userId)) {
      const otros = await this.otrosAprobadores(companyId, userId);
      if (otros.length > 0) {
        throw new BadRequestException('Esta pieza la preparaste o enviaste tú: debe aprobarla otra persona con acceso a Marketing.');
      }
    }
    await this.prisma.$executeRaw`
      UPDATE "MarketingPiece"
      SET "estado" = 'APROBADO', "aprobadoPorId" = ${userId}, "aprobadoEn" = CURRENT_TIMESTAMP,
          "motivoRechazo" = NULL, "rechazadoPorId" = NULL, "rechazadoEn" = NULL
      WHERE "id" = ${pieceId} AND "companyId" = ${companyId}
    `;
    const pendientes = await this.prisma.$queryRaw<Array<{ n: number; aprobadas: number }>>`
      SELECT COUNT(*) FILTER (WHERE "estado" IN ('BORRADOR', 'POR_APROBAR', 'RECHAZADO'))::int AS n,
             COUNT(*) FILTER (WHERE "estado" = 'APROBADO')::int AS aprobadas
      FROM "MarketingPiece" WHERE "campaignId" = ${f.campaignId} AND "companyId" = ${companyId}
    `;
    // La última pieza pendiente cierra la campaña con lo mismo que «Aprobar todo» (tarea, aviso, kit). No genera archivos.
    if ((pendientes[0]?.n ?? 0) === 0 && (pendientes[0]?.aprobadas ?? 0) > 0) {
      return this.marketing.aprobarTodo(companyId, f.campaignId, userId);
    }
    return this.marketing.detalle(companyId, f.campaignId);
  }

  async rechazar(companyId: number, userId: number, pieceId: number, motivo: string) {
    const f = await this.pieza(companyId, pieceId);
    if (!['BORRADOR', 'POR_APROBAR'].includes(f.estado)) {
      throw new BadRequestException('Solo se puede rechazar una pieza en borrador o por aprobar.');
    }
    const texto = motivo.trim();
    if (texto.length < 3) throw new BadRequestException('Escribe el motivo del rechazo.');
    await this.prisma.$executeRaw`
      UPDATE "MarketingPiece"
      SET "estado" = 'RECHAZADO', "motivoRechazo" = ${texto.slice(0, 500)},
          "rechazadoPorId" = ${userId}, "rechazadoEn" = CURRENT_TIMESTAMP,
          "aprobadoPorId" = NULL, "aprobadoEn" = NULL
      WHERE "id" = ${pieceId} AND "companyId" = ${companyId}
    `;
    const destinatarios = [f.campanaCreadaPorId, f.enviadoAprobacionPorId].filter(
      (id): id is number => !!id && id !== userId,
    );
    await this.avisar(
      companyId,
      destinatarios,
      'Una pieza de Marketing fue rechazada',
      `«${(f.titulo || 'Pieza').slice(0, 60)}» de «${this.nombreCampania(f)}»: ${texto.slice(0, 160)}`,
      `/marketing/campanias/${f.campaignId}?tab=piezas`,
    );
    return this.marketing.detalle(companyId, f.campaignId);
  }

  /** Vista del especialista: todas las piezas que esperan revisión, de todas las campañas. */
  async porAprobar(companyId: number): Promise<PiezaPorAprobar[]> {
    const filas = await this.prisma.$queryRaw<
      Array<{
        id: number;
        campaignId: number;
        nombre: string | null;
        idea: string;
        tipo: string;
        canal: string | null;
        titulo: string | null;
        contenido: string;
        enviadoPor: string | null;
        enviadoEn: Date | null;
        archivoUrl: string | null;
      }>
    >`
      SELECT p."id", p."campaignId", c."nombre", c."idea", p."tipo", p."canal", p."titulo", p."contenido",
             u."fullName" AS "enviadoPor", p."enviadoAprobacionEn" AS "enviadoEn", p."archivoUrl"
      FROM "MarketingPiece" p
      INNER JOIN "MarketingCampaign" c ON c."id" = p."campaignId"
      LEFT JOIN "User" u ON u."id" = p."enviadoAprobacionPorId"
      WHERE p."companyId" = ${companyId} AND p."estado" = 'POR_APROBAR' AND c."estado" <> 'APROBADA'
      ORDER BY p."enviadoAprobacionEn" ASC NULLS LAST, p."id" ASC
      LIMIT 200
    `;
    return filas.map((f) => ({
      id: f.id,
      campaignId: f.campaignId,
      campania: (f.nombre?.trim() || f.idea).slice(0, 120),
      tipo: f.tipo,
      canal: f.canal,
      titulo: f.titulo,
      extracto: f.contenido.replace(/\s+/g, ' ').slice(0, 220),
      enviadoPor: f.enviadoPor,
      enviadoEn: f.enviadoEn,
      tieneArchivo: !!f.archivoUrl,
    }));
  }
}
