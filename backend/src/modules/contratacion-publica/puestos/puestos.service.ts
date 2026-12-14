import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { CreatePuestoDto } from './dto/create-puesto.dto';
import { UpdatePuestoDto } from './dto/update-puesto.dto';
import { AsignarGuardiaDto } from './dto/asignar-guardia.dto';
import type { TurnoPuestoDto } from './dto/create-puesto.dto';
import { armarPuestosPorTurno } from '../dashboard/cp-dashboard.util';
import { personasParecidas } from '../shared/personas-parecidas.util';
import { hoyEcuador } from '../../bitacora/bitacora-fecha.util';
import { abrirHistorialPuesto, cerrarHistorialDePuestos, cerrarHistorialPuesto, OrigenHistorial } from './persona-puesto-historial.util';

/** Quién y desde dónde se asigna o quita a alguien de un puesto (para el historial de puestos de la persona). */
export interface ContextoCambioPuesto {
  userId?: number | null;
  origen?: OrigenHistorial;
}

/**
 * Turnos de una persona en un puesto desde hoy (día de Ecuador) en adelante, agrupados por horario mensual.
 * Solo cuentan los turnos que se trabajan: los días de descanso no hay que reasignarlos.
 */
export interface TurnosFuturos {
  total: number;
  /** Primer día (AAAA-MM-DD) con turno, o null si no hay ninguno. */
  desde: string | null;
  porHorario: { horarioId: number; anio: number; mes: number; turnos: number; desde: string }[];
}

/** Turnos limpios para guardar y el mínimo diario que suman (null = sin turnos: se usa el número a mano). */
function normalizarTurnos(turnos: TurnoPuestoDto[] | undefined) {
  if (turnos === undefined) return undefined;
  const lista = turnos
    .map((t) => ({ nombre: t.nombre.trim(), horaInicio: t.horaInicio || null, horaFin: t.horaFin || null, guardias: t.guardias }))
    .filter((t) => t.nombre);
  return { lista: lista.length ? lista : null, minimo: lista.length ? lista.reduce((n, t) => n + t.guardias, 0) : null };
}

@Injectable()
export class CPPuestosService {
  constructor(private readonly prisma: PrismaService) {}

  async findAllByContrato(contratoId: number, companyId: number) {
    await this.assertContrato(contratoId, companyId);
    return this.prisma.cPPuestoServicio.findMany({
      where: { contratoId, companyId },
      include: { guardias: true },
      orderBy: { nombre: 'asc' },
    });
  }

  /** Contratos ACTIVOS de entidades no archivadas: cuántos puestos hay de 8, 12 y 24 h y cuántos guardias requieren. */
  async resumenPorTurno(companyId: number) {
    const contratos = await this.prisma.cPContrato.findMany({
      where: { companyId, estado: 'ACTIVO', entidad: { archivada: false } },
      select: { id: true, puestos: { select: { tipoTurno: true, cantidadGuardias: true } } },
    });
    const r = armarPuestosPorTurno(
      contratos.map((c) => ({ id: c.id, puestosDetalle: c.puestos.map((p) => ({ tipoTurno: p.tipoTurno, guardias: p.cantidadGuardias })) })),
    );
    return { ...r, contratos: contratos.length, contratosConPuestos: contratos.filter((c) => c.puestos.length > 0).length };
  }

  async findOne(id: number, companyId: number) {
    const puesto = await this.prisma.cPPuestoServicio.findFirst({
      where: { id, companyId },
      include: { guardias: true },
    });
    if (!puesto)
      throw new NotFoundException('Puesto de servicio no encontrado');
    return puesto;
  }

  async create(dto: CreatePuestoDto, companyId: number) {
    await this.assertContrato(dto.contratoId, companyId);
    const turnos = normalizarTurnos(dto.turnos);
    return this.prisma.cPPuestoServicio.create({
      data: {
        contratoId: dto.contratoId,
        nombre: dto.nombre,
        tipoTurno: dto.tipoTurno,
        cantidadGuardias: dto.cantidadGuardias ?? 1,
        guardiasSimultaneosRequeridos: turnos?.minimo ?? dto.guardiasSimultaneosRequeridos ?? 1,
        turnos: turnos?.lista ?? Prisma.DbNull,
        canton: dto.canton,
        edificio: dto.edificio,
        ubicacion: dto.ubicacion,
        companyId,
      },
    });
  }

