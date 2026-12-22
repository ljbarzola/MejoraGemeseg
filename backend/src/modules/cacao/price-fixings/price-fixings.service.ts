import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { valoresDeLotes } from '../common/valor-lote.util';
import { CreatePriceFixingDto } from './dto/create-price-fixing.dto';
import { UpdatePriceFixingDto } from './dto/update-price-fixing.dto';

const redondear4 = (n: number) => Math.round(n * 10000) / 10000;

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
    // `lot.netWeight` baja con los embarques; lo recibido es lo que sirve como «peso original».
    return fijaciones.map(({ lot, ...f }) => {
      const { receptions, ...resto } = lot;
      return {
        ...f,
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
