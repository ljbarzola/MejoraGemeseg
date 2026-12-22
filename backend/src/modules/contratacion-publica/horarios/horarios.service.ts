import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { PermissionsService } from '../../permissions/permissions.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { CreateHorarioDto } from './dto/create-horario.dto';
import { UpsertCeldaDto } from './dto/upsert-celda.dto';
import { ReemplazarCeldasPuestoDto } from './dto/reemplazar-celdas-puesto.dto';
import { IntercambiarTurnoDto } from './dto/intercambiar-turno.dto';
import { CambiarEstadoHorarioDto } from './dto/cambiar-estado-horario.dto';
import { GenerarPatronDto } from './dto/generar-patron.dto';
import { HorarioPdfData } from './horarios-pdf.service';
import { CPPatronRotacionService } from '../puestos/patron-rotacion.service';
import {
  formatFechaISO,
  formatRangoFechas,
  listaFechasEnRango,
  parseFechaUTC,
} from '../shared/fecha-rango.util';
import { guardiasRequeridosPuesto, horasEnPuesto } from '../shared/horas-turno.util';

/**
 * Flujo Borrador → Enviado → Aprobado/Rechazado. Solo se valida aquí (no a
 * nivel de constraint de BD, ver plan). Rechazado puede volver a Borrador
 * para corregir y reenviar. Aprobado se puede reabrir a Borrador SOLO con un motivo (2026-12-22): sirve para corregir un horario ya
 * aprobado sin crear otro; al reabrirlo vuelve a pedir aprobación.
 */
