import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { horasEnPuesto } from '../shared/horas-turno.util';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { PermissionsService } from '../../permissions/permissions.service';
import { AusenciasService } from '../ausencias/ausencias.service';
import type { SugerenciaReemplazo } from '../bitacoras/reemplazo-sugerido.util';
import {
  diasDelRango,
  distanciaMetros,
  estadoDeLlegada,
  hoyEcuador,
  motivoNoPuedeMarcar,
  TOLERANCIA_POR_DEFECTO,
  type EstadoLlegada,
} from './llegadas.util';
import type { ConfigLlegadasDto, MarcarLlegadaDto, UbicacionPuestoDto } from './dto/llegadas.dto';

export interface ActorLlegada {
  userId: number;
  companyId: number;
  nombre: string;
}

/** Un guardia con turno de trabajo un día en un puesto, según el horario. */
export interface TurnoHorario {
  fecha: string;
  puestoId: number;
  puestoNombre: string;
  entidadTipo?: string | null;
  contratoId: number;
  contratoNumero: string;
  entidadNombre: string;
  cedula: string;
  nombre: string;
  codigo: string;
  codigoNombre: string | null;
  horaInicio: string | null;
  horaFin: string | null;
}

export interface FilaLlegada {
  id: number;
  puestoId: number;
  fecha: Date;
  cedula: string;
  marcadaEn: Date;
  latitud: number | null;
  longitud: number | null;
  precisionM: number | null;
  distanciaM: number | null;
  sinUbicacion: boolean;
  motivoSinUbicacion: string | null;
  registradaPorNombre: string;
  salidaEn: Date | null;
}

export interface UbicacionPuesto {
  puestoId: number;
  latitud: number;
  longitud: number;
  radioM: number;
}

const aFecha = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const aISO = (d: Date) => d.toISOString().slice(0, 10);
const clave = (puestoId: number, cedula: string, fecha: string) => `${puestoId}|${cedula}|${fecha}`;
const MAX_DIAS_RESUMEN = 62;
const ESTADOS_AVISO: EstadoLlegada[] = ['SIN_MARCAR', 'NO_LLEGO'];

/** Hora de Ecuador (HH:mm) de un instante. */
export const horaEcuador = (d: Date) => new Date(d.getTime() - 5 * 3600000).toISOString().slice(11, 16);

/** La hora del celular vale si no está más de 5 min en el futuro ni más de 24 h atrás; si no, la del servidor. */
export function horaRazonable(delCelular: Date | null | undefined, servidor = new Date()): Date {
  if (!delCelular || Number.isNaN(delCelular.getTime())) return servidor;
  const dif = delCelular.getTime() - servidor.getTime();
  if (dif > 5 * 60_000 || dif < -24 * 3600_000) return servidor;
  return delCelular;
}

/**
 * «Llegué al puesto»: el guardia marca su llegada desde el celular (ubicación tomada solo en ese toque)
 * y supervisión ve la puntualidad de hoy y por guardia. El turno sale del horario del puesto; el estado
 * se calcula al consultar (llegadas.util.ts). Toda consulta filtra por companyId.
 */
@Injectable()
export class LlegadasService {
  private readonly logger = new Logger(LlegadasService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly permissions: PermissionsService,
    private readonly ausencias: AusenciasService,
  ) {}

  // ------------------------------------------------------------------ configuración

  async tolerancia(companyId: number): Promise<number> {
    const filas = await this.prisma.$queryRaw<{ toleranciaMin: number }[]>`
      SELECT "toleranciaMin" FROM "CPLlegadaConfig" WHERE "companyId" = ${companyId}`;
    return filas[0]?.toleranciaMin ?? TOLERANCIA_POR_DEFECTO;
  }

  async config(companyId: number) {
    return { toleranciaMin: await this.tolerancia(companyId) };
  }

