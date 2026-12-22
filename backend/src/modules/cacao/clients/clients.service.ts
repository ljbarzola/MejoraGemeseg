import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { CreateClientDto } from './dto/create-client.dto';
import { UpdateClientDto } from './dto/update-client.dto';
import {
  esPaisExterior,
  frasePertenece,
  problemaIdentificacion,
} from '../common/identificacion.util';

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
    this.assertIdentificacionValida(data.idType, data.idNumber, data.country);
    await this.assertIdentificacionLibre(data.idNumber, data.idType, companyId);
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
    // Un número guardado mal antes no impide editar el resto: solo se revisa si se cambió el número o el tipo.
    const cambioId =
      (data.idNumber !== undefined && data.idNumber !== client.idNumber) ||
      (data.idType !== undefined && data.idType !== client.idType);
    if (cambioId) {
      this.assertIdentificacionValida(
        data.idType !== undefined ? data.idType : client.idType,
        data.idNumber !== undefined ? data.idNumber : client.idNumber,
        data.country !== undefined ? data.country : client.country,
      );
    }
    await this.assertIdentificacionLibre(data.idNumber, data.idType, companyId, id);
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

  /** Cédula o RUC con dígitos que no cuadran: se rechaza (el cliente del exterior no se revisa). Pasaporte, «Otro» o sin tipo no se revisan. */
  private assertIdentificacionValida(
    idType: string | null | undefined,
    idNumber: string | null | undefined,
    country: string | null | undefined,
  ) {
    if (esPaisExterior(country)) return;
    const problema = problemaIdentificacion(idType, idNumber);
    if (problema) throw new BadRequestException(problema);
  }

  /** Dos clientes de la misma empresa no comparten identificación (evita duplicados). */
  private async assertIdentificacionLibre(
    idNumber: string | null | undefined,
    idType: string | null | undefined,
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
      select: { name: true, idType: true },
    });
    if (existente) {
      throw new ConflictException({
        message: frasePertenece(idType ?? existente.idType, existente.name),
        campo: 'idNumber',
      });
    }
  }
}
