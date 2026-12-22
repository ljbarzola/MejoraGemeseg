import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { valoresDeLotes, valorSaldo } from '../common/valor-lote.util';
import { ESTADOS_QUE_LIBERAN_LOTE } from '../common/liquidado.util';
import { CreatePriceFixingDto } from './dto/create-price-fixing.dto';
import { UpdatePriceFixingDto } from './dto/update-price-fixing.dto';

const redondear4 = (n: number) => Math.round(n * 10000) / 10000;
const redondear2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Lo que cambia por haber fijado el precio DESPUÉS de liquidar (ronda 10): (precio fijado − precio con que se liquidó)
 * × kg pagables de cada liquidación vigente del lote. Positivo = a favor del proveedor (se fijó más alto de lo que se
 * pagó); negativo = a favor de la empresa. Es informativo: no genera ningún pago ni cobro.
 */
export interface DiferenciaFijacion {
  /** Kg pagables de las liquidaciones vigentes del lote. */
  kgPagables: number;
  /** Precio ($/kg) con que se liquidó, promedio ponderado por los kg pagables y ya con la rebaja de calidad. */
  precioLiquidado: number;
  /** Diferencia en dólares, al centavo. */
  monto: number;
  aFavor: 'PROVEEDOR' | 'EMPRESA' | 'NADIE';
  /** Códigos de las liquidaciones comparadas («LIQ-0007»). */
  liquidaciones: string[];
  /** Alguna sigue «Por aprobar». */
  enAprobacion: boolean;
  /** El lote se liquidó solo en parte: la diferencia es sobre lo liquidado. */
  parcial: boolean;
}

export function calcularDiferenciaFijacion(
  fixedPrice: number,
  lineas: {
    quantity: number;
    unitCost: number;
    qualityPunishment: number | null;
    netKg: number | null;
    settlementId: number;
    settlementStatus: string;
  }[],
  parcial: boolean,
): DiferenciaFijacion | null {
  if (lineas.length === 0) return null;
  let kg = 0;
  let pagado = 0;
  let diferencia = 0;
  for (const l of lineas) {
    const k = l.netKg ?? l.quantity;
    const precio = Math.max(0, l.unitCost - (l.qualityPunishment ?? 0));
    kg += k;
    pagado += precio * k;
    diferencia += (fixedPrice - precio) * k;
  }
  const monto = redondear2(diferencia);
  return {
    kgPagables: redondear2(kg),
    precioLiquidado: kg > 0 ? redondear4(pagado / kg) : 0,
    monto,
    aFavor: monto > 0 ? 'PROVEEDOR' : monto < 0 ? 'EMPRESA' : 'NADIE',
    liquidaciones: [...new Set(lineas.map((l) => l.settlementId))].map(
      (id) => `LIQ-${String(id).padStart(4, '0')}`,
    ),
    enAprobacion: lineas.some((l) => l.settlementStatus === 'PENDING'),
    parcial,
  };
}