  async guardarConfig(companyId: number, dto: ConfigLlegadasDto) {
    await this.prisma.$executeRaw`
      INSERT INTO "CPLlegadaConfig" ("companyId", "toleranciaMin", "updatedAt")
      VALUES (${companyId}, ${dto.toleranciaMin}, NOW())
      ON CONFLICT ("companyId") DO UPDATE SET "toleranciaMin" = EXCLUDED."toleranciaMin", "updatedAt" = NOW()`;
    return this.config(companyId);
  }

  async ubicaciones(companyId: number, puestoIds: number[]): Promise<Map<number, UbicacionPuesto>> {
    if (puestoIds.length === 0) return new Map();
    const filas = await this.prisma.$queryRaw<UbicacionPuesto[]>`
      SELECT "puestoId", "latitud", "longitud", "radioM" FROM "CPPuestoUbicacion"
      WHERE "companyId" = ${companyId} AND "puestoId" IN (${Prisma.join(puestoIds)})`;
    return new Map(filas.map((u) => [u.puestoId, u]));
  }

  private async puestoDeLaEmpresa(companyId: number, puestoId: number) {
    const p = await this.prisma.cPPuestoServicio.findFirst({ where: { id: puestoId, companyId }, select: { id: true, nombre: true } });
    if (!p) throw new NotFoundException('Puesto no encontrado.');
    return p;
  }

  async ubicacionPuesto(companyId: number, puestoId: number) {
    await this.puestoDeLaEmpresa(companyId, puestoId);
    return (await this.ubicaciones(companyId, [puestoId])).get(puestoId) ?? null;
  }

  async guardarUbicacionPuesto(companyId: number, puestoId: number, dto: UbicacionPuestoDto) {
    await this.puestoDeLaEmpresa(companyId, puestoId);
    const radio = dto.radioM ?? 150;
    await this.prisma.$executeRaw`
      INSERT INTO "CPPuestoUbicacion" ("puestoId", "companyId", "latitud", "longitud", "radioM", "updatedAt")
      VALUES (${puestoId}, ${companyId}, ${dto.latitud}, ${dto.longitud}, ${radio}, NOW())
      ON CONFLICT ("puestoId") DO UPDATE SET "latitud" = EXCLUDED."latitud", "longitud" = EXCLUDED."longitud",
        "radioM" = EXCLUDED."radioM", "updatedAt" = NOW()
      WHERE "CPPuestoUbicacion"."companyId" = ${companyId}`;
    return this.ubicacionPuesto(companyId, puestoId);
  }

  async quitarUbicacionPuesto(companyId: number, puestoId: number) {
    await this.puestoDeLaEmpresa(companyId, puestoId);
    await this.prisma.$executeRaw`DELETE FROM "CPPuestoUbicacion" WHERE "puestoId" = ${puestoId} AND "companyId" = ${companyId}`;
    return { ok: true };
  }

  // ------------------------------------------------------------------ turnos del horario

  /** Puestos con el control de llegada encendido y desde qué día (antes de esa fecha no se juzga). */
  async puestosActivos(companyId: number): Promise<Map<number, string>> {
    const filas = await this.prisma.$queryRaw<{ puestoId: number; activoDesde: Date }[]>`
      SELECT "puestoId", "activoDesde" FROM "CPLlegadaPuesto" WHERE "companyId" = ${companyId}`;
    return new Map(filas.map((f) => [f.puestoId, aISO(f.activoDesde)]));
  }

  async activarControl(companyId: number, puestoId: number, activo: boolean) {
    await this.puestoDeLaEmpresa(companyId, puestoId);
    if (activo) {
      await this.prisma.$executeRaw`
        INSERT INTO "CPLlegadaPuesto" ("puestoId", "companyId", "activoDesde") VALUES (${puestoId}, ${companyId}, ${hoyEcuador()}::date)
        ON CONFLICT ("puestoId") DO NOTHING`;
    } else {
      await this.prisma.$executeRaw`DELETE FROM "CPLlegadaPuesto" WHERE "puestoId" = ${puestoId} AND "companyId" = ${companyId}`;
    }
    return { puestoId, activo };
  }

