import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { CreateEntidadDto, UpdateEntidadDto } from '../dto/entidad.dto';
import { validarFormatoEntidad } from '../utils/entidad-folder-format.util';
import { EntidadCatalogoService } from './entidad-catalogo.service';

@Injectable()
export class EntidadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalogo: EntidadCatalogoService,
  ) {}

  // `formatoValido` es un campo calculado (Fase 3.2) — nunca se persiste en
  // BD, solo avisa en la UI si el nombre no sigue el formato recomendado
  // "Provincia - Nombre de la entidad" (ver syncEntidadesFolder para el
  // mismo chequeo aplicado durante el sync de Drive).
  // Desde 2026-12-11 el catálogo es UNO solo: el de Contratación Pública (ver EntidadCatalogoService). Cada fila de RRHH sale con
  // el nombre, tipo y estado de allí; las entidades viejas que no coinciden con ninguna salen con `enlazada: false`.
  async findAll(companyId: number) {
    const entidades = await this.catalogo.listar(companyId);
    return entidades.map((e) => ({
      ...e,
      // El aviso del formato «Provincia - Entidad» es de las carpetas de Drive de RRHH: no aplica a los nombres del catálogo único.
      formatoValido: e.enlazada ? undefined : validarFormatoEntidad(e.nombre).valido,
    }));
  }

  async findOne(id: number, companyId: number) {
    const entidad = await this.prisma.entidad.findFirst({
      where: { id, companyId },
    });
    if (!entidad) throw new NotFoundException('Entidad no encontrada');
    return entidad;
  }

  // Las entidades nuevas se crean en Contratación Pública (ahí están el nombre, la carpeta, los contratos y los puestos) y RRHH
  // las recibe solas. Esta ruta queda solo por compatibilidad y no crea nada.
  async create(_companyId: number, _dto: CreateEntidadDto): Promise<never> {
    throw new BadRequestException('Las entidades se crean en Contratación Pública > Entidades. Aquí aparecen solas, con los requisitos de RRHH.');
  }

  // `tipo` es editable a mano (RRHH puede corregirlo desde Entidades y
  // Requisitos). Esto es independiente del sync de Drive: syncEntidadesFolder
  // sigue solo comparando y avisando si la carpeta no coincide (nunca
  // sobreescribe `tipo` por su cuenta), así que un valor corregido a mano no
  // se pierde en la siguiente sincronización.
  async update(id: number, companyId: number, dto: UpdateEntidadDto) {
    await this.findOne(id, companyId);
    if (await this.catalogo.cpIdDe(id, companyId)) {
      throw new BadRequestException('El nombre, el tipo y el estado de esta entidad se cambian en Contratación Pública > Entidades.');
    }
    return this.prisma.entidad.update({
      where: { id },
      data: dto,
    });
  }

  // Un borrado físico eliminaría en cascada el historial de AsignacionGuardia
  // que apunta a esta entidad (onDelete: Cascade en el FK). Si ya tiene
  // asignaciones activas, es más seguro forzar a RRHH a desactivarla
  // (activo: false) que perder ese historial en silencio.
  async remove(id: number, companyId: number) {
    await this.findOne(id, companyId);
    if (await this.catalogo.cpIdDe(id, companyId)) {
      throw new BadRequestException('Esta entidad está en el catálogo de Contratación Pública. Para quitarla de las activas, archívala allí.');
    }
    const asignacionesActivas = await this.prisma.asignacionGuardia.count({
      where: { entidadId: id, companyId, fechaFin: null },
    });
    if (asignacionesActivas > 0) {
      throw new BadRequestException(
        'Esta entidad tiene asignaciones de guardias activas. Desactívala (activo: false) en vez de eliminarla, o finaliza primero esas asignaciones.',
      );
    }
    return this.prisma.entidad.delete({ where: { id } });
  }
}
