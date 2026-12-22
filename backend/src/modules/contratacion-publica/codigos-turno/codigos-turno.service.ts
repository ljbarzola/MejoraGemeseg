import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { CreateCodigoTurnoDto } from './dto/create-codigo-turno.dto';
import { UpdateCodigoTurnoDto } from './dto/update-codigo-turno.dto';

/** Un código es de un solo tipo: si se marca como custodia deja de ser descanso, y al revés. */
function unSoloTipo<T extends { esDescanso?: boolean; esCustodia?: boolean }>(dto: T): T {
  if (dto.esCustodia === true) return { ...dto, esDescanso: false };
  if (dto.esDescanso === true) return { ...dto, esCustodia: false };
  return dto;
}

@Injectable()
export class CPCodigosTurnoService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(companyId: number) {
    return this.prisma.cPCodigoTurno.findMany({
      where: { companyId },
      orderBy: { codigo: 'asc' },
    });
  }

  async create(dto: CreateCodigoTurnoDto, companyId: number) {
    const existente = await this.prisma.cPCodigoTurno.findFirst({
      where: { companyId, codigo: dto.codigo },
    });
    if (existente) {
      throw new BadRequestException(
        'Ya existe un código de turno con ese código',
      );
    }
    return this.prisma.cPCodigoTurno.create({ data: { ...unSoloTipo(dto), companyId } });
  }

  async update(id: number, dto: UpdateCodigoTurnoDto, companyId: number) {
    const codigo = await this.prisma.cPCodigoTurno.findFirst({
      where: { id, companyId },
    });
    if (!codigo) throw new NotFoundException('Código de turno no encontrado');
    return this.prisma.cPCodigoTurno.update({ where: { id }, data: unSoloTipo(dto) });
  }

  /**
   * Dónde se usa un código (2026-12-22): celdas de horarios (con cuántos horarios y puestos) y patrones de rotación. Solo lee.
   * Las celdas guardan el código como texto, no como llave: si se borra un código que algo usa, esas celdas dejan de contar
   * (la cobertura las ignora), por eso borrar pide antes cambiarlas por otro código.
   */
  async uso(id: number, companyId: number) {
    const codigo = await this.prisma.cPCodigoTurno.findFirst({ where: { id, companyId } });
    if (!codigo) throw new NotFoundException('Código de turno no encontrado');
    const celdas = (
      await this.prisma.$queryRaw<{ celdas: number; horarios: number; puestos: number }[]>`
        SELECT count(*)::int AS "celdas", count(DISTINCT c."horarioId")::int AS "horarios", count(DISTINCT c."puestoId")::int AS "puestos"
          FROM "CPHorarioCelda" c
          JOIN "CPHorarioMensual" h ON h."id" = c."horarioId"
         WHERE h."companyId" = ${companyId} AND c."codigoTurno" = ${codigo.codigo}`
    )[0];
    const patrones = await this.patronesQueUsan(companyId, codigo.codigo);
    return {
      id: codigo.id,
      codigo: codigo.codigo,
      nombre: codigo.nombre,
      celdas: celdas?.celdas ?? 0,
      horarios: celdas?.horarios ?? 0,
      puestos: celdas?.puestos ?? 0,
      patrones: patrones.length,
    };
  }

  /** Patrones de rotación (de puestos de la empresa) cuya secuencia incluye el código. */
  private async patronesQueUsan(companyId: number, codigo: string) {
    const patrones = await this.prisma.$queryRaw<{ id: number; tramos: unknown }[]>`
      SELECT p."id", p."tramos" FROM "CPPatronRotacion" p
        JOIN "CPPuestoServicio" ps ON ps."id" = p."puestoId"
       WHERE ps."companyId" = ${companyId}`;
    return patrones.filter((p) => Array.isArray(p.tramos) && (p.tramos as { codigoTurno?: string }[]).some((t) => t?.codigoTurno === codigo));
  }

  /**
   * Elimina un código. Si algo lo usa hay que decir por cuál se reemplaza (`reemplazarPor` = id de otro código de la empresa):
   * en una sola transacción las celdas de horarios y los patrones pasan al código nuevo y luego se borra, así nunca queda un horario
   * apuntando a un código que ya no existe. Las llegadas ya registradas son historia y conservan el texto con el que se anotaron.
   */
  async remove(id: number, companyId: number, reemplazarPor?: number | null) {
    const codigo = await this.prisma.cPCodigoTurno.findFirst({ where: { id, companyId } });
    if (!codigo) throw new NotFoundException('Código de turno no encontrado');
    const u = await this.uso(id, companyId);
    const enUso = u.celdas + u.patrones > 0;
    let nuevo: { codigo: string } | null = null;
    if (enUso) {
      if (!reemplazarPor) {
        throw new BadRequestException(
          `El código «${codigo.codigo}» lo usan ${u.celdas} ${u.celdas === 1 ? 'día' : 'días'} de horario (${u.horarios} ${u.horarios === 1 ? 'horario' : 'horarios'})${u.patrones ? ` y ${u.patrones} ${u.patrones === 1 ? 'patrón' : 'patrones'} de rotación` : ''}. Elige con qué código reemplazarlo antes de eliminarlo.`,
        );
      }
      if (reemplazarPor === id) throw new BadRequestException('Elige un código distinto al que vas a eliminar.');
      nuevo = await this.prisma.cPCodigoTurno.findFirst({ where: { id: reemplazarPor, companyId }, select: { codigo: true } });
      if (!nuevo) throw new BadRequestException('El código elegido para reemplazar no existe.');
    }
    const patrones = nuevo ? await this.patronesQueUsan(companyId, codigo.codigo) : [];
    await this.prisma.$transaction(async (tx) => {
      if (nuevo) {
        // Una celda por guardia y día (llave única): no puede haber dos códigos el mismo día, así que cambiar el texto basta.
        await tx.$executeRaw`
          UPDATE "CPHorarioCelda" c SET "codigoTurno" = ${nuevo.codigo}
            FROM "CPHorarioMensual" h
           WHERE h."id" = c."horarioId" AND h."companyId" = ${companyId} AND c."codigoTurno" = ${codigo.codigo}`;
        for (const p of patrones) {
          const tramos = (p.tramos as { codigoTurno?: string }[]).map((t) => (t?.codigoTurno === codigo.codigo ? { ...t, codigoTurno: nuevo!.codigo } : t));
          await tx.$executeRaw`UPDATE "CPPatronRotacion" SET "tramos" = ${JSON.stringify(tramos)}::jsonb WHERE "id" = ${p.id}`;
        }
      }
      await tx.cPCodigoTurno.delete({ where: { id } });
    });
    return { eliminado: codigo.codigo, reemplazadoPor: nuevo?.codigo ?? null, celdas: u.celdas, patrones: patrones.length };
  }
}
