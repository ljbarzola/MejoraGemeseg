import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { CreatePriceFixingDto } from './dto/create-price-fixing.dto';
import { UpdatePriceFixingDto } from './dto/update-price-fixing.dto';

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
    // `lot.netWeight` baja con los embarques; lo recibido es lo que sirve como «peso original».
    return fijaciones.map(({ lot, ...f }) => {
      const { receptions, ...resto } = lot;
      return {
        ...f,
        lot: {
          ...resto,
          receivedKg:
            Math.round(receptions.reduce((s, r) => s + r.netWeight, 0) * 10000) /
            10000,
        },
      };
    });
  }

  async create(dto: CreatePriceFixingDto, companyId: number, userId: number) {
    const lot = await this.prisma.cacaoLot.findFirst({
      where: { id: dto.lotId, companyId },
    });
    if (!lot) throw new NotFoundException('Lote no encontrado');

    // La misma fijación dos veces (mismo lote y mismo precio) casi siempre es un doble clic.
    const repetida = await this.prisma.cacaoPriceFixing.findFirst({
      where: {
        companyId,
        lotId: dto.lotId,
        fixedPrice: dto.fixedPrice,
        status: { not: 'VOIDED' },
      },
    });
    if (repetida) {
      throw new BadRequestException(
        'Ese lote ya tiene una fijación con el mismo precio. Edítala o bórrala (con motivo) si hay que corregirla',
      );
    }

    // Use differential from lot if not provided in DTO
    const differential = dto.differential ?? lot.differential ?? 0;

    return this.prisma.cacaoPriceFixing.create({
      data: {
        lotId: dto.lotId,
        referencePrice: dto.referencePrice,
        differential,
        fixedPrice: dto.fixedPrice,
        deadline: dto.deadline ? new Date(dto.deadline) : null,
        status: 'OPEN',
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
    });
    if (!fixing) throw new NotFoundException('Fijación no encontrada');
    if (fixing.status === 'VOIDED') {
      throw new BadRequestException('Esta fijación fue borrada: no se puede editar');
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
