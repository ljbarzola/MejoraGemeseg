import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { CreateSettlementDto } from './dto/create-settlement.dto';
import { CacaoConfigService } from '../config/cacao-config.service';
import { ESTADOS_QUE_LIBERAN_LOTE } from '../common/liquidado.util';
import { saldoAnticipos } from '../common/anticipos.util';
import { TOLERANCIA_MONTO, usd } from '../common/payment.dto';
import { MSG_ASIGNA_PROVEEDOR } from '../common/proveedor-generico.util';

// Los estados que dejan libre el peso de un lote viven en ../common/liquidado.util.ts.
export { ESTADOS_QUE_LIBERAN_LOTE };
const TOLERANCIA_KG = 0.001;
const DIA_MS = 24 * 60 * 60 * 1000;
const PLAZO_POR_DEFECTO_DIAS = 30;

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const round4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

/**
 * Desglose de un lote: mismo cálculo que hacía la pantalla, ahora hecho por el servidor
 * para que el monto de la deuda no dependa de lo que mande el navegador.
 */
export function calcularLoteLiquidacion(
  quantityKg: number,
  humidityPct: number,
  impurityPct: number,
  qualityPunishment: number,
  averageCost: number,
  ratingPct = 0,
) {
  const humidityKg = round4(quantityKg * (humidityPct / 100));
  const impurityKg = round4(quantityKg * (impurityPct / 100));
  // Calificación %: un solo porcentaje por ticket que descuenta peso, además de humedad e impurezas.
  const ratingKg = round4(quantityKg * (ratingPct / 100));
  // Peso pagable al centésimo de kg (ronda 9, 2026-12-22): es el que se ve, así neto + descuentos = bruto a la vista
  // y «kg pagables ÷ 45.359237 × $/qq» hecho a mano da el mismo monto. Los descuentos son lo que queda (bruto − neto).
  const netKg = round2(quantityKg - round4(humidityKg + impurityKg + ratingKg));
  const discountKg = round4(quantityKg - netKg);
  const effectiveCost = Math.max(0, averageCost - qualityPunishment);
  const amount = round2(netKg * effectiveCost);
  return { discountKg, netKg, effectiveCost, amount };
}

/**
 * Humedad e impurezas MEDIDAS en la báscula para lo que un proveedor entregó en un lote: promedio
 * ponderado por peso neto de sus recepciones (normalmente es una sola). Es lo que se usa para
 * pre-llenar el descuento de la liquidación; la calidad solo es el respaldo si no hay medición.
 */
export function medidoDeRecepciones(
  receptions: {
    netWeight: number;
    humidity: number;
    impurities: number;
    calificacionPct?: number | null;
  }[],
) {
  // Solo cuentan las recepciones con la medición completa (si falta, se usa el % de la calidad).
  const medidas = receptions.filter(
    (r) => Number.isFinite(r.humidity) && Number.isFinite(r.impurities),
  );
  const total = medidas.reduce((s, r) => s + r.netWeight, 0);
  if (medidas.length === 0 || total <= 0) return null;
  const pond = (campo: 'humidity' | 'impurities') =>
    round2(medidas.reduce((s, r) => s + r[campo] * r.netWeight, 0) / total);
  const ratingPct = round2(
    medidas.reduce((s, r) => s + (r.calificacionPct ?? 0) * r.netWeight, 0) /
      total,
  );
  return {
    humidityPct: pond('humidity'),
    impurityPct: pond('impurities'),
    ratingPct,
  };
}