  /**
   * Turnos de trabajo (no descanso ni custodia) de un rango, según los horarios no rechazados, SOLO de los
   * puestos con el control de llegada encendido y desde el día en que se encendió: así, al activar la
   * función, los puestos que aún no la usan no salen como «No llegó» ni disparan avisos.
   */
  async turnosDelHorario(companyId: number, desde: string, hasta: string, cedula?: string): Promise<TurnoHorario[]> {
    const activos = await this.puestosActivos(companyId);
    if (activos.size === 0) return [];
    const [celdas, codigos] = await Promise.all([
      this.prisma.cPHorarioCelda.findMany({
        where: {
          puestoId: { in: [...activos.keys()] },
          fecha: { gte: aFecha(desde), lte: aFecha(hasta) },
          ...(cedula ? { cedula } : {}),
          horario: { companyId, estado: { not: 'RECHAZADO' }, contrato: { estado: 'ACTIVO' } },
        },
        select: {
          fecha: true,
          cedula: true,
          nombreGuardia: true,
          codigoTurno: true,
          puesto: {
            select: {
              id: true,
              nombre: true,
              turnos: true,
              contrato: { select: { id: true, numero: true, entidad: { select: { nombre: true, tipo: true } } } },
            },
          },
        },
      }),
      this.prisma.cPCodigoTurno.findMany({ where: { companyId } }),
    ]);
    const porCodigo = new Map(codigos.map((c) => [c.codigo, c]));
    const vistos = new Set<string>();
    const out: TurnoHorario[] = [];
    for (const c of celdas) {
      const info = porCodigo.get(c.codigoTurno);
      if (info && (info.esDescanso || info.esCustodia)) continue;
      const fecha = aISO(c.fecha);
      if (fecha < (activos.get(c.puesto.id) ?? '9999-12-31')) continue;
      const k = clave(c.puesto.id, c.cedula, fecha);
      if (vistos.has(k)) continue;
      vistos.add(k);
      out.push({
        fecha,
        puestoId: c.puesto.id,
        puestoNombre: c.puesto.nombre,
        contratoId: c.puesto.contrato.id,
        contratoNumero: c.puesto.contrato.numero,
        entidadNombre: c.puesto.contrato.entidad.nombre,
        entidadTipo: c.puesto.contrato.entidad.tipo,
        cedula: c.cedula,
        nombre: c.nombreGuardia,
        codigo: c.codigoTurno,
        codigoNombre: info?.nombre ?? null,
        // La hora de entrada es del puesto (un puesto de 8 a 8 da día 08–20); sin horas en el puesto, la del código.
        horaInicio: horasEnPuesto(info, c.puesto.turnos).horaInicio,
        horaFin: horasEnPuesto(info, c.puesto.turnos).horaFin,
      });
    }
    return out.sort((a, b) => a.fecha.localeCompare(b.fecha) || (a.horaInicio ?? '').localeCompare(b.horaInicio ?? '') || a.puestoNombre.localeCompare(b.puestoNombre, 'es'));
  }

  async llegadasDe(companyId: number, desde: string, hasta: string, cedula?: string): Promise<Map<string, FilaLlegada>> {
    const filas = await this.prisma.$queryRaw<FilaLlegada[]>`
      SELECT "id", "puestoId", "fecha", "cedula", "marcadaEn", "latitud", "longitud", "precisionM", "distanciaM",
             "sinUbicacion", "motivoSinUbicacion", "registradaPorNombre", "salidaEn"
      FROM "CPLlegada"
      WHERE "companyId" = ${companyId} AND "fecha" BETWEEN ${desde}::date AND ${hasta}::date
        ${cedula ? Prisma.sql`AND "cedula" = ${cedula}` : Prisma.empty}`;
    return new Map(filas.map((f) => [clave(f.puestoId, f.cedula, aISO(f.fecha)), f]));
  }

