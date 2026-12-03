import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CotizadorOportunidadService } from './cotizador-oportunidad.service';

// Une una cotización del Cotizador con la conversación de WhatsApp de la que salió (2026-12-03): el asesor abre la
// cotización que calculó el bot, la edita y la guarda, y desde ahí la conversación muestra «Ir a la cotización».
// Tabla `CotQuoteConversacion` creada al arrancar (cotizador.schema.ts), sin modelo Prisma: se consulta con SQL.
export interface CotizacionDeConversacion {
  quoteId: number;
  quoteNumber: string;
  status: string;
  messageId: number | null;
  // Total con IVA de la cotización guardada tal como está hoy (si el asesor la cambió, aquí va lo nuevo).
  total: number;
  updatedAt: Date;
}

@Injectable()
export class CotizadorConversacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly oportunidad: CotizadorOportunidadService,
  ) {}

  /** Vincula (o cambia el vínculo de) una cotización con una conversación. Ambas deben ser de la empresa. */
  async vincular(companyId: number, userId: number, quoteId: number, conversationId: number, messageId: number | null) {
    const quote = await this.prisma.cotQuote.findFirst({ where: { id: quoteId, companyId }, select: { id: true } });
    if (!quote) throw new NotFoundException('La cotización no existe.');
    const conv = await this.prisma.$queryRawUnsafe<{ id: number }[]>(
      `SELECT "id" FROM "WaConversation" WHERE "id" = $1 AND "companyId" = $2`,
      conversationId,
      companyId,
    );
    if (!conv.length) throw new NotFoundException('La conversación no existe.');
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO "CotQuoteConversacion" ("quoteId", "companyId", "conversationId", "messageId", "linkedBy")
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT ("quoteId") DO UPDATE SET "conversationId" = EXCLUDED."conversationId", "messageId" = EXCLUDED."messageId", "linkedBy" = EXCLUDED."linkedBy"`,
      quoteId,
      companyId,
      conversationId,
      messageId,
      userId,
    );
    return { ok: true };
  }

  /** Cotizaciones armadas desde esta conversación, la más reciente primero, con su total de hoy. */
  async deConversacion(companyId: number, conversationId: number): Promise<CotizacionDeConversacion[]> {
    const filas = await this.prisma.$queryRawUnsafe<{ quoteId: number; messageId: number | null }[]>(
      `SELECT l."quoteId", l."messageId"
         FROM "CotQuoteConversacion" l JOIN "CotQuote" q ON q."id" = l."quoteId"
        WHERE l."companyId" = $1 AND l."conversationId" = $2
        ORDER BY l."createdAt" DESC`,
      companyId,
      conversationId,
    );
    if (!filas.length) return [];
    const quotes = await this.prisma.cotQuote.findMany({ where: { companyId, id: { in: filas.map((f) => f.quoteId) } } });
    const porId = new Map(quotes.map((q) => [q.id, q]));
    const salida: CotizacionDeConversacion[] = [];
    for (const f of filas) {
      const q = porId.get(f.quoteId);
      if (!q) continue;
      salida.push({
        quoteId: q.id,
        quoteNumber: q.quoteNumber,
        status: q.status,
        messageId: f.messageId,
        total: await this.oportunidad.totalDe(q),
        updatedAt: q.updatedAt,
      });
    }
    return salida;
  }
}