@Injectable()
export class CacaoPriceFixingsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(companyId: number) {
    const fijaciones = await this.prisma.cacaoPriceFixing.findMany({
      where: { companyId },
      include: {
        lot: {
          include: {
            quality: true,
            receptions: { select: { netWeight: true } },
          },
        },
      },
      orderBy: { id: 'desc' },
    });
    const valores = await valoresDeLotes(
      this.prisma,
      companyId,
      fijaciones.map((f) => f.lotId),
    );
    // Liquidaciones vigentes de esos lotes: con ellas se calcula lo que cambia al fijar el precio después de liquidar.
    const lineas = await this.prisma.cacaoSettlementLot.findMany({
      where: {
        lotId: { in: [...new Set(fijaciones.map((f) => f.lotId))] },
        settlement: { companyId, status: { notIn: ESTADOS_QUE_LIBERAN_LOTE } },
      },
      select: {
        lotId: true,
        quantity: true,
        unitCost: true,
        qualityPunishment: true,
        netKg: true,
        settlementId: true,
        settlement: { select: { status: true } },
      },
    });
    const lineasPorLote = new Map<number, typeof lineas>();
    for (const l of lineas) {
      lineasPorLote.set(l.lotId, [...(lineasPorLote.get(l.lotId) ?? []), l]);
    }
    // `lot.netWeight` baja con los embarques; lo recibido es lo que sirve como «peso original».
    return fijaciones.map(({ lot, ...f }) => {
      const { receptions, ...resto } = lot;
      const vigente = f.status !== 'VOIDED' && f.fixedPrice != null;
      return {
        ...f,
        // null si la fijación está borrada, no tiene precio o el lote todavía no se liquidó.
        diferencia: vigente
          ? calcularDiferenciaFijacion(
              f.fixedPrice as number,
              (lineasPorLote.get(f.lotId) ?? []).map((l) => ({
                quantity: l.quantity,
                unitCost: l.unitCost,
                qualityPunishment: l.qualityPunishment,
                netKg: l.netKg,
                settlementId: l.settlementId,
                settlementStatus: l.settlement.status,
              })),
              valores.get(f.lotId)?.estado === 'PARCIAL',
            )
          : null,
        // Una fijación abierta solo se puede fijar mientras el lote siga sin liquidar.
        puedeFijarse: valores.get(f.lotId)?.estado === 'PROVISIONAL',
        lot: {
          ...resto,
          receivedKg: redondear4(receptions.reduce((s, r) => s + r.netWeight, 0)),
        },
      };
    });
  }

  /**
   * Cacao comprado a precio provisional que todavía no tiene precio definitivo: lotes abiertos, con precio, sin
   * liquidar (ni siquiera «por aprobar») y sin una fijación vigente. Es la «Exposición abierta» de la pantalla y la
   * lista de donde se elige en «Nueva fijación». Las fijaciones abiertas que venían de antes no salen aquí: ya están
   * en la lista de fijaciones y se fijan desde su fila.
   */
  async porFijar(companyId: number) {
    const lotes = await this.prisma.cacaoLot.findMany({
      where: {
        companyId,
        status: 'OPEN',
        netWeight: { gt: 0 },
        averageCost: { gt: 0 },
        quality: { isFixedPrice: false },
        priceFixings: { none: { status: { not: 'VOIDED' } } },
      },
      include: {
        quality: { select: { id: true, name: true } },
        receptions: {
          where: { voidedAt: null },
          orderBy: { date: 'asc' },
          select: {
            netWeight: true,
            differential: true,
            supplier: { select: { name: true } },
          },
        },
      },
      orderBy: { id: 'desc' },
    });
    const valores = await valoresDeLotes(
      this.prisma,
      companyId,
      lotes.map((l) => l.id),
    );
    return lotes
      .filter((l) => valores.get(l.id)?.estado === 'PROVISIONAL')
      .map((l) => {
        const recibido = redondear4(
          l.receptions.reduce((s, r) => s + r.netWeight, 0),
        );
        const merma =
          l.dryWeight != null ? redondear4(recibido - l.dryWeight) : null;
        return {
          id: l.id,
          code: l.code,
          netWeight: l.netWeight,
          // Ronda 10: mismo valor que el panel «Por fijar» (kg en bodega al costo con humedad e impurezas descontadas).
          valorInventario: valores.get(l.id) ? valorSaldo(valores.get(l.id)!, l.netWeight) : 0,
          receivedKg: recibido,
          averageCost: l.averageCost,
          differential:
            l.differential ??
            l.receptions.find((r) => r.differential != null)?.differential ??
            0,
          quality: l.quality,
          supplierName: l.receptions[0]?.supplier?.name ?? null,
          shrinkageKg: merma,
          shrinkagePct:
            merma != null && recibido > 0
              ? Math.round((merma / recibido) * 10000) / 100
              : null,
        };
      });
  }


  /**
   * Lotes que NO se pueden fijar, cada uno con el motivo (ronda 10): la pantalla los muestra en gris cuando alguien
   * busca un código que no está en «por fijar», para decirle por qué en vez de «Nada coincide». Los más recientes
   * primero, hasta 500; solo código y motivo, para que sea ligero.
   */
  async porFijarExcluidos(companyId: number) {
    const lotes = await this.prisma.cacaoLot.findMany({
      where: { companyId, status: { not: 'VOIDED' } },
      select: {
        id: true,
        code: true,
        status: true,
        netWeight: true,
        averageCost: true,
        quality: { select: { isFixedPrice: true } },
        priceFixings: {
          where: { status: { not: 'VOIDED' } },
          select: { status: true },
        },
      },
      orderBy: { id: 'desc' },
      take: 500,
    });
    const valores = await valoresDeLotes(
      this.prisma,
      companyId,
      lotes.map((l) => l.id),
    );
    const salida: { id: number; code: string; motivo: string }[] = [];
    for (const l of lotes) {
      const v = valores.get(l.id);
      let motivo: string | null = null;
      if (l.quality?.isFixedPrice) {
        motivo = 'se compró a precio fijo por calidad: no necesita fijación';
      } else if (v && v.estado !== 'PROVISIONAL') {
        motivo = v.enAprobacion
          ? 'tiene una liquidación por aprobar: no se puede fijar'
          : 'ya está liquidado: no se puede fijar';
      } else if (l.status !== 'OPEN' || l.netWeight <= 0) {
        motivo = 'ya no tiene cacao en bodega: no hay nada por fijar';
      } else if (!(l.averageCost > 0)) {
        motivo = 'no tiene precio: ponle el precio en la recepción antes de fijarlo';
      } else if (l.priceFixings.length > 0) {
        motivo = l.priceFixings.some((f) => f.status === 'OPEN')
          ? 'ya tiene una fijación abierta: fíjala desde su fila'
          : 'ya tiene su precio fijado: edita esa fijación si hay que corregirla';
      }
      if (motivo) salida.push({ id: l.id, code: l.code, motivo });
    }
    return salida;
  }
  /**
   * Solo se fija un lote abierto, con precio provisional y sin liquidar. Uno ya liquidado (aunque la liquidación esté
   * por aprobar o ya pagada) no: el precio se pagó como dice la liquidación y la fijación no tiene cómo pagarse.
   */
  private async validarLoteFijable(
    lot: {
      id: number;
      status: string;
      netWeight: number;
      averageCost: number;
      quality?: { isFixedPrice: boolean } | null;
    },
    companyId: number,
  ) {
    if (lot.status !== 'OPEN' || lot.netWeight <= 0) {
      throw new BadRequestException(
        'Este lote ya no tiene cacao en bodega: no hay nada por fijar',
      );
    }
    if (lot.quality?.isFixedPrice) {
      throw new BadRequestException(
        'Este lote se compró a precio fijo: no necesita fijación',
      );
    }
    if (!(lot.averageCost > 0)) {
      throw new BadRequestException(
        'Este lote no tiene precio: ponle el precio en la recepción antes de fijarlo',
      );
    }
    const v = (await valoresDeLotes(this.prisma, companyId, [lot.id])).get(
      lot.id,
    );
    if (v && v.estado !== 'PROVISIONAL') {
      throw new BadRequestException(
        v.enAprobacion
          ? 'Este lote tiene una liquidación por aprobar: el precio ya se acordó ahí y la fijación no tiene cómo pagarse'
          : 'Este lote ya está liquidado: el precio se pagó como dice la liquidación y la fijación no tiene cómo pagarse',
      );
    }
  }

  /**
   * «Nueva fijación» es un solo paso: la fijación nace ya fijada, con su precio.
   */
  async create(dto: CreatePriceFixingDto, companyId: number, userId: number) {
    const lot = await this.prisma.cacaoLot.findFirst({
      where: { id: dto.lotId, companyId },
      include: {
        quality: true,
        receptions: {
          where: { voidedAt: null },
          orderBy: { date: 'asc' },
          select: { differential: true },
        },
      },
    });
    if (!lot) throw new NotFoundException('Lote no encontrado');
    await this.validarLoteFijable(lot, companyId);

    // Un lote tiene una sola fijación vigente: si hay que corregirla, se edita o se borra (con motivo).
    const vigente = await this.prisma.cacaoPriceFixing.findFirst({
      where: { companyId, lotId: dto.lotId, status: { not: 'VOIDED' } },
    });
    if (vigente) {
      throw new BadRequestException(
        vigente.status === 'OPEN'
          ? 'Este lote ya tiene una fijación abierta: fíjala desde su fila'
          : 'Este lote ya tiene su precio fijado. Edita esa fijación o bórrala (con motivo) si hay que corregirla',
      );
    }

    // El diferencial sale del lote (o de su recepción) si no viene escrito.
    const differential =
      dto.differential ??
      lot.differential ??
      lot.receptions.find((r) => r.differential != null)?.differential ??
      0;

    return this.prisma.cacaoPriceFixing.create({
      data: {
        lotId: dto.lotId,
        referencePrice: dto.referencePrice,
        differential,
        fixedPrice: dto.fixedPrice,
        deadline: dto.deadline ? new Date(dto.deadline) : null,
        status: 'FIXED',
        fixedDate: new Date(),
        pendingWeight: lot.netWeight,
        companyId,
        createdBy: userId,
      },
      include: { lot: true },
    });
  }

  async update(id: number, dto: UpdatePriceFixingDto, companyId: number) {
    const fixing = await this.prisma.cacaoPriceFixing.findFirst({
      where: { id, companyId },
      include: { lot: { include: { quality: true } } },
    });
    if (!fixing) throw new NotFoundException('Fijación no encontrada');
    if (fixing.status === 'VOIDED') {
      throw new BadRequestException('Esta fijación fue borrada: no se puede editar');
    }
    // Poner o cambiar el precio también exige un lote sin liquidar.
    if (dto.fixedPrice !== undefined) {
      await this.validarLoteFijable(fixing.lot, companyId);
    }

    const updateData: any = {};
    if (dto.referencePrice !== undefined)
      updateData.referencePrice = dto.referencePrice;
    if (dto.differential !== undefined)
      updateData.differential = dto.differential;
    if (dto.fixedPrice !== undefined) {
      updateData.fixedPrice = dto.fixedPrice;
      updateData.status = 'FIXED';
      updateData.fixedDate = new Date();
    }
    if (dto.pendingWeight !== undefined)
      updateData.pendingWeight = dto.pendingWeight;
    if (dto.deadline !== undefined)
      updateData.deadline = dto.deadline ? new Date(dto.deadline) : null;

    return this.prisma.cacaoPriceFixing.update({
      where: { id },
      data: updateData,
      include: { lot: true },
    });
  }

  /**
   * «Borra» una fijación con motivo. No se elimina de la base: queda anulada (quién, cuándo y por
   * qué) y deja de contar como exposición. La fijación es un registro informativo: no cambia el
   * costo del lote ni lo que se paga, así que borrarla no mueve dinero.
   */
  async void(id: number, companyId: number, userId: number, reason: string) {
    const fixing = await this.prisma.cacaoPriceFixing.findFirst({
      where: { id, companyId },
    });
    if (!fixing) throw new NotFoundException('Fijación no encontrada');
    if (fixing.status === 'VOIDED') {
      throw new BadRequestException('Esta fijación ya fue borrada');
    }
    await this.prisma.cacaoPriceFixing.update({
      where: { id },
      data: {
        status: 'VOIDED',
        voidedAt: new Date(),
        voidedBy: userId,
        voidReason: reason.trim(),
      },
    });
    return { ok: true };
  }
}