  async faltasDe(companyId: number, desde: string, hasta: string): Promise<Set<string>> {
    const filas = await this.prisma.cPAusencia.findMany({
      where: { companyId, fecha: { gte: aFecha(desde), lte: aFecha(hasta) }, estado: { not: 'ANULADA' } },
      select: { puestoId: true, cedula: true, fecha: true },
    });
    return new Set(filas.map((f) => clave(f.puestoId, f.cedula, aISO(f.fecha))));
  }

  private vistaLlegada(l: FilaLlegada | undefined, ubic: UbicacionPuesto | undefined) {
    if (!l) return null;
    return {
      id: l.id,
      marcadaEn: l.marcadaEn,
      hora: horaEcuador(l.marcadaEn),
      latitud: l.latitud,
      longitud: l.longitud,
      precisionM: l.precisionM != null ? Math.round(l.precisionM) : null,
      distanciaM: l.distanciaM != null ? Math.round(l.distanciaM) : null,
      /** Dentro del radio del puesto (null si no hay coordenadas del puesto o de la marca). */
      dentroDelRadio: l.distanciaM != null && ubic ? l.distanciaM <= ubic.radioM : null,
      sinUbicacion: l.sinUbicacion,
      motivoSinUbicacion: l.motivoSinUbicacion,
      registradaPorNombre: l.registradaPorNombre,
      salidaEn: l.salidaEn,
      salidaHora: l.salidaEn ? horaEcuador(l.salidaEn) : null,
    };
  }

  // ------------------------------------------------------------------ guardia (app /guardia)

  /**
   * «Llegué al puesto» desde la app del guardia. `marcadaEn` es la hora del celular al tocar el botón (puede llegar
   * tarde si no había señal); si está fuera de lo razonable (más de 5 min en el futuro o más de 24 h atrás) vale la del
   * servidor. La marca se juzga contra el turno del día de esa hora.
   */
  async marcar(actor: ActorLlegada, dto: MarcarLlegadaDto, opts: { marcadaEn?: Date | null; origen?: string } = {}) {
    const recibida = new Date();
    const ahora = horaRazonable(opts.marcadaEn, recibida);
    const hoy = hoyEcuador(ahora);
    const ced = dto.cedula.trim();
    const turno = (await this.turnosDelHorario(actor.companyId, hoy, hoy, ced)).find((t) => t.puestoId === dto.puestoId);
    if (!turno) throw new BadRequestException('No tienes turno hoy en ese puesto según el horario. Avisa a tu supervisor.');
    const motivo = motivoNoPuedeMarcar(hoy, turno.horaInicio, turno.horaFin, ahora);
    if (motivo) throw new BadRequestException(motivo);

    const conUbicacion = dto.latitud != null && dto.longitud != null;
    const ubic = (await this.ubicaciones(actor.companyId, [turno.puestoId])).get(turno.puestoId);
    const distancia = conUbicacion && ubic ? distanciaMetros(dto.latitud!, dto.longitud!, ubic.latitud, ubic.longitud) : null;
    const motivoSin = conUbicacion ? null : (dto.motivoSinUbicacion ?? 'NO_DISPONIBLE');

    const insertadas = await this.prisma.$queryRaw<{ id: number }[]>`
      INSERT INTO "CPLlegada" ("companyId", "puestoId", "fecha", "cedula", "guardiaNombre", "codigoTurno", "horaInicio", "horaFin",
        "marcadaEn", "latitud", "longitud", "precisionM", "distanciaM", "sinUbicacion", "motivoSinUbicacion",
        "registradaPorId", "registradaPorNombre", "origen", "recibidaEn")
      VALUES (${actor.companyId}, ${turno.puestoId}, ${hoy}::date, ${ced}, ${turno.nombre}, ${turno.codigo},
        ${turno.horaInicio}, ${turno.horaFin}, ${ahora}, ${conUbicacion ? dto.latitud! : null}, ${conUbicacion ? dto.longitud! : null},
        ${conUbicacion ? (dto.precisionM ?? null) : null}, ${distancia}, ${!conUbicacion}, ${motivoSin},
        ${actor.userId}, ${actor.nombre}, ${opts.origen ?? 'APP'}, ${recibida})
      ON CONFLICT ("companyId", "puestoId", "cedula", "fecha") DO NOTHING
      RETURNING "id"`;
    if (insertadas.length === 0) throw new ConflictException('Ya registraste tu llegada a este puesto hoy.');

    const tolerancia = await this.tolerancia(actor.companyId);
    const { estado, minutosRespectoEntrada } = estadoDeLlegada({
      fecha: hoy, horaInicio: turno.horaInicio, horaFin: turno.horaFin, marcadaEn: ahora, conFalta: false, toleranciaMin: tolerancia, ahora,
    });
    return {
      id: insertadas[0].id,
      fecha: hoy,
      hora: horaEcuador(ahora),
      estado,
      minutosRespectoEntrada,
      sinUbicacion: !conUbicacion,
      distanciaM: distancia,
      dentroDelRadio: distancia != null && ubic ? distancia <= ubic.radioM : null,
      puestoNombre: turno.puestoNombre,
    };
  }