  async update(id: number, dto: UpdatePuestoDto, companyId: number) {
    await this.findOne(id, companyId);
    const { turnos: turnosDto, ...resto } = dto;
    const turnos = normalizarTurnos(turnosDto);
    const data: Prisma.CPPuestoServicioUpdateInput = { ...resto };
    if (turnos) {
      data.turnos = turnos.lista ?? Prisma.DbNull;
      if (turnos.minimo) data.guardiasSimultaneosRequeridos = turnos.minimo;
    }
    return this.prisma.cPPuestoServicio.update({ where: { id }, data });
  }

  async remove(id: number, companyId: number, userId?: number | null) {
    await this.findOne(id, companyId);
    // Sus asignaciones se borran en cascada: el historial de quienes estaban ahí se cierra hoy.
    await cerrarHistorialDePuestos(this.prisma, { companyId, puestoId: id, userId });
    return this.prisma.cPPuestoServicio.delete({ where: { id } });
  }

  async asignarGuardia(
    puestoId: number,
    dto: AsignarGuardiaDto,
    companyId: number,
    ctx: ContextoCambioPuesto = {},
  ) {
    await this.findOne(puestoId, companyId);
    // Se reutiliza a la persona del listado único de guardias: si la cédula/clave ya es de alguien, el nombre guardado es el
    // suyo (no el que llegó escrito); si no está pero el nombre coincide con UNA sola persona del listado, se usa su clave.
    // Así no se vuelve a crear a la misma persona con otro nombre (depuración 2026-12-11).
    const listado = await this.prisma.$queryRaw<{ nombre: string; cedula: string | null; claveRrhh: string | null }[]>`
      SELECT "nombre", "cedula", "claveRrhh" FROM "OpGuardia" WHERE "companyId" = ${companyId}`;
    let cedula = dto.cedula;
    let nombreGuardia = dto.nombreGuardia;
    const porClave = listado.find((p) => p.cedula === dto.cedula || p.claveRrhh === dto.cedula);
    if (porClave) nombreGuardia = porClave.nombre;
    else {
      const parecidas = personasParecidas(dto.nombreGuardia, listado).filter((p) => p.cedula || p.claveRrhh);
      if (parecidas.length === 1) {
        cedula = (parecidas[0].cedula ?? parecidas[0].claveRrhh) as string;
        nombreGuardia = parecidas[0].nombre;
      }
    }
    const yaAsignado = await this.prisma.cPPuestoGuardia.findFirst({
      where: { puestoId, cedula },
    });
    if (yaAsignado) {
      throw new BadRequestException(
        'Este guardia ya está asignado a este puesto',
      );
    }
    const creada = await this.prisma.cPPuestoGuardia.create({
      data: { puestoId, cedula, nombreGuardia },
    });
    // Si vuelve a un puesto del que lo habían quitado, sus turnos de hoy en adelante dejan de estar «por reasignar».
    await this.limpiarPorReasignar(companyId, puestoId, [cedula]);
    // Historial de puestos de la persona (siempre; la clave es la que quedó guardada en el puesto).
    await abrirHistorialPuesto(this.prisma, { companyId, puestoId, claves: [creada.cedula], origen: ctx.origen ?? 'EDITAR_ASIGNAR', userId: ctx.userId });
    return creada;
  }

  /**
   * Quita a una persona del puesto. Sus turnos de hoy en adelante (día de Ecuador) NO se borran: quedan marcados «por reasignar» en
   * el horario (2026-12-14). Los turnos pasados no se tocan. `clavesExtra`: otras claves con las que la misma persona pueda
   * figurar en los horarios (p. ej. su clave de RRHH además de la cédula). Devuelve la asignación borrada y cuántos turnos quedaron marcados.
   */
  async removeGuardia(puestoId: number, guardiaId: number, companyId: number, clavesExtra: string[] = [], ctx: ContextoCambioPuesto = {}) {
    await this.findOne(puestoId, companyId);
    const guardia = await this.prisma.cPPuestoGuardia.findFirst({
      where: { id: guardiaId, puestoId },
    });
    if (!guardia) throw new NotFoundException('Asignación no encontrada');
    const borrada = await this.prisma.cPPuestoGuardia.delete({ where: { id: guardiaId } });
    await cerrarHistorialPuesto(this.prisma, { companyId, puestoId, claves: [guardia.cedula], origen: ctx.origen ?? 'EDITAR_ASIGNAR', userId: ctx.userId });
    const turnosPorReasignar = await this.marcarPorReasignar(companyId, puestoId, [guardia.cedula, ...clavesExtra]);
    return { ...borrada, turnosPorReasignar };
  }

