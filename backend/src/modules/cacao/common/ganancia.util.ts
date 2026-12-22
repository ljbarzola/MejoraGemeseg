import { PrismaService } from '../../../prisma/prisma.service';
import { valoresDeLotes, costoKgValorar } from './valor-lote.util';

const round1 = (n: number) => Math.round((n + Number.EPSILON) * 10) / 10;
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
/** El costo por kg va con 6 decimales, igual que costoKgReal de los lotes (lo que usa el formulario de embarque). */
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/**
 * Ganancia sobre costo, en %: (venta ÷ costo − 1) × 100 con un decimal. ÚNICA fórmula del módulo (2026-12-22):
 * la usan la lista y el detalle de embarques, el panel y Reportes; el formulario usa la misma en el navegador.
 */
export function gananciaSobreCosto(venta: number, costo: number): number {
  return costo > 0 ? round1((venta / costo - 1) * 100) : 0;
}

/**
 * Valora embarques con la regla única del lote (valor-lote.util): costo de cada línea = kg × costo por kg del lote
 * (6 decimales, el mismo costoKgReal de los lotes), montos al centavo y ganancia con `gananciaSobreCosto`.
 * Lo guardado al crear el embarque no se toca: solo se recalcula al leer.
 */
export async function valorarEmbarques<
  E extends { lots: { lotId: number; quantityKg: number; unitCost: number; saleAmount: number | null }[] },
>(prisma: PrismaService, companyId: number, embarques: E[]) {
  const valores = await valoresDeLotes(
    prisma,
    companyId,
    embarques.flatMap((e) => e.lots.map((l) => l.lotId)),
  );
  return embarques.map((e) => {
    const lots = e.lots.map((l) => {
      const v = valores.get(l.lotId);
      const unitCost = v ? round6(costoKgValorar(v)) : l.unitCost;
      return { ...l, unitCost, cost: round2(l.quantityKg * unitCost) };
    });
    const totalCost = round2(lots.reduce((s, l) => s + l.cost, 0));
    const totalSale = round2(lots.reduce((s, l) => s + (l.saleAmount ?? 0), 0));
    return { ...e, lots, totalCost, totalSale, margin: gananciaSobreCosto(totalSale, totalCost) };
  });
}
