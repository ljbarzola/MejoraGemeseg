import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { CreateClientDto } from './dto/create-client.dto';
import { UpdateClientDto } from './dto/update-client.dto';

@Injectable()
export class CacaoClientsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(companyId: number) {
    return this.prisma.cacaoClient.findMany({
      where: { companyId },
      orderBy: { name: 'asc' },
    });
  }

  async create(dto: CreateClientDto, companyId: number) {
    const data = this.normalizar(dto);
    await this.assertIdentificacionLibre(data.idNumber, companyId);
    return this.prisma.cacaoClient.create({
      data: { ...data, name: dto.name, companyId },
    });
  }

  async update(id: number, dto: UpdateClientDto, companyId: number) {
    const client = await this.prisma.cacaoClient.findFirst({
      where: { id, companyId },
    });
    if (!client) throw new NotFoundException('Cliente no encontrado');
    const data = this.normalizar(dto);
    await this.assertIdentificacionLibre(data.idNumber, companyId, id);
    return this.prisma.cacaoClient.update({ where: { id }, data });
  }

  async remove(id: number, companyId: number) {
    const client = await this.prisma.cacaoClient.findFirst({
      where: { id, companyId },
    });
    if (!client) throw new NotFoundException('Cliente no encontrado');
    // Con embarques a su nombre no se borra: se perdería el rastro de lo vendido.
    const embarques = await this.prisma.cacaoShipment.count({
      where: { clientId: id },
    });
    if (embarques > 0) {
      throw new ConflictException(
        'Este cliente ya tiene embarques registrados, por eso no se puede eliminar',
      );
    }
    return this.prisma.cacaoClient.delete({ where: { id } });
  }

  /** La identificación va en mayúsculas y, si queda vacía, como «sin dato» (null). */
  private normalizar<T extends CreateClientDto | UpdateClientDto>(dto: T) {
    const data: Record<string, unknown> = { ...dto };
    if (typeof data.idNumber === 'string') {
      const limpio = data.idNumber.trim().toUpperCase();
      data.idNumber = limpio === '' ? null : limpio;
      // Sin número no hay tipo que guardar.
      if (data.idNumber === null) data.idType = null;
    }
    // Correo vacío = sin correo.
    if (typeof data.email === 'string') {
      data.email = data.email.trim() === '' ? null : data.email.trim().toLowerCase();
    }
    return data as Omit<T, 'idNumber' | 'email'> & {
      idNumber?: string | null;
      email?: string | null;
    };
  }

  /** Dos clientes de la misma empresa no comparten identificación (evita duplicados). */
  private async assertIdentificacionLibre(
    idNumber: string | null | undefined,
    companyId: number,
    exceptId?: number,
  ) {
    if (!idNumber) return;
    const existente = await this.prisma.cacaoClient.findFirst({
      where: {
        companyId,
        idNumber: { equals: idNumber, mode: 'insensitive' },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      select: { name: true },
    });
    if (existente) {
      throw new ConflictException(
        `Ya hay un cliente con esa identificación: ${existente.name}`,
      );
    }
  }
}