  /**
   * Salida del turno (app del guardia, al entregar el turno). Cierra la llegada de ese guardia, puesto y día del turno.
   * Si no marcó llegada, se crea la fila igual con la salida (la llegada queda vacía: la oficina lo ve).
   */
  async marcarSalida(
    companyId: number,
    p: { puestoId: number; cedula: string; fechaTurno: string; en: Date; latitud: number | null; longitud: number | null; precisionM: number | null; nombre: string },
  ) {
    const ubic = (await this.ubicaciones(companyId, [p.puestoId])).get(p.puestoId);
    const distancia = p.latitud != null && p.longitud != null && ubic ? distanciaMetros(p.latitud, p.longitud, ubic.latitud, ubic.longitud) : null;
    const filas = await this.prisma.$queryRaw<{ id: number }[]>`
      UPDATE "CPLlegada" SET "salidaEn" = ${p.en}, "salidaLatitud" = ${p.latitud}, "salidaLongitud" = ${p.longitud},
        "salidaPrecisionM" = ${p.precisionM}, "salidaDistanciaM" = ${distancia}
      WHERE "companyId" = ${companyId} AND "puestoId" = ${p.puestoId} AND "cedula" = ${p.cedula} AND "fecha" = ${p.fechaTurno}::date
        AND "salidaEn" IS NULL
      RETURNING "id"`;
    return { actualizada: filas.length > 0, distanciaM: distancia, dentroDelRadio: distancia != null && ubic ? distancia <= ubic.radioM : null };
  }

  // ------------------------------------------------------------------ supervisión