  private limpiarClaves(claves: (string | null | undefined)[]): string[] {
    return [...new Set(claves.map((c) => (c ?? '').trim()).filter(Boolean))];
  }

  /** Cuántos turnos (de trabajo) tiene la persona en el puesto desde hoy, por horario mensual. No cambia nada. */
  async turnosFuturos(companyId: number, puestoId: number, claves: (string | null | undefined)[]): Promise<TurnosFuturos> {
    const lista = this.limpiarClaves(claves);
    if (lista.length === 0) return { total: 0, desde: null, porHorario: [] };
    const filas = await this.prisma.$queryRaw<{ horarioId: number; anio: number; mes: number; turnos: number; desde: string }[]>`
      SELECT c."horarioId", h."anio", h."mes", count(*)::int AS "turnos", to_char(min(c."fecha"), 'YYYY-MM-DD') AS "desde"
        FROM "CPHorarioCelda" c
        JOIN "CPPuestoServicio" ps ON ps."id" = c."puestoId"
        JOIN "CPHorarioMensual" h ON h."id" = c."horarioId" AND h."companyId" = ps."companyId"
        LEFT JOIN "CPCodigoTurno" t ON t."companyId" = ps."companyId" AND t."codigo" = c."codigoTurno"
       WHERE c."puestoId" = ${puestoId} AND ps."companyId" = ${companyId}
         AND c."cedula" = ANY(${lista}::text[]) AND c."fecha" >= ${hoyEcuador()}::date
         AND COALESCE(t."esDescanso", false) = false
       GROUP BY c."horarioId", h."anio", h."mes"
       ORDER BY h."anio", h."mes"`;
    const total = filas.reduce((n, f) => n + f.turnos, 0);
    return { total, desde: filas.length ? filas.map((f) => f.desde).sort()[0] : null, porHorario: filas };
  }

  /** Marca «por reasignar» los turnos de trabajo de la persona en el puesto desde hoy. Devuelve cuántos marcó. */
  async marcarPorReasignar(companyId: number, puestoId: number, claves: (string | null | undefined)[]): Promise<number> {
    const lista = this.limpiarClaves(claves);
    if (lista.length === 0) return 0;
    return this.prisma.$executeRaw`
      UPDATE "CPHorarioCelda" c SET "porReasignar" = true
       WHERE c."puestoId" = ${puestoId}
         AND EXISTS (SELECT 1 FROM "CPPuestoServicio" ps WHERE ps."id" = c."puestoId" AND ps."companyId" = ${companyId})
         AND c."cedula" = ANY(${lista}::text[]) AND c."fecha" >= ${hoyEcuador()}::date
         AND NOT EXISTS (SELECT 1 FROM "CPCodigoTurno" t WHERE t."companyId" = ${companyId} AND t."codigo" = c."codigoTurno" AND t."esDescanso" = true)`;
  }

  /** Quita la marca «por reasignar» de los turnos de la persona en el puesto (vuelve a estar asignada). */
  async limpiarPorReasignar(companyId: number, puestoId: number, claves: (string | null | undefined)[]): Promise<void> {
    const lista = this.limpiarClaves(claves);
    if (lista.length === 0) return;
    await this.prisma.$executeRaw`
      UPDATE "CPHorarioCelda" c SET "porReasignar" = false
       WHERE c."puestoId" = ${puestoId} AND c."porReasignar" = true
         AND EXISTS (SELECT 1 FROM "CPPuestoServicio" ps WHERE ps."id" = c."puestoId" AND ps."companyId" = ${companyId})
         AND c."cedula" = ANY(${lista}::text[])`;
  }

  private async assertContrato(contratoId: number, companyId: number) {
    const contrato = await this.prisma.cPContrato.findFirst({
      where: { id: contratoId, companyId },
    });
    if (!contrato) throw new NotFoundException('Contrato no encontrado');
    return contrato;
  }
}
