import { PrismaService } from '../../../prisma/prisma.service';
import { medidoDeRecepciones } from '../settlements/settlements.service';
import { ESTADOS_QUE_LIBERAN_LOTE } from './liquidado.util';

/**
 * Valor de un lote con UNA sola fuente (2026-12-21):
 * - lo que ya se liquidó vale lo que dice la liquidación (con el castigo y los descuentos que se aplicaron al liquidar);
 * - lo que aún no se liquida vale lo provisional: peso × (1 − descuentos medidos en el ticket) × precio del lote.
 * El costo por kg resultante (sobre lo recibido) valora lo que queda en bodega y reparte la compra entre las recepciones.
 * Antes todo se calculaba con lo provisional, y un lote liquidado con castigo o con otra humedad mostraba más de lo pagado.
 */
export type EstadoValor = 'LIQUIDADO' | 'PARCIAL' | 'PROVISIONAL';

export interface ValorLote {
  /** Valor de todo lo recibido en el lote (liquidado + provisional). */
  valorRecibido: number;
  /** Kg netos recibidos (suma de sus recepciones vigentes). */
  kgRecibidos: number;
  /** Costo por kg recibido (valorRecibido / kgRecibidos). */
  costoKg: number;
  /** Cuánto de ese valor viene de liquidaciones. */
  liquidado: number;
  estado: EstadoValor;
}

interface RecepcionValor {
  netWeight: number;
  humidity: number;
  impurities: number;
  calificacionPct?: number | null;
}

export function descuentoMedidoPct(receptions: RecepcionValor[]): number {
  const m = medidoDeRecepciones(receptions);
  if (!m) return 0;
  return Math.min(Math.max(m.humidityPct + m.impurityPct + m.ratingPct, 0), 100);
}

/** Cálculo puro (sin base): lo usan el servicio y las pruebas. */
export function calcularValorLote(
  averageCost: number,
  recepciones: RecepcionValor[],
  liquidaciones: { quantity: number; amount: number | null }[],
): ValorLote {
  const kgRecibidos = recepciones.reduce((s, r) => s + r.netWeight, 0);
  const provisionalTotal = kgRecibidos * (1 - descuentoMedidoPct(recepciones) / 100) * (averageCost || 0);
  const kgLiquidados = liquidaciones.reduce((s, l) => s + l.quantity, 0);
  const liquidado = liquidaciones.reduce((s, l) => s + (l.amount ?? 0), 0);
  const fraccion = kgRecibidos > 0 ? Math.min(1, kgLiquidados / kgRecibidos) : 0;
  const valorRecibido = liquidado + (1 - fraccion) * provisionalTotal;
  const estado: EstadoValor =
    liquidaciones.length === 0 ? 'PROVISIONAL' : fraccion >= 0.9999 ? 'LIQUIDADO' : 'PARCIAL';
  return {
    valorRecibido,
    kgRecibidos,
    // Costo por kg con 4 decimales (2026-12-22, ronda 7): es el que se muestra, y todo valor es kg × este costo al
    // centavo, así un contador comprueba a mano cualquier fila (kárdex, lote, embarque). El valor de un lote liquidado
    // puede diferir de su liquidación en centavos por ese redondeo.
    costoKg: kgRecibidos > 0 ? Math.round((valorRecibido / kgRecibidos) * 10000) / 10000 : 0,
    liquidado,
    estado,
  };
}

/** Valor de varios lotes de la empresa, con sus recepciones vigentes y sus liquidaciones vigentes. */
export async function valoresDeLotes(
  prisma: Pick<PrismaService, 'cacaoLot' | 'cacaoSettlementLot'>,
  companyId: number,
  lotIds: number[],
): Promise<Map<number, ValorLote>> {
  const ids = [...new Set(lotIds)];
  if (ids.length === 0) return new Map();
  const [lotes, liqs] = await Promise.all([
    prisma.cacaoLot.findMany({
      where: { id: { in: ids }, companyId },
      select: {
        id: true,
        averageCost: true,
        receptions: {
          where: { voidedAt: null },
          select: { netWeight: true, humidity: true, impurities: true, calificacionPct: true },
        },
      },
    }),
    prisma.cacaoSettlementLot.findMany({
      where: {
        lotId: { in: ids },
        settlement: { companyId, status: { notIn: ESTADOS_QUE_LIBERAN_LOTE } },
      },
      select: { lotId: true, quantity: true, amount: true },
    }),
  ]);
  const porLote = new Map<number, { quantity: number; amount: number | null }[]>();
  for (const l of liqs) {
    const lista = porLote.get(l.lotId) ?? [];
    lista.push(l);
    porLote.set(l.lotId, lista);
  }
  return new Map(
    lotes.map((l) => [l.id, calcularValorLote(l.averageCost, l.receptions, porLote.get(l.id) ?? [])]),
  );
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const r4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

/**
 * Kárdex valorado con LA MISMA regla que el lote (2026-12-21): cada movimiento vale sus kg × el costo por kg del lote
 * (lo liquidado según la liquidación, lo demás provisional sobre el peso pagable). Lo guardado en la tabla era
 * kg × precio sobre el peso físico y no cuadraba con el valor del lote; aquí solo se recalcula para mostrar.
 */
export function valorarKardex<
  T extends { lotId: number; quantity: number; balanceQty: number; unitCost: number; totalCost: number; balanceCost: number },
>(filas: T[], valores: Map<number, ValorLote>): T[] {
  return filas.map((f) => {
    const v = valores.get(f.lotId);
    if (!v) return f;
    return {
      ...f,
      unitCost: r4(v.costoKg),
      totalCost: r2(f.quantity * v.costoKg),
      balanceCost: r2(f.balanceQty * v.costoKg),
    };
  });
}
