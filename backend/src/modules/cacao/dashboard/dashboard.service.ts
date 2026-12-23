import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { CacheService } from '../../cache/cache.service';
import { castigoPorLote, liquidadoPorLote } from '../common/liquidado.util';
import { valoresDeLotes, valorSaldo, costoKgValorar } from '../common/valor-lote.util';
import { valorarEmbarques } from '../common/ganancia.util';
import { calcularCompras, type RecepcionCompra } from './compras.util';
import { medidoDeRecepciones } from '../settlements/settlements.service';

/**
 * Descuento de peso (humedad + impurezas + calificación) que se le paga menos al proveedor, en %. Es el mismo que
 * la liquidación pre-llena (lo medido en los tickets). Sin tickets medidos, 0. (2026-12-21: la compra y el
 * inventario valorado tomaban el peso físico entero por el costo y salían más altos que lo que se paga.)
 */
function descuentoMedidoPct(receptions: { netWeight: number; humidity: number; impurities: number; calificacionPct?: number | null }[]): number {
  const m = medidoDeRecepciones(receptions);
  if (!m) return 0;
  return Math.min(Math.max(m.humidityPct + m.impurityPct + m.ratingPct, 0), 100);
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const DIA_MS = 24 * 60 * 60 * 1000;
/** Hasta cuántos días se muestra el precio día por día; más allá se agrupa por semana. */
const DIAS_POR_DIA = 35;
const DIAS_MAXIMOS = 400;

@Injectable()
export class CacaoDashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  /** Lo de acopio (permiso CACAO): inventario en kilos y primeros pasos. Sin un solo dólar. */
  async getDashboard(companyId: number) {
    const cacheKey = `dashboard:acopio:${companyId}`;
    const cached =
      await this.cache.get<ReturnType<typeof this.fetchDashboard>>(cacheKey);
    if (cached) return cached;

    const result = await this.fetchDashboard(companyId);
    await this.cache.set(cacheKey, result, 30);
    return result;
  }

  /** El dinero (permiso CACAO_PAGOS): lo que se debe, lo que deben, valor de inventario y por fijar. */
  async getDashboardDinero(companyId: number) {
    const cacheKey = `dashboard:dinero:${companyId}`;
    const cached =
      await this.cache.get<ReturnType<typeof this.fetchDashboardDinero>>(cacheKey);
    if (cached) return cached;

    const result = await this.fetchDashboardDinero(companyId);
    await this.cache.set(cacheKey, result, 30);
    return result;
  }

  /**
   * Compras del periodo SIN dinero (permiso CACAO): pesos, entregas, estado de liquidación y origen del
   * ticket. Misma base que `getCompras`; aquí se quitan costos, precios y porcentajes de compra.
   */
  async getComprasAcopio(companyId: number, desde: string, hasta: string) {
    const c = await this.getCompras(companyId, desde, hasta);
    const t = c.totales;
    const pct = (kg: number) =>
      t.pesoNetoKg > 0 ? Math.round((kg / t.pesoNetoKg) * 1000) / 10 : 0;
    return {
      desde: c.desde,
      hasta: c.hasta,
      agrupadoPor: c.agrupadoPor,
      totales: {
        entregas: t.entregas,
        pesoNetoKg: t.pesoNetoKg,
        pesoNetoQq: t.pesoNetoQq,
        sinLiquidar: t.sinLiquidar,
        sinLiquidarPct: t.sinLiquidarPct,
        parciales: t.parciales,
        liquidadas: t.liquidadas,
        cerradas: t.cerradas,
        manuales: t.manuales,
        noManuales: t.noManuales,
        manualesPct: t.manualesPct,
      },
      porProveedor: c.porProveedor
        .map((p) => ({
          supplierId: p.supplierId,
          nombre: p.nombre,
          entregas: p.entregas,
          pesoNetoKg: p.pesoNetoKg,
          pesoNetoQq: p.pesoNetoQq,
          pctPeso: pct(p.pesoNetoKg),
          sinLiquidar: p.sinLiquidar,
        }))
        .sort((a, b) => b.pesoNetoKg - a.pesoNetoKg),
      porCalidad: c.porCalidad
        .map((q) => ({
          nombre: q.nombre,
          pesoNetoKg: q.pesoNetoKg,
          pesoNetoQq: q.pesoNetoQq,
          pctPeso: pct(q.pesoNetoKg),
        }))
        .sort((a, b) => b.pesoNetoKg - a.pesoNetoKg),
      pesoPorPeriodo: c.precioPorPeriodo.map((p) => ({
        clave: p.clave,
        pesoNetoKg: p.pesoNetoKg,
      })),
    };
  }

  /**
   * Compras del periodo (por fecha de recepción): cifras, por proveedor, por calidad y precio
   * promedio por quintal en el tiempo. `desde` y `hasta` son días `AAAA-MM-DD`, ambos incluidos.
   */
  async getCompras(companyId: number, desde: string, hasta: string) {
    if (!FECHA.test(desde ?? '') || !FECHA.test(hasta ?? '')) {
      throw new BadRequestException('Indica el periodo con fechas AAAA-MM-DD');
    }
    const inicio = new Date(`${desde}T00:00:00.000Z`);
    const fin = new Date(`${hasta}T23:59:59.999Z`);
    if (Number.isNaN(inicio.getTime()) || Number.isNaN(fin.getTime())) {
      throw new BadRequestException('Las fechas del periodo no son válidas');
    }
    if (inicio > fin) {
      throw new BadRequestException(
        'La fecha de inicio no puede ser posterior a la fecha fin',
      );
    }
    const dias = Math.round((fin.getTime() - inicio.getTime()) / DIA_MS);
    if (dias > DIAS_MAXIMOS) {
      throw new BadRequestException(
        `El periodo no puede superar ${DIAS_MAXIMOS} días`,
      );
    }

    const recepciones = await this.prisma.cacaoReception.findMany({
      where: { companyId, voidedAt: null, date: { gte: inicio, lte: fin } },
      include: {
        supplier: { select: { name: true } },
        lot: {
          select: { averageCost: true, quality: { select: { name: true } } },
        },
      },
      orderBy: { date: 'asc' },
    });
    const liquidado = await liquidadoPorLote(
      this.prisma,
      companyId,
      recepciones.map((r) => r.lotId).filter((id): id is number => id !== null),
    );

    // Castigo de calidad que ya aplicó la liquidación: la compra y el precio promedio lo descuentan igual que ella.
    const castigo = await castigoPorLote(
      this.prisma,
      companyId,
      recepciones.map((r) => r.lotId).filter((id): id is number => id !== null),
    );
    // Valor real de cada lote (liquidación si existe; si no, provisional): la compra de cada entrega es su parte.
    const valores = await valoresDeLotes(
      this.prisma,
      companyId,
      recepciones.map((r) => r.lotId).filter((id): id is number => id !== null),
    );
    const costoNeto = (costo: number, lotId: number | null): number => {
      const c = costo;
      if (!(c > 0) || lotId === null) return costo;
      return Math.max(0, c - (castigo.get(lotId) ?? 0));
    };

    const entregas: RecepcionCompra[] = recepciones.map((r) => ({
      date: r.date,
      supplierId: r.supplierId,
      supplierName: r.supplier.name,
      qualityName: r.lot?.quality?.name ?? null,
      netWeight: r.netWeight,
      costoPorKg: costoNeto(r.lot?.averageCost ?? r.provisionalPrice, r.lotId),
      descuentoPct: descuentoMedidoPct([r]),
      compraReal: r.lotId !== null && valores.has(r.lotId) ? r.netWeight * costoKgValorar(valores.get(r.lotId)!) : undefined,
      liquidadoKg: r.lotId === null ? 0 : (liquidado.get(r.lotId) ?? 0),
      closedAt: r.closedAt,
      origin: r.origin,
    }));

    return {
      desde,
      hasta,
      ...calcularCompras(entregas, dias + 1 <= DIAS_POR_DIA ? 'dia' : 'semana'),
    };
  }

  private async fetchDashboard(companyId: number) {
    const [lots, calidades, proveedores, recepciones, saco, puntos] =
      await Promise.all([
        this.prisma.cacaoLot.findMany({
          where: { companyId, status: 'OPEN' },
          select: { netWeight: true },
        }),
        // Lo que ya está configurado: alimenta la guía de primeros pasos de una empresa nueva.
        this.prisma.cacaoQuality.count({ where: { companyId } }),
        this.prisma.cacaoSupplier.count({ where: { companyId, esGenerico: false } }),
        this.prisma.cacaoReception.count({ where: { companyId } }),
        this.prisma.cacaoUnitConfig.count({
          where: { companyId, isDefault: true },
        }),
        this.prisma.cacaoPunto.count({ where: { companyId, activo: true } }),
      ]);
    return {
      totalInventoryKg: lots.reduce((sum, l) => sum + l.netWeight, 0),
      openLotCount: lots.length,
      setup: {
        calidades: calidades > 0,
        saco: saco > 0,
        proveedores: proveedores > 0,
        recepciones: recepciones > 0,
        puntos: puntos > 0,
      },
    };
  }

  private async fetchDashboardDinero(companyId: number) {
    const [
      lots,
      fixings,
      payables,
      receivables,
      recentShipments,
      porAprobar,
    ] = await Promise.all([
      this.prisma.cacaoLot.findMany({
        where: { companyId, status: 'OPEN' },
        select: {
          id: true,
          netWeight: true,
          averageCost: true,
          quality: { select: { isFixedPrice: true } },
          receptions: {
            where: { voidedAt: null },
            select: { netWeight: true, humidity: true, impurities: true, calificacionPct: true },
          },
        },
      }),
      // Lotes que ya tienen una fijación vigente (ronda 9: la fijación nace fijada, ya no hay fijaciones «abiertas»).
      this.prisma.cacaoPriceFixing.findMany({
        where: { companyId, status: { not: 'VOIDED' } },
        select: { lotId: true },
      }),
      this.prisma.cacaoPayable.findMany({
        where: { companyId, status: { notIn: ['PAID', 'CANCELLED'] } },
        select: { totalAmount: true, paidAmount: true },
      }),
      this.prisma.cacaoReceivable.findMany({
        where: { companyId, status: { notIn: ['RECEIVED', 'CANCELLED'] } },
        select: { totalAmount: true, receivedAmount: true },
      }),
      this.prisma.cacaoShipment.findMany({
        where: { companyId, status: { not: 'CANCELLED' } },
        include: { client: true, lots: true },
        orderBy: { date: 'desc' },
        take: 5,
      }),
      // Liquidaciones que esperan la aprobación de un gerente (todavía no son deuda).
      this.prisma.cacaoSettlement.aggregate({
        where: { companyId, status: 'PENDING' },
        _count: true,
        _sum: { totalAmount: true },
      }),
    ]);

    const totalInventoryKg = lots.reduce((sum, l) => sum + l.netWeight, 0);
    // A costo de lo que se paga: el peso físico rebajado por los descuentos medidos (lo húmedo y lo sucio no se paga).
    // Lo que queda en bodega al costo real por kg del lote (liquidado según la liquidación; lo demás provisional).
    const valoresInv = await valoresDeLotes(this.prisma, companyId, lots.map((l) => l.id));
    const inventoryValue = lots.reduce(
      // Cada lote redondeado al centavo y luego sumado: así da lo mismo que Lotes y Reportes (que suman valorActual).
      (sum, l) => { const v = valoresInv.get(l.id); return sum + (v ? valorSaldo(v, l.netWeight) : 0); },
      0,
    );
    // Kilos que sí tienen valor y kilos que aún no tienen precio (valen $0): el tablero los dice aparte.
    const inventoryKgSinPrecio = lots.reduce(
      (sum, l) => sum + (valoresInv.get(l.id)?.costoKg ? 0 : l.netWeight),
      0,
    );
    // Kilos en bodega con precio provisional (con precio pero sin liquidar del todo): el tablero no puede decir
    // «todo tiene su precio definitivo» mientras haya de estos o sin precio (ronda 7).
    const inventoryKgProvisional = lots.reduce((sum, l) => {
      const v = valoresInv.get(l.id);
      return sum + (v && v.costoKg > 0 && v.estado !== 'LIQUIDADO' ? l.netWeight : 0);
    }, 0);
    // Por fijar = lo mismo que la pantalla de Fijaciones (price-fixings.service porFijar): lotes abiertos con precio
    // provisional, sin liquidar, sin fijación vigente y de calidad sin precio fijo. Valor a su precio provisional.
    const conFijacion = new Set(fixings.map((f) => f.lotId));
    const porFijar = lots.filter((l) => {
      const v = valoresInv.get(l.id);
      return l.netWeight > 0 && l.averageCost > 0 && !l.quality?.isFixedPrice && !conFijacion.has(l.id) && v?.estado === 'PROVISIONAL';
    });
    const openFixingKg = Math.round(porFijar.reduce((sum, l) => sum + l.netWeight, 0) * 10000) / 10000;
    const openFixingValue = Math.round(porFijar.reduce((sum, l) => { const v = valoresInv.get(l.id); return sum + (v ? valorSaldo(v, l.netWeight) : 0); }, 0) * 100) / 100;
    // Lo mismo sin descontar humedad ni impurezas (kg × precio provisional): es la cifra que sale de multiplicar a mano lo que muestra la lista de
    // Fijaciones (peso y precio provisional). El panel dice la diferencia para que las dos cifras cuadren a la vista.
    const openFixingBruto = Math.round(porFijar.reduce((sum, l) => sum + l.netWeight * l.averageCost, 0) * 100) / 100;
    const totalPayables = payables.reduce(
      (sum, p) => sum + (p.totalAmount - p.paidAmount),
      0,
    );
    const totalReceivables = receivables.reduce(
      (sum, r) => sum + (r.totalAmount - r.receivedAmount),
      0,
    );

    return {
      inventoryValue: Math.round(inventoryValue * 100) / 100,
      inventoryKgSinPrecio: Math.round(inventoryKgSinPrecio * 10000) / 10000,
      inventoryKgProvisional: Math.round(inventoryKgProvisional * 10000) / 10000,
      totalInventoryKg,
      openFixingValue,
      openFixingBruto,
      openFixingKg,
      totalPayables,
      totalReceivables,
      payableCount: payables.length,
      receivableCount: receivables.length,
      // Costo y ganancia recalculados con la misma regla que la lista de embarques y Reportes (antes salía lo guardado
      // al crear, con el precio pactado: EMB-0032 decía 47.4% aquí y 61.9% en la lista).
      recentShipments: await valorarEmbarques(this.prisma, companyId, recentShipments),
      pendingApprovalCount: porAprobar._count,
      pendingApprovalAmount: porAprobar._sum.totalAmount ?? 0,
    };
  }
}
