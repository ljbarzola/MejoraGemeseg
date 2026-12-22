import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { idDeQuery } from '../common/query.util';
import { valoresDeLotes, valorarKardex, valorSaldo, costoKgValorar, type ValorLote } from '../common/valor-lote.util';

/** Valor del lote con la fuente única (liquidación si existe; si no, provisional) y su estado para rotularlo. */
function conValor<T extends { id: number; netWeight: number }>(lot: T, v: ValorLote | undefined) {
  if (!v) return lot;
  return {
    ...lot,
    valorActual: valorSaldo(v, lot.netWeight), // liquidado: lo pagado al centavo
    valorRecibido: round2(v.valorRecibido),
    valorLiquidado: round2(v.liquidado),
    costoKgReal: v.costoKg, // 4 decimales, para mostrar
    // El costo con el que se valora un embarque (6 decimales, igual que shipments.service): el borrador y lo guardado coinciden.
    costoKgEmbarque: Math.round(costoKgValorar(v) * 1e6) / 1e6,
    valorEstado: v.estado,
    // Una liquidación del lote sigue «Por aprobar»: la pantalla dice «En aprobación», no «Liquidada».
    valorEnAprobacion: v.enAprobacion,
    sinPrecio: !(v.costoKg > 0),
  };
}

const TOLERANCIA_KG = 0.001;
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const round4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

/**
 * Lo recibido de un lote (suma de sus recepciones) y, si ya se midió su peso seco, la merma de
 * secado: cuánto del peso recibido se perdió, en kg y en %. El peso del lote (`netWeight`) no sirve
 * de base porque baja cuando se vende en un embarque.
 */
function conMerma<T extends { dryWeight: number | null; receptions: { netWeight: number }[] }>(
  lot: T,
) {
  const receivedKg = round4(lot.receptions.reduce((s, r) => s + r.netWeight, 0));
  const shrinkageKg =
    lot.dryWeight != null ? round4(receivedKg - lot.dryWeight) : null;
  const shrinkagePct =
    shrinkageKg != null && receivedKg > 0
      ? round2((shrinkageKg / receivedKg) * 100)
      : null;
  return { ...lot, receivedKg, shrinkageKg, shrinkagePct };
}

@Injectable()
export class CacaoLotsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(
    companyId: number,
    query: { status?: string; qualityId?: string; supplierId?: string },
  ) {
    const where: any = { companyId };
    if (query.status) where.status = query.status;
    const qualityId = idDeQuery(query.qualityId, 'calidad');
    const supplierId = idDeQuery(query.supplierId, 'proveedor');
    if (qualityId) where.qualityId = qualityId;
    if (supplierId) where.receptions = { some: { supplierId } };
    const lots = await this.prisma.cacaoLot.findMany({
      where,
      include: { quality: true, receptions: { include: { supplier: true } } },
      orderBy: { id: 'desc' },
    });
    const valores = await valoresDeLotes(this.prisma, companyId, lots.map((l) => l.id));
    return lots.map((l) => conValor(conMerma(l), valores.get(l.id)));
  }

  async getNextCode(companyId: number) {
    const year = new Date().getFullYear();
    const lastLot = await this.prisma.cacaoLot.findFirst({
      where: { companyId, code: { startsWith: `LOTE-${year}-` } },
      orderBy: { id: 'desc' },
    });
    const seq = lastLot ? parseInt(lastLot.code.split('-')[2]) + 1 : 1;
    return { code: `LOTE-${year}-${String(seq).padStart(5, '0')}` };
  }

  async findOne(id: number, companyId: number) {
    const lot = await this.prisma.cacaoLot.findFirst({
      where: { id, companyId },
      include: {
        quality: true,
        receptions: { include: { supplier: true }, orderBy: { date: 'asc' } },
        kardex: { orderBy: { id: 'asc' } }, // por id: es el orden en que se calcularon los saldos (una corrección de hoy puede ir antes que un embarque fechado hoy a las 00:00)
        priceFixings: true,
      },
    });
    if (!lot) throw new NotFoundException('Lote no encontrado');
    // Detalle de las pesadas de su recepción (vacío si se pesó de una sola vez).
    const weighings = await this.prisma.cacaoReceptionWeighing.findMany({
      where: { companyId, receptionId: { in: lot.receptions.map((r) => r.id) } },
      orderBy: [{ receptionId: 'asc' }, { lineNo: 'asc' }],
    });
    const valores = await valoresDeLotes(this.prisma, companyId, [lot.id]);
    return {
      ...conValor(conMerma(lot), valores.get(lot.id)),
      // El kárdex del lote se valora con la misma regla que el lote: los dos cuadran en la misma página.
      kardex: valorarKardex(lot.kardex, valores),
      differential: lot.differential ?? lot.receptions[0]?.differential ?? null,
      weighings,
    };
  }

  /**
   * Guarda el peso del lote después de secar (o lo borra con `null`). No puede superar lo recibido:
   * el cacao pierde peso al secarse, no lo gana. No toca el kárdex ni lo que se le paga al proveedor.
   */
  async setDryWeight(
    id: number,
    companyId: number,
    dryWeight: number | null,
  ) {
    const lot = await this.prisma.cacaoLot.findFirst({
      where: { id, companyId },
      include: { receptions: { select: { netWeight: true } } },
    });
    if (!lot) throw new NotFoundException('Lote no encontrado');
    if (lot.status === 'VOIDED') {
      throw new BadRequestException(
        'El lote está anulado: no se le puede registrar peso seco',
      );
    }
    if (dryWeight !== null) {
      const recibido = round4(
        lot.receptions.reduce((s, r) => s + r.netWeight, 0),
      );
      if (dryWeight > recibido + TOLERANCIA_KG) {
        throw new BadRequestException(
          `El peso seco (${dryWeight} kg) no puede superar lo recibido (${recibido} kg): al secarse el cacao pierde peso`,
        );
      }
    }
    await this.prisma.cacaoLot.update({
      where: { id },
      data: { dryWeight },
    });
    return this.findOne(id, companyId);
  }
}