  /** Puntualidad de un día (hoy por defecto): una fila por guardia con turno en cada puesto. */
  async hoy(companyId: number, fecha?: string) {
    const dia = fecha ?? hoyEcuador();
    const ahora = new Date();
    const esHoy = dia === hoyEcuador();
    const [turnos, llegadas, faltas, tolerancia] = await Promise.all([
      this.turnosDelHorario(companyId, dia, dia),
      this.llegadasDe(companyId, dia, dia),
      this.faltasDe(companyId, dia, dia),
      this.tolerancia(companyId),
    ]);
    const ubic = await this.ubicaciones(companyId, [...new Set(turnos.map((t) => t.puestoId))]);

    const filas = await Promise.all(
      turnos.map(async (t) => {
        const k = clave(t.puestoId, t.cedula, t.fecha);
        const l = llegadas.get(k);
        const conFalta = faltas.has(k);
        const { estado, minutosRespectoEntrada } = estadoDeLlegada({
          fecha: t.fecha, horaInicio: t.horaInicio, horaFin: t.horaFin, marcadaEn: l?.marcadaEn ?? null, conFalta, toleranciaMin: tolerancia, ahora,
        });
        // Reemplazo sugerido solo para quien no llegó y aún no tiene la falta registrada (con falta ya se eligió en «No llegó»).
        let sugerencias: SugerenciaReemplazo[] = [];
        if (esHoy && ESTADOS_AVISO.includes(estado) && !conFalta) {
          sugerencias = await this.ausencias.sugerencias(companyId, t.puestoId, t.cedula, t.fecha).catch(() => []);
        }
        return {
          puestoId: t.puestoId,
          puestoNombre: t.puestoNombre,
          contratoNumero: t.contratoNumero,
          entidadNombre: t.entidadNombre,
          cedula: t.cedula,
          guardiaNombre: t.nombre,
          codigo: t.codigo,
          horaInicio: t.horaInicio,
          horaFin: t.horaFin,
          estado,
          minutosRespectoEntrada,
          conFalta,
          puestoConUbicacion: ubic.has(t.puestoId),
          llegada: this.vistaLlegada(l, ubic.get(t.puestoId)),
          sugerencias,
        };
      }),
    );

    // Al consultar hoy también se revisan los avisos (sin scheduler en marcha, la pantalla abierta los dispara).
    if (esHoy) await this.avisarSinMarcar(companyId, filas).catch((err) => this.logger.warn(`Avisos de llegada: ${(err as Error).message}`));

    const cuenta = (e: EstadoLlegada[]) => filas.filter((f) => e.includes(f.estado)).length;
    return {
      fecha: dia,
      toleranciaMin: tolerancia,
      puestosConControl: (await this.puestosActivos(companyId)).size,
      resumen: {
        turnos: filas.length,
        aTiempo: cuenta(['A_TIEMPO', 'LLEGO']),
        tarde: cuenta(['TARDE']),
        sinMarcar: cuenta(['SIN_MARCAR']),
        noLlego: cuenta(['NO_LLEGO']),
        pendientes: cuenta(['PENDIENTE', 'SIN_HORA']),
        sinUbicacion: filas.filter((f) => f.llegada?.sinUbicacion).length,
      },
      filas,
    };
  }

  /**
   * Aviso por la campana a quien escribe en Operaciones cuando un guardia pasa la tolerancia sin marcar.
   * Una sola vez por guardia, puesto y día (CPLlegadaAviso). No envía correo ni WhatsApp.
   */
  private async avisarSinMarcar(
    companyId: number,
    filas: { puestoId: number; puestoNombre: string; entidadNombre: string; cedula: string; guardiaNombre: string; horaInicio: string | null; estado: EstadoLlegada; conFalta: boolean; sugerencias: SugerenciaReemplazo[] }[],
  ) {
    const hoy = hoyEcuador();
    const pendientes = filas.filter((f) => ESTADOS_AVISO.includes(f.estado) && !f.conFalta);
    if (pendientes.length === 0) return 0;
    let destinatarios: number[] | null = null;
    let enviados = 0;
    for (const f of pendientes) {
      const nuevo = await this.prisma.$queryRaw<{ id: number }[]>`
        INSERT INTO "CPLlegadaAviso" ("companyId", "puestoId", "cedula", "fecha") VALUES (${companyId}, ${f.puestoId}, ${f.cedula}, ${hoy}::date)
        ON CONFLICT DO NOTHING RETURNING "id"`;
      if (nuevo.length === 0) continue;
      destinatarios ??= await this.permissions.getCompanyUserIdsWithWriteAccess(companyId, 'OPERACIONES');
      const reemplazo = f.sugerencias.length
        ? ` Libres que podrían cubrir: ${f.sugerencias.slice(0, 3).map((s) => s.nombre).join(', ')}.`
        : ' No hay guardias libres sugeridos en el contrato.';
      const message = `${f.guardiaNombre} no ha marcado su llegada a ${f.puestoNombre} (${f.entidadNombre}); entraba a las ${f.horaInicio ?? '—'}.${reemplazo}`;
      for (const userId of destinatarios) {
        await this.notifications.create({ userId, companyId, title: 'Guardia sin marcar llegada', message, link: '/operaciones' });
      }
      enviados++;
    }
    return enviados;
  }