@Injectable()
export class CacaoSettlementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: CacaoConfigService,
  ) {}

  async getNextId(companyId: number) {
    const last = await this.prisma.cacaoSettlement.findFirst({
      where: { companyId },
      orderBy: { id: 'desc' },
    });
    const nextNum = last ? last.id + 1 : 1;
    return { code: `LIQ-${String(nextNum).padStart(4, '0')}` };
  }

  async findAll(companyId: number) {
    return this.prisma.cacaoSettlement.findMany({
      where: { companyId },
      include: {
        supplier: true,
        lots: {
          include: {
            lot: {
              include: {
                quality: true,
                receptions: {
                  orderBy: { date: 'desc' },
                  take: 1,
                  include: { supplier: true },
                },
              },
            },
          },
        },
        payable: true,
      },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
    });
  }

  async findOne(id: number, companyId: number) {
    const settlement = await this.prisma.cacaoSettlement.findFirst({
      where: { id, companyId },
      include: {
        supplier: true,
        lots: {
          include: {
            lot: {
              include: {
                quality: true,
                receptions: {
                  select: {
                    supplierId: true,
                    netWeight: true,
                    humidity: true,
                    impurities: true,
                    calificacionPct: true,
                  },
                },
              },
            },
          },
        },
        payable: true,
      },
    });
    if (!settlement) throw new NotFoundException('Liquidación no encontrada');
    if (!settlement.lots || settlement.lots.length === 0) return settlement;
    // Por cada lote: lo medido en la báscula y el precio fijado, para mostrarlos junto a lo aplicado.
    const fijaciones = await this.prisma.cacaoPriceFixing.findMany({
      where: {
        companyId,
        lotId: { in: settlement.lots.map((l) => l.lotId) },
        status: { not: 'VOIDED' },
        fixedPrice: { not: null },
      },
      orderBy: { id: 'asc' },
      select: { lotId: true, fixedPrice: true },
    });
    const fijadoPorLote = new Map(
      fijaciones.map((f) => [f.lotId, f.fixedPrice as number]),
    );
    return {
      ...settlement,
      lots: settlement.lots.map((l) => ({
        ...l,
        measured: medidoDeRecepciones(
          (l.lot?.receptions ?? []).filter(
            (r) => r.supplierId === settlement.supplierId,
          ),
        ),
        fixedPrice: fijadoPorLote.get(l.lotId) ?? null,
      })),
    };
  }

  /**
   * Lotes que un proveedor tiene pendientes de liquidar: lo recibido de él en cada lote
   * menos lo que ya está en liquidaciones vigentes. `netWeight` del lote no sirve para
   * esto: baja cuando el lote se vende en un embarque, pero al proveedor se le sigue
   * debiendo todo lo que entregó.
   */
  async getAvailableLots(supplierId: number, companyId: number) {
    const supplier = await this.prisma.cacaoSupplier.findFirst({
      where: { id: supplierId, companyId },
    });
    if (!supplier) throw new NotFoundException('Proveedor no encontrado');
    if (supplier.esGenerico) throw new BadRequestException(MSG_ASIGNA_PROVEEDOR);

    const lots = await this.prisma.cacaoLot.findMany({
      where: {
        companyId,
        status: { not: 'VOIDED' },
        receptions: { some: { supplierId } },
      },
      include: {
        quality: true,
        receptions: { where: { supplierId }, orderBy: { date: 'asc' } },
      },
      orderBy: { id: 'desc' },
    });

    const settled = await this.prisma.cacaoSettlementLot.groupBy({
      by: ['lotId'],
      where: {
        lotId: { in: lots.map((l) => l.id) },
        settlement: {
          supplierId,
          companyId,
          status: { notIn: ESTADOS_QUE_LIBERAN_LOTE },
        },
      },
      _sum: { quantity: true },
    });
    const settledByLot = new Map(
      settled.map((s) => [s.lotId, s._sum.quantity ?? 0]),
    );
    // Precio fijado vigente de cada lote (informativo: no cambia lo que se paga).
    const fijaciones = await this.prisma.cacaoPriceFixing.findMany({
      where: {
        companyId,
        lotId: { in: lots.map((l) => l.id) },
        status: { not: 'VOIDED' },
        fixedPrice: { not: null },
      },
      orderBy: { id: 'asc' },
      select: { lotId: true, fixedPrice: true },
    });
    const fijadoPorLote = new Map(
      fijaciones.map((f) => [f.lotId, f.fixedPrice as number]),
    );

    return lots.map((lot) => {
      const receivedKg = lot.receptions.reduce(
        (sum, r) => sum + r.netWeight,
        0,
      );
      const settledKg = settledByLot.get(lot.id) ?? 0;
      // Una entrega cerrada sin liquidar no se ofrece al liquidar (se puede reabrir en Recepciones).
      const cerrada = lot.receptions.some((r) => r.closedAt);
      return {
        id: lot.id,
        code: lot.code,
        closed: cerrada,
        status: lot.status,
        averageCost: lot.averageCost,
        quality: lot.quality,
        receivedKg,
        settledKg,
        availableKg: cerrada ? 0 : Math.max(0, round4(receivedKg - settledKg)),
        firstReceptionDate: lot.receptions[0]?.date ?? null,
        // Guías de remisión de lo que este proveedor entregó en el lote (para reconocerlo al elegir).
        guideNumbers: lot.receptions
          .map((r) => r.guideNumber)
          .filter((g): g is string => !!g),
        unitOfMeasure: lot.receptions[0]?.unitOfMeasure ?? 'KG',
        // Lo medido en la báscula (de dónde sale el descuento propuesto) y el precio fijado, si hay.
        measured: medidoDeRecepciones(lot.receptions),
        fixedPrice: fijadoPorLote.get(lot.id) ?? null,
      };
    });
  }

  async create(dto: CreateSettlementDto, companyId: number, userId: number) {
    const supplier = await this.prisma.cacaoSupplier.findFirst({
      where: { id: dto.supplierId, companyId },
    });
    if (!supplier) throw new BadRequestException('Proveedor no encontrado');
    // Un ticket «Sin proveedor» no se liquida: primero se le asigna el proveedor real.
    if (supplier.esGenerico) throw new BadRequestException(MSG_ASIGNA_PROVEEDOR);

    const periodStart = new Date(dto.periodStart);
    const periodEnd = new Date(dto.periodEnd);
    if (periodStart > periodEnd) {
      throw new BadRequestException(
        'La fecha de inicio del periodo no puede ser posterior a la fecha fin',
      );
    }

    const lotIds = dto.lots.map((l) => l.lotId);
    if (new Set(lotIds).size !== lotIds.length) {
      throw new BadRequestException(
        'No puede seleccionar el mismo lote dos veces',
      );
    }

    // Si no se indica plazo, se usa el que la empresa configuró para pagar a sus proveedores.
    const dueDays = dto.dueDays ?? (await this.config.plazoPago(companyId));

    // Todo en una sola transacción: o se guarda la liquidación completa o no se guarda
    // nada (antes podía quedar una liquidación sin lotes o sin deuda a medias).
    return this.prisma.$transaction(async (tx) => {
      // Bloquea los lotes mientras se liquida, para que dos liquidaciones simultáneas no
      // tomen el mismo peso.
      await tx.$queryRaw`SELECT "id" FROM "CacaoLot" WHERE "id" IN (${Prisma.join(lotIds)}) FOR UPDATE`;

      const lots = await tx.cacaoLot.findMany({
        where: { id: { in: lotIds }, companyId },
        include: {
          quality: true,
          receptions: { where: { supplierId: dto.supplierId } },
        },
      });
      const settled = await tx.cacaoSettlementLot.groupBy({
        by: ['lotId'],
        where: {
          lotId: { in: lotIds },
          settlement: {
            supplierId: dto.supplierId,
            companyId,
            status: { notIn: ESTADOS_QUE_LIBERAN_LOTE },
          },
        },
        _sum: { quantity: true },
      });
      const settledByLot = new Map(
        settled.map((s) => [s.lotId, s._sum.quantity ?? 0]),
      );

      const lines = dto.lots.map((input) => {
        const lot = lots.find((l) => l.id === input.lotId);
        if (!lot) {
          throw new BadRequestException(`Lote ${input.lotId} no encontrado`);
        }
        const receivedKg = lot.receptions.reduce((s, r) => s + r.netWeight, 0);
        if (receivedKg <= 0) {
          throw new BadRequestException(
            `El lote ${lot.code} no tiene recepciones de este proveedor`,
          );
        }
        if (lot.status === 'VOIDED') {
          throw new BadRequestException(
            `El lote ${lot.code} fue anulado: no se puede liquidar`,
          );
        }
        if (lot.receptions.some((r) => r.closedAt)) {
          throw new BadRequestException(
            `La entrega del lote ${lot.code} se cerró sin liquidar: reábrela en Recepciones para liquidarla`,
          );
        }
        const availableKg = receivedKg - (settledByLot.get(lot.id) ?? 0);
        if (input.quantity > availableKg + TOLERANCIA_KG) {
          throw new BadRequestException(
            `El lote ${lot.code} tiene ${Math.max(0, round4(availableKg))} kg pendientes de liquidar, no puede liquidar ${input.quantity} kg`,
          );
        }

        // Descuento: lo que la persona escribió; si no, lo MEDIDO en la recepción; y solo si no hay
        // medición, el porcentaje de la calidad.
        const medido = medidoDeRecepciones(lot.receptions);
        const humidityPct =
          input.humidityPct ?? medido?.humidityPct ?? lot.quality.humidityDiscount;
        const impurityPct =
          input.impurityPct ?? medido?.impurityPct ?? lot.quality.impurityDiscount;
        // Calificación %: lo que la persona escribió; si no, la del ticket (promedio ponderado); si no, 0.
        const ratingPct = input.ratingPct ?? medido?.ratingPct ?? 0;
        if (humidityPct + impurityPct + ratingPct >= 100) {
          throw new BadRequestException(
            `Los descuentos del lote ${lot.code} (humedad, impurezas y calificación) no pueden sumar 100% o más`,
          );
        }
        const qualityPunishment = input.qualityPunishment ?? 0;
        const calc = calcularLoteLiquidacion(
          input.quantity,
          humidityPct,
          impurityPct,
          qualityPunishment,
          lot.averageCost,
          ratingPct,
        );
        return {
          lotId: lot.id,
          quantity: input.quantity,
          unitCost: lot.averageCost,
          humidityPct,
          impurityPct,
          ratingPct,
          qualityPunishment,
          netKg: calc.netKg,
          amount: calc.amount,
          discountKg: calc.discountKg,
        };
      });

      const totalNetWeight = round4(lines.reduce((s, l) => s + l.netKg, 0));
      const totalDeductions = round4(
        lines.reduce((s, l) => s + l.discountKg, 0),
      );
      const totalAmount = round2(lines.reduce((s, l) => s + l.amount, 0));
      const finalPrice =
        totalNetWeight > 0 ? round4(totalAmount / totalNetWeight) : 0;
      if (totalAmount < 0.01) {
        throw new BadRequestException(
          'La liquidación sale en $0: revisa que el lote tenga precio (se define en la recepción) y que los descuentos no se lleven todo el peso',
        );
      }

      // Anticipo que se descuenta: no cambia el valor del cacao, cambia lo que se debe pagar.
      const advanceApplied = round2(dto.advanceApplied ?? 0);
      if (advanceApplied > 0) {
        // Bloquea al proveedor: dos liquidaciones simultáneas no gastan dos veces el mismo anticipo.
        await tx.$queryRaw`SELECT "id" FROM "CacaoSupplier" WHERE "id" = ${dto.supplierId} FOR UPDATE`;
        const saldo = await saldoAnticipos(tx, companyId, dto.supplierId);
        if (advanceApplied > saldo + TOLERANCIA_MONTO) {
          throw new BadRequestException(
            `El anticipo (${usd(advanceApplied)}) supera el saldo disponible del proveedor (${usd(Math.max(0, saldo))})`,
          );
        }
      }
      const netAmount = round2(totalAmount - advanceApplied);
      if (advanceApplied > 0 && netAmount < 0.01) {
        throw new BadRequestException(
          'El anticipo no puede cubrir toda la liquidación: deja algo por pagar (lo que sobre del anticipo queda para la próxima)',
        );
      }
      // La forma de pago, si se indica, debe cuadrar con lo que realmente se va a pagar.
      let paymentPlan: { method: string; amount: number }[] | undefined;
      if (dto.paymentPlan && dto.paymentPlan.length > 0) {
        paymentPlan = dto.paymentPlan.map((p) => ({
          method: p.method,
          amount: round2(p.amount),
        }));
        const sumaPlan = round2(paymentPlan.reduce((s, p) => s + p.amount, 0));
        if (Math.abs(sumaPlan - netAmount) > TOLERANCIA_MONTO) {
          throw new BadRequestException(
            `La forma de pago suma ${usd(sumaPlan)} y lo que se debe pagar es ${usd(netAmount)}:ajústala para que cuadre`,
          );
        }
      }

      return tx.cacaoSettlement.create({
        data: {
          date: new Date(dto.date),
          supplierId: dto.supplierId,
          periodStart,
          periodEnd,
          totalNetWeight,
          totalDeductions,
          finalPrice,
          totalAmount,
          advanceApplied,
          ...(paymentPlan ? { paymentPlan } : {}),
          dueDays,
          status: 'PENDING',
          companyId,
          createdBy: userId,
          lots: {
            create: lines.map((l) => ({
              lotId: l.lotId,
              quantity: l.quantity,
              unitCost: l.unitCost,
              humidityPct: l.humidityPct,
              impurityPct: l.impurityPct,
              ratingPct: l.ratingPct,
              qualityPunishment: l.qualityPunishment,
              netKg: l.netKg,
              amount: l.amount,
            })),
          },
        },
        include: {
          supplier: true,
          lots: { include: { lot: true } },
          payable: true,
        },
      });
    });
  }

  /**
   * Aprueba una liquidación pendiente y recién ahí nace la cuenta por pagar. Solo la
   * puede aprobar alguien distinto de quien la creó (la ruta limita el rol).
   */
  async approve(
    id: number,
    companyId: number,
    userId: number,
    role: UserRole,
  ) {
    const settlement = await this.findOne(id, companyId);
    if (settlement.status !== 'PENDING') {
      throw new BadRequestException(
        'Solo se puede aprobar una liquidación pendiente de aprobación',
      );
    }
    if (settlement.createdBy === userId) {
      throw new ForbiddenException(
        'La liquidación debe aprobarla otra persona, no quien la creó',
      );
    }
    // Sin nada que pagar no hay cuenta por pagar: una de $0 no se puede cobrar ni cerrar.
    if (
      round2(settlement.totalAmount - (settlement.advanceApplied ?? 0)) < 0.01
    ) {
      throw new BadRequestException(
        'Esta liquidación está en $0 y no se puede aprobar: recházala y créala de nuevo con el precio del lote',
      );
    }
    // Si la empresa fijó un monto, lo que lo supere solo lo aprueba un administrador.
    if (role !== UserRole.ADMIN) {
      const tope = await this.config.montoAprobacionAdmin(companyId);
      if (tope !== null && settlement.totalAmount > tope) {
        throw new ForbiddenException(
          `Esta liquidación supera ${usd(tope)}:la debe aprobar un administrador`,
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.cacaoSettlement.updateMany({
        where: { id, companyId, status: 'PENDING' },
        data: { status: 'APPROVED', decidedBy: userId, decidedAt: new Date() },
      });
      if (updated.count === 0) {
        throw new BadRequestException(
          'La liquidación ya fue decidida por otra persona',
        );
      }
      const existing = await tx.cacaoPayable.findUnique({
        where: { settlementId: id },
      });
      if (!existing) {
        const days = settlement.dueDays ?? PLAZO_POR_DEFECTO_DIAS;
        await tx.cacaoPayable.create({
          data: {
            settlementId: id,
            supplierId: settlement.supplierId,
            // Lo que se le debe pagar: el valor del cacao menos el anticipo ya entregado.
            totalAmount: round2(
              settlement.totalAmount - (settlement.advanceApplied ?? 0),
            ),
            paidAmount: 0,
            dueDate: new Date(Date.now() + days * DIA_MS),
            status: 'PENDING',
            companyId,
          },
        });
      }
    });
    return this.findOne(id, companyId);
  }

  /**
   * Aprueba varias liquidaciones de una vez. Cada una pasa por las mismas reglas que la
   * aprobación individual (pendiente, no la aprueba quien la creó, cuenta por pagar en su
   * propia transacción): si una no se puede aprobar, las demás siguen y se devuelve por qué.
   */
  async approveMany(
    ids: number[],
    companyId: number,
    userId: number,
    role: UserRole,
  ) {
    const aprobadas: number[] = [];
    const omitidas: { id: number; motivo: string }[] = [];
    for (const id of [...new Set(ids)]) {
      try {
        await this.approve(id, companyId, userId, role);
        aprobadas.push(id);
      } catch (error) {
        omitidas.push({ id, motivo: this.mensajeDe(error) });
      }
    }
    return { aprobadas, omitidas };
  }

  /** El texto en español de un error de negocio; otro tipo de error no se detalla. */
  private mensajeDe(error: unknown): string {
    if (error instanceof HttpException) {
      const respuesta = error.getResponse();
      const texto =
        typeof respuesta === 'string'
          ? respuesta
          : (respuesta as { message?: string | string[] }).message;
      if (typeof texto === 'string') return texto;
      if (Array.isArray(texto)) return texto.join('. ');
    }
    return 'No se pudo aprobar. Inténtalo de nuevo.';
  }

  async reject(id: number, companyId: number, userId: number, reason: string) {
    const settlement = await this.findOne(id, companyId);
    if (settlement.status !== 'PENDING') {
      throw new BadRequestException(
        'Solo se puede rechazar una liquidación pendiente de aprobación',
      );
    }
    const updated = await this.prisma.cacaoSettlement.updateMany({
      where: { id, companyId, status: 'PENDING' },
      data: {
        status: 'REJECTED',
        decidedBy: userId,
        decidedAt: new Date(),
        decisionReason: reason.trim(),
      },
    });
    if (updated.count === 0) {
      throw new BadRequestException(
        'La liquidación ya fue decidida por otra persona',
      );
    }
    return this.findOne(id, companyId);
  }

  /**
   * Anula una liquidación aprobada que todavía no tiene pagos. Si ya se pagó algo, primero
   * hay que anular esos pagos.
   */
  async cancel(id: number, companyId: number, userId: number, reason: string) {
    await this.prisma.$transaction(async (tx) => {
      // Mismo bloqueo que usa el pago: no se puede anular mientras alguien está pagando.
      await tx.$queryRaw`SELECT "id" FROM "CacaoPayable" WHERE "settlementId" = ${id} FOR UPDATE`;

      const settlement = await tx.cacaoSettlement.findFirst({
        where: { id, companyId },
        include: { payable: true },
      });
      if (!settlement) throw new NotFoundException('Liquidación no encontrada');
      if (settlement.status !== 'APPROVED') {
        throw new BadRequestException(
          'Solo se puede anular una liquidación aprobada. Si está pendiente, recházala; si ya está pagada, anula antes sus pagos',
        );
      }
      const activePayments = settlement.payable
        ? await tx.cacaoPayment.count({
            where: { payableId: settlement.payable.id, voidedAt: null },
          })
        : 0;
      if (activePayments > 0 || (settlement.payable?.paidAmount ?? 0) > 0) {
        throw new BadRequestException(
          'La liquidación tiene pagos registrados: anúlalos antes de anularla',
        );
      }

      await tx.cacaoSettlement.update({
        where: { id },
        data: {
          status: 'CANCELLED',
          decidedBy: userId,
          decidedAt: new Date(),
          decisionReason: reason.trim(),
        },
      });
      if (settlement.payable) {
        await tx.cacaoPayable.update({
          where: { id: settlement.payable.id },
          data: { status: 'CANCELLED' },
        });
        // Las solicitudes de pago abiertas (pedidas o autorizadas) de esa cuenta ya no tienen a
        // qué pagarse: se cancelan con la liquidación para que no queden colgadas.
        await tx.cacaoPaymentRequest.updateMany({
          where: {
            payableId: settlement.payable.id,
            companyId,
            status: { in: ['REQUESTED', 'AUTHORIZED'] },
          },
          data: {
            status: 'CANCELLED',
            decidedBy: userId,
            decidedAt: new Date(),
            decisionReason: 'Se anuló la liquidación',
          },
        });
      }
    });
    return this.findOne(id, companyId);
  }
}