const TRANSICIONES: Record<string, string[]> = {
  BORRADOR: ['ENVIADO'],
  ENVIADO: ['APROBADO', 'RECHAZADO'],
  RECHAZADO: ['BORRADOR'],
  APROBADO: ['BORRADOR'],
};

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** «Garita: faltan guardias 3 días (5, 6 y 9 de diciembre). Se piden 2 por día.» Con muchos días, nombra los primeros. */
export function resumenHuecos(puesto: string, requerido: number, huecos: { fecha: string; trabajando: number }[]): string {
  // Todos los días, sin cortar en «y N más» (ronda 6): agrupados por cuántos guardias faltan y los días seguidos juntos («del 5 al 9»).
  const info = huecos.map((h) => { const [, m, d] = h.fecha.split('-'); return { d: Number(d), m: Number(m), faltan: Math.max(1, requerido - h.trabajando) }; });
  const meses = [...new Set(info.map((x) => x.m))];
  const etiqueta = (x: { d: number; m: number }) => (meses.length > 1 ? `${x.d} de ${MESES[x.m - 1]}` : String(x.d));
  const juntar = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} y ${xs[xs.length - 1]}` : xs[0]);
  const rango = (xs: typeof info) => {
    const out: string[] = [];
    let i = 0;
    while (i < xs.length) {
      let j = i;
      while (j + 1 < xs.length && xs[j + 1].m === xs[j].m && xs[j + 1].d === xs[j].d + 1) j++;
      if (j - i >= 2) out.push(`del ${etiqueta(xs[i])} al ${etiqueta(xs[j])}`);
      else xs.slice(i, j + 1).forEach((x) => out.push(etiqueta(x)));
      i = j + 1;
    }
    return out;
  };
  const faltas = [...new Set(info.map((x) => x.faltan))].sort((p, q) => q - p);
  const grupos = faltas.map((n) => {
    const dias = info.filter((x) => x.faltan === n);
    const partes = rango(dias);
    const cuando = dias.length === 1 ? `el ${partes[0]}` : partes.length === 1 && partes[0].startsWith('del ') ? partes[0] : `los días ${juntar(partes)}`;
    return `${n === 1 ? 'falta 1 guardia' : `faltan ${n} guardias`} ${cuando}`;
  });
  const mes = meses.length === 1 ? ` de ${MESES[meses[0] - 1]}` : '';
  const nadie = huecos.every((h) => h.trabajando === 0);
  return `${puesto}: faltan guardias ${info.length} ${info.length === 1 ? 'día' : 'días'}: ${grupos.join('; ')}${mes}. Se piden ${requerido} por día${nadie ? ' y esos días no hay nadie' : ''}.`;
}

@Injectable()
export class CPHorariosService implements OnModuleInit {
  private readonly logger = new Logger(CPHorariosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly patronRotacionService: CPPatronRotacionService,
    // Opcionales para que los specs que construyen el servicio a mano sigan valiendo.
    @Optional() private readonly permissions?: PermissionsService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  /**
   * «Enviado por» y «Aprobado por» (2026-12-14): dos columnas aditivas y nullables que NO están en el modelo
   * Prisma (así no se toca schema.prisma ni se rompe una consulta si el deploy se revierte). Se leen y
   * escriben con SQL directo. Un horario aprobado antes de este cambio no las tiene: se muestra sin nombre.
   */
  async onModuleInit() {
    try {
      await this.prisma.$executeRawUnsafe(
        'ALTER TABLE "CPHorarioMensual" ADD COLUMN IF NOT EXISTS "enviadoPorId" INTEGER, ADD COLUMN IF NOT EXISTS "aprobadoPorId" INTEGER, ADD COLUMN IF NOT EXISTS "motivoReapertura" TEXT',
      );
    } catch (err) {
      this.logger.warn(`No se pudieron preparar las columnas de «aprobado por»: ${(err as Error).message}`);
    }
  }

  /** Agrega `enviadoPor` / `aprobadoPor` ({ id, nombre } o null) a cada horario. Nunca rompe la lectura. */
  private async anexarActores<T extends { id: number }>(horarios: T[]): Promise<Array<T & { enviadoPor: { id: number; nombre: string } | null; aprobadoPor: { id: number; nombre: string } | null; motivoReapertura: string | null }>> {
    const vacio = horarios.map((h) => ({ ...h, enviadoPor: null, aprobadoPor: null, motivoReapertura: null as string | null }));
    if (horarios.length === 0) return vacio;
    try {
      const filas = await this.prisma.$queryRaw<Array<{ id: number; enviadoPorId: number | null; aprobadoPorId: number | null; motivoReapertura: string | null }>>`
        SELECT "id", "enviadoPorId", "aprobadoPorId", "motivoReapertura" FROM "CPHorarioMensual" WHERE "id" = ANY(${horarios.map((h) => h.id)}::int[])`;
      const userIds = [...new Set(filas.flatMap((f) => [f.enviadoPorId, f.aprobadoPorId]).filter((x): x is number => x != null))];
      if (userIds.length === 0) return horarios.map((h) => ({ ...h, enviadoPor: null, aprobadoPor: null, motivoReapertura: filas.find((f) => f.id === h.id)?.motivoReapertura ?? null }));
      const users = await this.prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } });
      const nombre = new Map(users.map((u) => [u.id, u.fullName]));
      const porId = new Map(filas.map((f) => [f.id, f]));
      const quien = (uid: number | null | undefined) => (uid != null && nombre.has(uid) ? { id: uid, nombre: nombre.get(uid)! } : null);
      return horarios.map((h) => ({ ...h, enviadoPor: quien(porId.get(h.id)?.enviadoPorId), aprobadoPor: quien(porId.get(h.id)?.aprobadoPorId), motivoReapertura: porId.get(h.id)?.motivoReapertura ?? null }));
    } catch (err) {
      this.logger.warn(`No se pudo leer quién envió o aprobó el horario: ${(err as Error).message}`);
      return vacio;
    }
  }

  /** Horarios de todos los contratos de la empresa, con el número del contrato y su entidad. */
  async findAll(companyId: number) {
    const horarios = await this.prisma.cPHorarioMensual.findMany({
      where: { companyId },
      orderBy: [{ fechaInicio: 'desc' }],
      include: {
        contrato: {
          select: { id: true, numero: true, entidad: { select: { id: true, nombre: true, tipo: true } } },
        },
      },
    });
    return this.anexarActores(horarios);
  }

  async findAllByContrato(contratoId: number, companyId: number) {
    await this.assertContrato(contratoId, companyId);
    const horarios = await this.prisma.cPHorarioMensual.findMany({
      where: { contratoId, companyId },
      orderBy: [{ fechaInicio: 'desc' }],
    });
    return this.anexarActores(horarios);
  }

  async findOne(id: number, companyId: number) {
    const horario = await this.prisma.cPHorarioMensual.findFirst({
      where: { id, companyId },
      include: {
        contrato: { include: { entidad: true } },
        celdas: {
          orderBy: [{ puestoId: 'asc' }, { cedula: 'asc' }, { fecha: 'asc' }],
        },
      },
    });
    if (!horario) throw new NotFoundException('Horario mensual no encontrado');
    // «Por reasignar» (2026-12-14): turnos de quien salió de un puesto desde su ficha. La marca no está en el modelo Prisma
    // (se lee con SQL), así que se agrega a cada celda aquí.
    const marcadas = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "CPHorarioCelda" WHERE "horarioId" = ${id} AND "porReasignar" = true`;
    const ids = new Set(marcadas.map((m) => m.id));
    const conMarca = { ...horario, celdas: horario.celdas.map((c) => ({ ...c, porReasignar: ids.has(c.id) })) };
    return (await this.anexarActores([conMarca]))[0];
  }

  async create(dto: CreateHorarioDto, companyId: number, createdBy: number) {
    await this.assertContrato(dto.contratoId, companyId);

    const fechaInicio = new Date(dto.fechaInicio);
    const fechaFin = new Date(dto.fechaFin);
    if (fechaFin < fechaInicio) {
      throw new BadRequestException(
        'La fecha de fin no puede ser anterior a la fecha de inicio',
      );
    }

    await this.assertSinSolapamiento(dto.contratoId, fechaInicio, fechaFin);

    return this.prisma.cPHorarioMensual.create({
      data: {
        contratoId: dto.contratoId,
        fechaInicio,
        fechaFin,
        anio: fechaInicio.getUTCFullYear(),
        mes: fechaInicio.getUTCMonth() + 1,
        companyId,
        createdBy,
      },
    });
  }

  /**
   * Qué cuelga de un horario antes de eliminarlo: los informes que lo usan (quedarían sin horario) y,
   * solo para avisar, las faltas y bitácoras de ese contrato en esas fechas (no se tocan).
   */
  async relacionados(id: number, companyId: number) {
    const h = await this.assertHorario(id, companyId);
    const [informes, ausencias, bitacoras] = await Promise.all([
      this.prisma.cPInformeMensual.findMany({
        where: { horarioMensualId: id, companyId },
        select: { id: true, anio: true, mes: true, estado: true },
      }),
      this.prisma.cPAusencia.count({
        where: { companyId, contratoId: h.contratoId, fecha: { gte: h.fechaInicio, lte: h.fechaFin }, estado: { not: 'ANULADA' } },
      }),
      this.prisma.cPBitacora.count({
        where: { companyId, contratoId: h.contratoId, fechaDesde: { lte: h.fechaFin }, fechaHasta: { gte: h.fechaInicio } },
      }),
    ]);
    return { estado: h.estado, informes, ausencias, bitacoras };
  }

  /**
   * Un borrador se elimina sin más. Uno que ya pasó de borrador (enviado, aprobado, rechazado) solo con
   * `confirmar` (la pantalla ya mostró lo relacionado y preguntó): sus informes se desvinculan (no se
   * borran) y las faltas y bitácoras del periodo se conservan.
   */
  async remove(id: number, companyId: number, confirmar = false) {
    const horario = await this.assertHorario(id, companyId);
    if (horario.estado !== 'BORRADOR' && !confirmar) {
      throw new BadRequestException(
        'Este horario ya no está en borrador: hay que confirmar la eliminación.',
      );
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.cPInformeMensual.updateMany({
        where: { horarioMensualId: id, companyId },
        data: { horarioMensualId: null },
      });
      return tx.cPHorarioMensual.delete({ where: { id } });
    });
  }

  // ==================== CELDAS ====================

  async upsertCelda(id: number, dto: UpsertCeldaDto, companyId: number) {
    const horario = await this.assertEditable(id, companyId);
    await this.assertPuestoDeContrato(dto.puestoId, horario.contratoId);

    const fecha = new Date(dto.fecha);
    const celda = await this.prisma.cPHorarioCelda.upsert({
      where: {
        horarioId_puestoId_cedula_fecha: {
          horarioId: id,
          puestoId: dto.puestoId,
          cedula: dto.cedula,
          fecha,
        },
      },
      create: {
        horarioId: id,
        puestoId: dto.puestoId,
        cedula: dto.cedula,
        nombreGuardia: dto.nombreGuardia,
        fecha,
        codigoTurno: dto.codigoTurno,
      },
      update: {
        nombreGuardia: dto.nombreGuardia,
        codigoTurno: dto.codigoTurno,
      },
    });
    // Quien edita el turno ya decidió qué pasa con él: deja de estar «por reasignar».
    await this.prisma.$executeRaw`UPDATE "CPHorarioCelda" SET "porReasignar" = false WHERE "id" = ${celda.id} AND "porReasignar" = true`;
    return celda;
  }

  /**
   * Reemplaza de una sola vez todas las celdas de un puesto dentro de este
   * horario — trivial gracias a que la matriz es una tabla de celdas, no N
   * columnas físicas por día (ver plan).
   */
  async reemplazarCeldasPuesto(
    id: number,
    dto: ReemplazarCeldasPuestoDto,
    companyId: number,
  ) {
    const horario = await this.assertEditable(id, companyId);
    await this.assertPuestoDeContrato(dto.puestoId, horario.contratoId);

    return this.prisma.$transaction((tx) =>
      this.replaceCeldasPuestoTx(tx, id, dto.puestoId, dto.celdas),
    );
  }

  /**
   * Calcula el patrón de rotación (misma validación que el preview) y, si es
   * válido, reemplaza las celdas del puesto para este horario y opcionalmente
   * guarda la configuración del patrón para reutilizarla el próximo período.
   */
  async generarPatron(id: number, dto: GenerarPatronDto, companyId: number) {
    const horario = await this.assertEditable(id, companyId);
    await this.assertPuestoDeContrato(dto.puestoId, horario.contratoId);
    await this.patronRotacionService.assertGuardiasDelPuesto(
      dto.puestoId,
      dto.patron.ordenGuardias,
    );

    const inicioHorario = formatFechaISO(parseFechaUTC(horario.fechaInicio));
    const finHorario = formatFechaISO(parseFechaUTC(horario.fechaFin));
    if (dto.hasta && (dto.hasta < inicioHorario || dto.hasta > finHorario)) {
      throw new BadRequestException('La fecha «Llenar hasta» tiene que estar dentro de las fechas del horario.');
    }
    const hasta = dto.hasta ?? finHorario;
    const resultado = this.patronRotacionService.calcular({
      ...dto.patron,
      fechaInicio: inicioHorario,
      fechaFin: hasta,
    });
    if (!resultado.ok) throw new BadRequestException(resultado.error);
    // «El último día termina con»: ese día se quitan los turnos que empiezan después del elegido.
    const quitar = new Set(dto.quitarUltimoDia ?? []);
    const celdas = quitar.size ? resultado.celdas.filter((c) => !(c.fecha === hasta && quitar.has(c.codigoTurno))) : resultado.celdas;

    const guardarPatron = dto.guardarComoPatronDelPuesto ?? true;

    return this.prisma.$transaction(async (tx) => {
      if (guardarPatron) {
        await tx.cPPatronRotacion.upsert({
          where: { puestoId: dto.puestoId },
          create: {
            puestoId: dto.puestoId,
            tramos: dto.patron.tramos as any,
            coberturaSimultanea: dto.patron.coberturaSimultanea,
            ordenGuardias: dto.patron.ordenGuardias as any,
            fechaInicioCiclo: new Date(dto.patron.fechaInicioCiclo),
          },
          update: {
            tramos: dto.patron.tramos as any,
            coberturaSimultanea: dto.patron.coberturaSimultanea,
            ordenGuardias: dto.patron.ordenGuardias as any,
            fechaInicioCiclo: new Date(dto.patron.fechaInicioCiclo),
          },
        });
      }
      // Con «Llenar hasta» antes del fin del horario, los días posteriores del puesto se conservan.
      return this.replaceCeldasPuestoTx(tx, id, dto.puestoId, celdas, hasta < finHorario ? hasta : undefined);
    });
  }

  private async replaceCeldasPuestoTx(
    tx: any,
    horarioId: number,
    puestoId: number,
    celdas: {
      cedula: string;
      nombreGuardia: string;
      fecha: string;
      codigoTurno: string;
    }[],
    hasta?: string,
  ) {
    // La marca «por reasignar» sobrevive al reemplazo (que borra y vuelve a crear las celdas): se guarda por persona y día y se
    // reaplica solo a las celdas que siguen con la misma persona y el mismo día.
    const marcadas = await tx.$queryRaw`
      SELECT "cedula", to_char("fecha", 'YYYY-MM-DD') AS "fecha" FROM "CPHorarioCelda"
       WHERE "horarioId" = ${horarioId} AND "puestoId" = ${puestoId} AND "porReasignar" = true` as { cedula: string; fecha: string }[];
    await tx.cPHorarioCelda.deleteMany({
      where: { horarioId, puestoId, ...(hasta ? { fecha: { lte: new Date(`${hasta}T00:00:00.000Z`) } } : {}) },
    });
    if (celdas.length > 0) {
      await tx.cPHorarioCelda.createMany({
        data: celdas.map((c) => ({
          horarioId,
          puestoId,
          cedula: c.cedula,
          nombreGuardia: c.nombreGuardia,
          fecha: new Date(c.fecha),
          codigoTurno: c.codigoTurno,
        })),
      });
    }
    for (const m of marcadas) {
      await tx.$executeRaw`
        UPDATE "CPHorarioCelda" SET "porReasignar" = true
         WHERE "horarioId" = ${horarioId} AND "puestoId" = ${puestoId} AND "cedula" = ${m.cedula} AND "fecha" = ${m.fecha}::date`;
    }
    const celdasFinal = await tx.cPHorarioCelda.findMany({
      where: { horarioId, puestoId },
    });
    const ids = new Set<string>(marcadas.map((m) => `${m.cedula}|${m.fecha}`));
    return celdasFinal.map((c: { cedula: string; fecha: Date }) => ({ ...c, porReasignar: ids.has(`${c.cedula}|${c.fecha.toISOString().slice(0, 10)}`) }));
  }

  /**
   * Intercambia el código de turno entre dos guardias del mismo puesto en un
   * día puntual — sin flujo de solicitud/aprobación separado ni historial,
   * solo el estado vigente de la matriz (ver plan).
   */
  async intercambiarTurno(
    id: number,
    dto: IntercambiarTurnoDto,
    companyId: number,
  ) {
    const horario = await this.assertEditable(id, companyId);
    await this.assertPuestoDeContrato(dto.puestoId, horario.contratoId);
    const fecha = new Date(dto.fecha);

    const [celdaA, celdaB] = await Promise.all([
      this.prisma.cPHorarioCelda.findFirst({
        where: {
          horarioId: id,
          puestoId: dto.puestoId,
          cedula: dto.cedulaA,
          fecha,
        },
      }),
      this.prisma.cPHorarioCelda.findFirst({
        where: {
          horarioId: id,
          puestoId: dto.puestoId,
          cedula: dto.cedulaB,
          fecha,
        },
      }),
    ]);
    if (!celdaA || !celdaB) {
      throw new NotFoundException(
        'No se encontró el turno de uno de los dos guardias en ese puesto y fecha',
      );
    }

    return this.prisma.$transaction([
      this.prisma.cPHorarioCelda.update({
        where: { id: celdaA.id },
        data: { codigoTurno: celdaB.codigoTurno },
      }),
      this.prisma.cPHorarioCelda.update({
        where: { id: celdaB.id },
        data: { codigoTurno: celdaA.codigoTurno },
      }),
    ]);
  }

  // ==================== FLUJO DE ESTADOS ====================

  async cambiarEstado(
    id: number,
    dto: CambiarEstadoHorarioDto,
    companyId: number,
    actorId?: number,
  ) {
    const horario = await this.assertHorario(id, companyId);
    const permitidas = TRANSICIONES[horario.estado] || [];
    if (!permitidas.includes(dto.estado)) {
      throw new BadRequestException(
        `No se puede pasar de ${horario.estado} a ${dto.estado}`,
      );
    }

    const reabre = horario.estado === 'APROBADO' && dto.estado === 'BORRADOR';
    const motivoReapertura = (dto.motivo ?? '').trim();
    if (reabre && motivoReapertura.length < 3) {
      throw new BadRequestException('Para reabrir un horario aprobado escribe el motivo (por ejemplo: «cambió el guardia del 15 al 20»).');
    }

    if (dto.estado === 'ENVIADO') {
      const errores = await this.validarCoberturaHorario(id, companyId);
      if (errores.length > 0) {
        throw new BadRequestException(
          `No se puede pedir la aprobación: faltan guardias en estos puestos (corrígelo en la tabla y vuelve a pedirla):\n${errores.join('\n')}`,
        );
      }
    }

    const data: any = { estado: dto.estado };
    if (dto.estado === 'ENVIADO') data.enviadoAt = new Date();
    if (dto.estado === 'APROBADO') data.aprobadoAt = new Date();
    if (dto.estado === 'RECHAZADO') {
      data.motivoRechazo = dto.motivoRechazo || null;
    }
    if (dto.estado === 'BORRADOR') {
      data.motivoRechazo = null;
      data.enviadoAt = null;
      data.aprobadoAt = null;
    }

    const actualizado = await this.prisma.cPHorarioMensual.update({ where: { id }, data });
    await this.guardarActor(id, dto.estado, actorId);
    await this.guardarMotivoReapertura(id, reabre ? motivoReapertura : null, dto.estado);
    // «Pedir aprobación» (2026-11-16): avisa por la campana a quien puede escribir en Operaciones.
    if (dto.estado === 'ENVIADO') await this.avisarPedidoAprobacion(id, companyId, actorId);
    return actualizado;
  }

  /** Motivo de la última reapertura de un horario aprobado. Se borra al volver a enviarlo. Si falla, el cambio de estado ya quedó. */
  private async guardarMotivoReapertura(id: number, motivo: string | null, estado: string) {
    try {
      if (motivo) await this.prisma.$executeRaw`UPDATE "CPHorarioMensual" SET "motivoReapertura" = ${motivo} WHERE "id" = ${id}`;
      else if (estado === 'ENVIADO') await this.prisma.$executeRaw`UPDATE "CPHorarioMensual" SET "motivoReapertura" = NULL WHERE "id" = ${id}`;
    } catch (err) {
      this.logger.warn(`No se pudo guardar el motivo de reapertura del horario ${id}: ${(err as Error).message}`);
    }
  }

  /** Guarda quién envió / aprobó (y borra el dato al volver a Borrador). Si falla, el cambio de estado ya quedó. */
  private async guardarActor(id: number, estado: string, actorId?: number) {
    try {
      if (estado === 'ENVIADO') {
        await this.prisma.$executeRaw`UPDATE "CPHorarioMensual" SET "enviadoPorId" = ${actorId ?? null} WHERE "id" = ${id}`;
      } else if (estado === 'APROBADO') {
        await this.prisma.$executeRaw`UPDATE "CPHorarioMensual" SET "aprobadoPorId" = ${actorId ?? null} WHERE "id" = ${id}`;
      } else if (estado === 'BORRADOR') {
        await this.prisma.$executeRaw`UPDATE "CPHorarioMensual" SET "enviadoPorId" = NULL, "aprobadoPorId" = NULL WHERE "id" = ${id}`;
      }
    } catch (err) {
      this.logger.warn(`No se pudo guardar quién cambió el horario ${id} a ${estado}: ${(err as Error).message}`);
    }
  }

  /**
   * Guardias que en este horario aparecen en DOS puestos el mismo día (2026-12-22). Solo avisa, nunca bloquea: puede ser un doble turno real.
   * Si los dos códigos tienen horas y no se pisan (día en un puesto, noche en otro) no cuenta; sin horas se avisa igual («posible»).
   */
  async choques(id: number, companyId: number) {
    await this.assertHorario(id, companyId);
    const filas = await this.prisma.$queryRaw<
      { cedula: string; nombre: string; fecha: string; puestoA: string; puestoB: string; ini1: string | null; fin1: string | null; ini2: string | null; fin2: string | null; turnosA: unknown; turnosB: unknown }[]
    >`
      SELECT a."cedula", a."nombreGuardia" AS "nombre", to_char(a."fecha", 'YYYY-MM-DD') AS "fecha", pa."nombre" AS "puestoA", pb."nombre" AS "puestoB",
             ta."horaInicio" AS "ini1", ta."horaFin" AS "fin1", tb."horaInicio" AS "ini2", tb."horaFin" AS "fin2", pa."turnos" AS "turnosA", pb."turnos" AS "turnosB"
        FROM "CPHorarioCelda" a
        JOIN "CPHorarioMensual" ha ON ha."id" = a."horarioId" AND ha."companyId" = ${companyId}
        JOIN "CPHorarioCelda" b ON b."cedula" = a."cedula" AND b."fecha" = a."fecha" AND b."puestoId" <> a."puestoId"
        JOIN "CPHorarioMensual" hb ON hb."id" = b."horarioId" AND hb."companyId" = ${companyId}
        JOIN "CPPuestoServicio" pa ON pa."id" = a."puestoId"
        JOIN "CPPuestoServicio" pb ON pb."id" = b."puestoId"
        JOIN "CPCodigoTurno" ta ON ta."companyId" = ${companyId} AND ta."codigo" = a."codigoTurno" AND ta."esDescanso" = false
        JOIN "CPCodigoTurno" tb ON tb."companyId" = ${companyId} AND tb."codigo" = b."codigoTurno" AND tb."esDescanso" = false
       WHERE a."horarioId" = ${id}
       ORDER BY a."nombreGuardia", a."fecha"`;
    const min = (h: string) => { const [x, y] = h.split(':').map(Number); return x * 60 + y; };
    const tramo = (i: string, f: string) => { const a = min(i); let b = min(f); if (b <= a) b += 1440; return [a, b] as const; };
    const seCruzan = (f: (typeof filas)[number]) => {
      // Con las horas de cada puesto (un puesto de 8 a 8 da D 08–20), no las del código.
      const h1 = horasEnPuesto({ horaInicio: f.ini1, horaFin: f.fin1 }, f.turnosA);
      const h2 = horasEnPuesto({ horaInicio: f.ini2, horaFin: f.fin2 }, f.turnosB);
      if (!h1.horaInicio || !h1.horaFin || !h2.horaInicio || !h2.horaFin) return true;
      const [a1, b1] = tramo(h1.horaInicio, h1.horaFin);
      const [a2, b2] = tramo(h2.horaInicio, h2.horaFin);
      return a1 < b2 && a2 < b1;
    };
    const porGuardia = new Map<string, { cedula: string; nombre: string; dias: Set<string>; puestos: Set<string>; detalle: Map<string, { fecha: string; puestos: string[] }> }>();
    for (const f of filas.filter(seCruzan)) {
      const g = porGuardia.get(f.cedula) ?? { cedula: f.cedula, nombre: f.nombre, dias: new Set<string>(), puestos: new Set<string>(), detalle: new Map() };
      g.dias.add(f.fecha);
      g.puestos.add(f.puestoA);
      g.puestos.add(f.puestoB);
      // Qué día y entre qué puestos (cada choque sale dos veces, A–B y B–A: se junta por día y pareja).
      const par = [f.puestoA, f.puestoB].sort((x, y) => x.localeCompare(y, 'es'));
      g.detalle.set(`${f.fecha}|${par.join('|')}`, { fecha: f.fecha, puestos: par });
      porGuardia.set(f.cedula, g);
    }
    return [...porGuardia.values()].map((g) => ({ cedula: g.cedula, nombre: g.nombre, dias: g.dias.size, fechas: [...g.dias].sort().slice(0, 6), puestos: [...g.puestos], detalle: [...g.detalle.values()].sort((x, y) => x.fecha.localeCompare(y.fecha)).slice(0, 6) }));
  }

  /** Aviso de que un horario espera aprobación. Si falla, el cambio de estado ya quedó: solo se registra. */
  private async avisarPedidoAprobacion(id: number, companyId: number, actorId?: number) {
    if (!this.permissions || !this.notifications) return;
    try {
      const h = await this.prisma.cPHorarioMensual.findFirst({
        where: { id, companyId },
        select: { fechaInicio: true, fechaFin: true, contrato: { select: { numero: true, entidad: { select: { nombre: true } } } } },
      });
      if (!h) return;
      const destinatarios = (await this.permissions.getCompanyUserIdsWithWriteAccess(companyId, 'OPERACIONES')).filter((u) => u !== actorId);
      const dia = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/');
      const message = `El horario del ${dia(h.fechaInicio)} al ${dia(h.fechaFin)} de ${h.contrato.entidad.nombre} (contrato ${h.contrato.numero}) espera tu aprobación.`;
      for (const userId of destinatarios) {
        await this.notifications.create({ userId, companyId, title: 'Horario por aprobar', message, link: `/operaciones/horarios/${id}` });
      }
    } catch (err) {
      this.logger.warn(`No se pudo avisar del horario ${id} por aprobar: ${(err as Error).message}`);
    }
  }

  /**
   * Por cada puesto con guardiasSimultaneosRequeridos, cuenta cuántas celdas
   * de ese puesto/día tienen un código que NO está marcado como descanso, y
   * lo compara contra el mínimo configurado. Devuelve TODOS los
   * incumplimientos encontrados (no solo el primero), tal como se pidió.
   */
  async validarCoberturaHorario(
    id: number,
    companyId: number,
  ): Promise<string[]> {
    const horario = await this.prisma.cPHorarioMensual.findFirst({
      where: { id, companyId },
    });
    if (!horario) throw new NotFoundException('Horario mensual no encontrado');

    const [puestos, celdas, codigos] = await Promise.all([
      this.prisma.cPPuestoServicio.findMany({
        where: { contratoId: horario.contratoId },
      }),
      this.prisma.cPHorarioCelda.findMany({ where: { horarioId: id } }),
      this.prisma.cPCodigoTurno.findMany({ where: { companyId } }),
    ]);

    const esDescanso = new Map(codigos.map((c) => [c.codigo, c.esDescanso || c.esCustodia]));
    const fechas = listaFechasEnRango(horario.fechaInicio, horario.fechaFin);
    const errores: string[] = [];

    for (const puesto of puestos) {
      const requerido = guardiasRequeridosPuesto(puesto);
      const sinCobertura: { fecha: string; trabajando: number }[] = [];
      const celdasPuesto = celdas.filter((c) => c.puestoId === puesto.id);
      for (const fecha of fechas) {
        const trabajando = celdasPuesto.filter((c) => {
          if (formatFechaISO(parseFechaUTC(c.fecha)) !== fecha) return false;
          return !esDescanso.get(c.codigoTurno);
        }).length;
        if (trabajando < requerido) sinCobertura.push({ fecha, trabajando });
      }
      // Una línea por puesto («Garita: faltan guardias 3 días (5, 6 y 9 de diciembre)»), no una por día.
      if (sinCobertura.length > 0) errores.push(resumenHuecos(puesto.nombre, requerido, sinCobertura));
    }
    return errores;
  }

  // ==================== EXPORTAR PDF / EXCEL ====================

  /**
   * Arma los datos ya agrupados por puesto (guardia -> {fecha: código}) que
   * `CPHorariosPdfService`/`CPHorariosExcelService` necesitan para dibujar la
   * tabla — usa el rango real de fechas del horario, no un mes calendario.
   */
  async getPdfData(id: number, companyId: number): Promise<HorarioPdfData> {
    const horario = await this.prisma.cPHorarioMensual.findFirst({
      where: { id, companyId },
      include: {
        contrato: { include: { entidad: true } },
        celdas: true,
      },
    });
    if (!horario) throw new NotFoundException('Horario mensual no encontrado');

    const puestos = await this.prisma.cPPuestoServicio.findMany({
      where: { contratoId: horario.contratoId },
      orderBy: { nombre: 'asc' },
    });

    const codigos = await this.prisma.cPCodigoTurno.findMany({
      where: { companyId },
    });
    const colorPorCodigo = new Map(codigos.map((c) => [c.codigo, c.color]));

    const fechas = listaFechasEnRango(horario.fechaInicio, horario.fechaFin);

    const puestosPdf = puestos.map((puesto) => {
      const celdasPuesto = horario.celdas.filter(
        (c) => c.puestoId === puesto.id,
      );
      const porGuardia = new Map<
        string,
        { nombreGuardia: string; porFecha: Record<string, string> }
      >();
      for (const celda of celdasPuesto) {
        if (!porGuardia.has(celda.cedula)) {
          porGuardia.set(celda.cedula, {
            nombreGuardia: celda.nombreGuardia,
            porFecha: {},
          });
        }
        const fecha = formatFechaISO(parseFechaUTC(celda.fecha));
        porGuardia.get(celda.cedula)!.porFecha[fecha] = celda.codigoTurno;
      }
      return {
        nombre: puesto.nombre,
        tipoTurno: puesto.tipoTurno,
        filas: Array.from(porGuardia.entries()).map(([cedula, v]) => ({
          cedula,
          nombreGuardia: v.nombreGuardia,
          porFecha: v.porFecha,
        })),
      };
    });

    return {
      contratoNumero: horario.contrato.numero,
      entidadNombre: horario.contrato.entidad.nombre,
      fechaInicio: formatFechaISO(parseFechaUTC(horario.fechaInicio)),
      fechaFin: formatFechaISO(parseFechaUTC(horario.fechaFin)),
      rangoLabel: formatRangoFechas(horario.fechaInicio, horario.fechaFin),
      anio: horario.anio,
      mes: horario.mes,
      estado: horario.estado,
      fechas,
      puestos: puestosPdf,
      colorPorCodigo: Object.fromEntries(colorPorCodigo),
    };
  }

  // ==================== HELPERS ====================

  private async assertContrato(contratoId: number, companyId: number) {
    const contrato = await this.prisma.cPContrato.findFirst({
      where: { id: contratoId, companyId },
    });
    if (!contrato) throw new NotFoundException('Contrato no encontrado');
    return contrato;
  }

  private async assertHorario(id: number, companyId: number) {
    const horario = await this.prisma.cPHorarioMensual.findFirst({
      where: { id, companyId },
    });
    if (!horario) throw new NotFoundException('Horario mensual no encontrado');
    return horario;
  }

  private async assertEditable(id: number, companyId: number) {
    const horario = await this.assertHorario(id, companyId);
    if (horario.estado !== 'BORRADOR') {
      throw new BadRequestException(
        'El horario solo se puede editar en estado Borrador',
      );
    }
    return horario;
  }

  private async assertPuestoDeContrato(puestoId: number, contratoId: number) {
    const puesto = await this.prisma.cPPuestoServicio.findFirst({
      where: { id: puestoId, contratoId },
    });
    if (!puesto) {
      throw new BadRequestException(
        'El puesto no pertenece al contrato de este horario',
      );
    }
    return puesto;
  }

  /**
   * Rechaza si el rango [fechaInicio, fechaFin] se cruza con el de CUALQUIER
   * otro horario existente del mismo contrato, sin importar su estado — un
   * horario cubre todo el contrato para ese período, así que no puede haber
   * dos rangos solapados (ver plan).
   */
  private async assertSinSolapamiento(
    contratoId: number,
    fechaInicio: Date,
    fechaFin: Date,
    excludeId?: number,
  ) {
    const existentes = await this.prisma.cPHorarioMensual.findMany({
      where: { contratoId, ...(excludeId ? { id: { not: excludeId } } : {}) },
    });
    for (const otro of existentes) {
      const seSolapa =
        fechaInicio <= otro.fechaFin && fechaFin >= otro.fechaInicio;
      if (seSolapa) {
        throw new BadRequestException(
          `Este rango se solapa con un horario existente (${formatRangoFechas(otro.fechaInicio, otro.fechaFin)}).`,
        );
      }
    }
  }
}