  /** Para el cron: revisa hoy en todas las empresas con contratos activos. `dryRun` no avisa. */
  async revisarTodas(opts: { dryRun?: boolean } = {}) {
    const hoy = hoyEcuador();
    const empresas = await this.prisma.cPContrato.findMany({
      where: { estado: 'ACTIVO', fechaInicio: { lte: aFecha(hoy) }, fechaFin: { gte: aFecha(hoy) } },
      select: { companyId: true },
      distinct: ['companyId'],
    });
    const salida: { companyId: number; sinMarcar: number }[] = [];
    for (const { companyId } of empresas) {
      try {
        if (opts.dryRun) {
          const r = await this.resumenSinAvisar(companyId);
          salida.push({ companyId, sinMarcar: r });
        } else {
          const r = await this.hoy(companyId);
          salida.push({ companyId, sinMarcar: r.resumen.sinMarcar + r.resumen.noLlego });
        }
      } catch (err) {
        this.logger.warn(`Revisión de llegadas de la empresa ${companyId}: ${(err as Error).message}`);
      }
    }
    return { fecha: hoy, empresas: salida };
  }

  private async resumenSinAvisar(companyId: number) {
    const hoy = hoyEcuador();
    const ahora = new Date();
    const [turnos, llegadas, faltas, tolerancia] = await Promise.all([
      this.turnosDelHorario(companyId, hoy, hoy),
      this.llegadasDe(companyId, hoy, hoy),
      this.faltasDe(companyId, hoy, hoy),
      this.tolerancia(companyId),
    ]);
    return turnos.filter((t) => {
      const k = clave(t.puestoId, t.cedula, t.fecha);
      return ESTADOS_AVISO.includes(estadoDeLlegada({ fecha: t.fecha, horaInicio: t.horaInicio, horaFin: t.horaFin, marcadaEn: llegadas.get(k)?.marcadaEn ?? null, conFalta: faltas.has(k), toleranciaMin: tolerancia, ahora }).estado);
    }).length;
  }

