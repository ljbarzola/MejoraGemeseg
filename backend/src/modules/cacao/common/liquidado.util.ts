import type { PrismaService } from '../../../prisma/prisma.service';

/** Una liquidación rechazada o anulada deja libre el peso que había tomado. */
export const ESTADOS_QUE_LIBERAN_LOTE = ['REJECTED', 'CANCELLED'];

/**
 * Kilos ya liquidados por lote: suma de las liquidaciones vigentes (no rechazadas ni anuladas).
 * Cada recepción forma su propio lote, así que el lote identifica la entrega.
 */
export async function liquidadoPorLote(
  prisma: Pick<PrismaService, 'cacaoSettlementLot'>,
  companyId: number,
  lotIds: number[],
): Promise<Map<number, number>> {
  if (lotIds.length === 0) return new Map<number, number>();
  const liquidado = await prisma.cacaoSettlementLot.groupBy({
    by: ['lotId'],
    where: {
      lotId: { in: lotIds },
      settlement: {
        companyId,
        status: { notIn: ESTADOS_QUE_LIBERAN_LOTE },
      },
    },
    _sum: { quantity: true },
  });
  return new Map(liquidado.map((g) => [g.lotId, g._sum.quantity ?? 0]));
}

/**
 * Kilos de cada lote cuya liquidación sigue «Por aprobar» (PENDING). Cuentan como liquidados para no liquidarlos dos veces,
 * pero la pantalla los rotula «En aprobación» hasta que alguien apruebe la liquidación.
 */
export async function porAprobarPorLote(
  prisma: Pick<PrismaService, 'cacaoSettlementLot'>,
  companyId: number,
  lotIds: number[],
): Promise<Map<number, number>> {
  if (lotIds.length === 0) return new Map<number, number>();
  const pendientes = await prisma.cacaoSettlementLot.groupBy({
    by: ['lotId'],
    where: { lotId: { in: lotIds }, settlement: { companyId, status: 'PENDING' } },
    _sum: { quantity: true },
  });
  return new Map(pendientes.map((g) => [g.lotId, g._sum.quantity ?? 0]));
}

/**
 * Castigo de calidad ($/kg) que las liquidaciones vigentes aplicaron a cada lote, promediado por los kg netos
 * liquidados (2026-12-21). Lo usa el tablero para que «Compra del periodo» y el precio promedio descuenten el
 * castigo igual que la liquidación. Lote sin liquidar o sin castigo → no aparece (castigo 0).
 */
export async function castigoPorLote(
  prisma: Pick<PrismaService, 'cacaoSettlementLot'>,
  companyId: number,
  lotIds: number[],
): Promise<Map<number, number>> {
  if (lotIds.length === 0) return new Map<number, number>();
  const filas = await prisma.cacaoSettlementLot.findMany({
    where: {
      lotId: { in: lotIds },
      qualityPunishment: { gt: 0 },
      settlement: { companyId, status: { notIn: ESTADOS_QUE_LIBERAN_LOTE } },
    },
    select: { lotId: true, qualityPunishment: true, netKg: true, quantity: true },
  });
  const acum = new Map<number, { kg: number; castigo: number }>();
  for (const f of filas) {
    const kg = f.netKg ?? f.quantity;
    const a = acum.get(f.lotId) ?? { kg: 0, castigo: 0 };
    a.kg += kg;
    a.castigo += kg * (f.qualityPunishment ?? 0);
    acum.set(f.lotId, a);
  }
  return new Map([...acum.entries()].filter(([, a]) => a.kg > 0).map(([id, a]) => [id, a.castigo / a.kg]));
}
