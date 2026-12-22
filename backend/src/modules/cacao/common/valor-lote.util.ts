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
  /** Costo por kg recibido (valorRecibido / kgRecibidos) con 4 decimales: el que se muestra. */
  costoKg: number;
  /** El mismo costo sin redondear. En un lote liquidado se valora con este, para que valga lo pagado al centavo. */
  costoKgExacto: number;
  /** Cuánto de ese valor viene de liquidaciones. */
  liquidado: number;
  estado: EstadoValor;
  /** Alguna de esas liquidaciones sigue «Por aprobar» (PENDING): el lote aún no está liquidado de verdad. */
  enAprobacion: boolean;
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
  liquidaciones: { quantity: number; amount: number | null; status?: string }[],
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
    // Costo por kg con 4 decimales (ronda 7): es el que se muestra. Un lote liquidado se valora con el exacto
    // (valorSaldo) para que valga lo pagado al centavo; la diferencia la absorbe la línea de saldo del kárdex.
    costoKg: kgRecibidos > 0 ? Math.round((valorRecibido / kgRecibidos) * 10000) / 10000 : 0,
    costoKgExacto: kgRecibidos > 0 ? valorRecibido / kgRecibidos : 0,
    liquidado,
    estado,
    enAprobacion: liquidaciones.some((l) => l.status === 'PENDING'),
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
      select: { lotId: true, quantity: true, amount: true, settlement: { select: { status: true } } },
    }),
  ]);
  const porLote = new Map<number, { quantity: number; amount: number | null; status?: string }[]>();
  for (const l of liqs) {
    const lista = porLote.get(l.lotId) ?? [];
    lista.push({ quantity: l.quantity, amount: l.amount, status: l.settlement.status });
    porLote.set(l.lotId, lista);
  }
  return new Map(
    lotes.map((l) => [l.id, calcularValorLote(l.averageCost, l.receptions, porLote.get(l.id) ?? [])]),
  );
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const r4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

/**
 * Costo por kg con el que se valora: el exacto, y se redondea al centavo una sola vez al final (ronda 8, 2026-12-22).
 * Así un lote liquidado vale lo pagado y uno provisional vale kg pagables ÷ 45.359237 × $/qq. El de 4 decimales
 * (costoKg) es solo para mostrar; la diferencia de centavos la absorbe la línea de saldo del kárdex.
 */
export function costoKgValorar(v: ValorLote): number {
  return v.costoKgExacto;
}

/** Valor de unos kg del lote, al centavo, con la regla de arriba. */
export function valorSaldo(v: ValorLote, kg: number): number {
  return r2(kg * costoKgValorar(v));
}

/**
 * Kárdex valorado con LA MISMA regla que el lote (2026-12-21): cada movimiento vale sus kg × el costo por kg del lote
 * (lo liquidado según la liquidación, lo demás provisional sobre el peso pagable). Lo guardado en la tabla era
 * kg × precio sobre el peso físico y no cuadraba con el valor del lote; aquí solo se recalcula para mostrar.
 */
export function valorarKardex<
  T extends { lotId: number; quantity: number; balanceQty: number; unitCost: number; totalCost: number; balanceCost: number },
>(filas: T[], valores: Map<number, ValorLote>): T[] {
  // Última línea (la de saldo) de cada lote con precio: absorbe los centavos de redondeo, como se cuadra un asiento.
  // Su saldo es el valor exacto del lote y su movimiento es la diferencia con el saldo de la línea anterior, así
  // saldo anterior ± movimiento = saldo en todas las filas y el saldo final es lo pagado menos lo que salió.
  const porLote = new Map<number, T[]>();
  for (const f of filas) porLote.set(f.lotId, [...(porLote.get(f.lotId) ?? []), f]);
  const ultima = new Map<T, T | undefined>(); // última fila → la anterior
  for (const lista of porLote.values()) {
    // Por id: es el orden en que se calcularon los saldos guardados (la fecha de un embarque no lleva hora).
    const orden = [...lista].sort((a, b) => ((a as any).id ?? 0) - ((b as any).id ?? 0));
    const ult = orden[orden.length - 1];
    if (ult) ultima.set(ult, orden[orden.length - 2]);
  }
  return filas.map((f) => {
    const v = valores.get(f.lotId);
    if (!v) return f;
    const fila = {
      ...f,
      unitCost: r4(v.costoKg),
      totalCost: r2(f.quantity * costoKgValorar(v)),
      balanceCost: r2(f.balanceQty * costoKgValorar(v)),
    };
    if (v.costoKgExacto > 0 && ultima.has(f)) {
      const anterior = ultima.get(f);
      const saldoAnterior = anterior ? r2(anterior.balanceQty * costoKgValorar(v)) : 0;
      fila.balanceCost = valorSaldo(v, f.balanceQty);
      fila.totalCost = r2(Math.abs(fila.balanceCost - saldoAnterior));
    }
    return fila;
  });
}
