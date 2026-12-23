import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { PadronService } from '../padron/padron.service';
import { datosPadronPorClave } from './padron-por-clave.util';
import { MovimientoPersonalService } from './movimiento-personal.service';
import {
  CreateAsignacionGuardiaDto,
  UpdateAsignacionGuardiaDto,
} from '../dto/asignacion-guardia.dto';

@Injectable()
export class AsignacionGuardiaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly movimientos: MovimientoPersonalService,
    private readonly padron: PadronService,
  ) {}

  // Padrón de guardias para Listado de Guardias (RRHH) y Operaciones. Desde 2026-12-09 sale del padrón único de
  // personal (tabla «OpGuardia», ver padron/padron.service.ts) y conserva la forma de respuesta de siempre; antes salía
  // solo de las carpetas de Drive (EmployeeDriveFolder). «Fuera» = salió por su fecha de salida o por un movimiento de salida completado.
  async findGuardias(companyId: number) {
    const fuera = new Set(await this.movimientos.getCedulasFuera(companyId));
    return this.padron.guardiasCompat(companyId, fuera);
  }

  async findAll(
    companyId: number,
    filters?: { cedula?: string; entidadId?: number; activasOnly?: boolean },
  ) {
    const filas = await this.prisma.asignacionGuardia.findMany({
      where: {
        companyId,
        ...(filters?.cedula ? { cedula: filters.cedula } : {}),
        ...(filters?.entidadId !== undefined
          ? { entidadId: filters.entidadId }
          : {}),
        ...(filters?.activasOnly ? { fechaFin: null } : {}),
      },
      include: { entidad: true },
      orderBy: { fechaInicio: 'desc' },
    });
    // La cédula real sale del padrón (la misma que ve Guardias); la clave interna sigue en `cedula`.
    const padron = await datosPadronPorClave(this.prisma, companyId, filas.map((f) => f.cedula));
    return filas.map((f) => ({ ...f, cedulaReal: padron.get(f.cedula)?.cedulaReal ?? null }));
  }

  async findOne(id: number, companyId: number) {
    const asignacion = await this.prisma.asignacionGuardia.findFirst({
      where: { id, companyId },
    });
    if (!asignacion) throw new NotFoundException('Asignación no encontrada');
    return asignacion;
  }

  // Deliberadamente NO cierra ninguna asignación previa abierta de esta
  // misma cédula: un guardia podría legítimamente estar doble-asignado, y
  // cerrar la anterior debe ser una acción explícita (ver finalizar()).
  async create(
    companyId: number,
    userId: number,
    dto: CreateAsignacionGuardiaDto,
  ) {
    return this.prisma.asignacionGuardia.create({
      data: {
        cedula: dto.cedula,
        nombreGuardia: dto.nombreGuardia,
        entidadId: dto.entidadId,
        fechaInicio: new Date(dto.fechaInicio),
        fechaFin: dto.fechaFin ? new Date(dto.fechaFin) : null,
        companyId,
        createdBy: userId,
      },
    });
  }

  async update(id: number, companyId: number, dto: UpdateAsignacionGuardiaDto) {
    await this.findOne(id, companyId);
    return this.prisma.asignacionGuardia.update({
      where: { id },
      data: {
        ...dto,
        fechaInicio: dto.fechaInicio ? new Date(dto.fechaInicio) : undefined,
        fechaFin:
          dto.fechaFin !== undefined
            ? dto.fechaFin
              ? new Date(dto.fechaFin)
              : null
            : undefined,
      },
    });
  }

  async getHistorial(cedula: string, companyId: number) {
    return this.findAll(companyId, { cedula });
  }

  // Cierra la asignación (fechaFin = fecha dada o ahora). Esta es la forma
  // normal de terminar una asignación — DELETE queda solo para filas creadas
  // por error.
  async finalizar(id: number, companyId: number, fechaFin?: Date) {
    await this.findOne(id, companyId);
    return this.prisma.asignacionGuardia.update({
      where: { id },
      data: { fechaFin: fechaFin ?? new Date() },
    });
  }

  async remove(id: number, companyId: number) {
    await this.findOne(id, companyId);
    return this.prisma.asignacionGuardia.delete({ where: { id } });
  }
}