  /** Resumen por guardia en un rango (hasta hoy; máx. 62 días). */
  async resumen(companyId: number, desdeQ?: string, hastaQ?: string, tipo?: string) {
    const hoy = hoyEcuador();
    const hasta = hastaQ && hastaQ < hoy ? hastaQ : hoy;
    const desde = desdeQ ?? diasDelRango(aISO(new Date(aFecha(hasta).getTime() - 6 * 86_400_000)), hasta)[0];
    if (desde > hasta) throw new BadRequestException('La fecha «desde» no puede ser posterior a «hasta».');
    if (diasDelRango(desde, hasta).length > MAX_DIAS_RESUMEN) throw new BadRequestException(`Elige un rango de hasta ${MAX_DIAS_RESUMEN} días.`);
    const ahora = new Date();
    const [todos, llegadas, faltas, tolerancia] = await Promise.all([
      this.turnosDelHorario(companyId, desde, hasta),
      this.llegadasDe(companyId, desde, hasta),
      this.faltasDe(companyId, desde, hasta),
      this.tolerancia(companyId),
    ]);

    const turnos = tipo ? todos.filter((t) => (t.entidadTipo ?? 'PUBLICA') === tipo) : todos;

    interface Acum {
      cedula: string; nombre: string; puestos: Set<string>; turnos: number; aTiempo: number; tarde: number; noLlego: number;
      pendientes: number; sinUbicacion: number; fueraDelRadio: number; minutosTarde: number;
    }
    const ubic = await this.ubicaciones(companyId, [...new Set(turnos.map((t) => t.puestoId))]);
    const porGuardia = new Map<string, Acum>();
    for (const t of turnos) {
      const k = clave(t.puestoId, t.cedula, t.fecha);
      const l = llegadas.get(k);
      const { estado, minutosRespectoEntrada } = estadoDeLlegada({
        fecha: t.fecha, horaInicio: t.horaInicio, horaFin: t.horaFin, marcadaEn: l?.marcadaEn ?? null, conFalta: faltas.has(k), toleranciaMin: tolerancia, ahora,
      });
      const a = porGuardia.get(t.cedula) ?? {
        cedula: t.cedula, nombre: t.nombre, puestos: new Set<string>(), turnos: 0, aTiempo: 0, tarde: 0, noLlego: 0,
        pendientes: 0, sinUbicacion: 0, fueraDelRadio: 0, minutosTarde: 0,
      };
      a.puestos.add(t.puestoNombre);
      a.turnos++;
      if (estado === 'A_TIEMPO' || estado === 'LLEGO') a.aTiempo++;
      else if (estado === 'TARDE') { a.tarde++; a.minutosTarde += Math.max(0, minutosRespectoEntrada ?? 0); }
      else if (estado === 'NO_LLEGO' || estado === 'SIN_MARCAR') a.noLlego++;
      else a.pendientes++;
      if (l?.sinUbicacion) a.sinUbicacion++;
      const u = ubic.get(t.puestoId);
      if (l && l.distanciaM != null && u && l.distanciaM > u.radioM) a.fueraDelRadio++;
      porGuardia.set(t.cedula, a);
    }
    const filas = [...porGuardia.values()].map((a) => {
      const juzgados = a.aTiempo + a.tarde + a.noLlego;
      return {
        cedula: a.cedula,
        guardiaNombre: a.nombre,
        puestos: [...a.puestos].sort((x, y) => x.localeCompare(y, 'es')),
        turnos: a.turnos,
        aTiempo: a.aTiempo,
        tarde: a.tarde,
        noLlego: a.noLlego,
        pendientes: a.pendientes,
        sinUbicacion: a.sinUbicacion,
        fueraDelRadio: a.fueraDelRadio,
        retrasoPromedioMin: a.tarde ? Math.round(a.minutosTarde / a.tarde) : null,
        puntualidad: juzgados ? Math.round((a.aTiempo / juzgados) * 100) : null,
      };
    });
    filas.sort((x, y) => (x.puntualidad ?? 101) - (y.puntualidad ?? 101) || x.guardiaNombre.localeCompare(y.guardiaNombre, 'es'));
    return { desde, hasta, toleranciaMin: tolerancia, filas };
  }

  /** Puestos de la empresa con su ubicación (para la pestaña de configuración del tablero). */
  async puestosConUbicacion(companyId: number) {
    const puestos = await this.prisma.cPPuestoServicio.findMany({
      where: { companyId, contrato: { estado: 'ACTIVO' } },
      select: { id: true, nombre: true, contrato: { select: { numero: true, entidad: { select: { nombre: true } } } } },
      orderBy: { nombre: 'asc' },
    });
    const [ubic, activos] = await Promise.all([this.ubicaciones(companyId, puestos.map((p) => p.id)), this.puestosActivos(companyId)]);
    return puestos.map((p) => ({
      puestoId: p.id,
      puestoNombre: p.nombre,
      contratoNumero: p.contrato.numero,
      entidadNombre: p.contrato.entidad.nombre,
      ubicacion: ubic.get(p.id) ?? null,
      controlActivoDesde: activos.get(p.id) ?? null,
    }));
  }
}

