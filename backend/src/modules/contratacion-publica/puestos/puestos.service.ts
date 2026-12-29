import {
  BadRequestException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { InventarioService } from '../../operaciones-inventario/inventario.service';
import { CreatePuestoDto } from './dto/create-puesto.dto';
import { UpdatePuestoDto } from './dto/update-puesto.dto';
import { AsignarGuardiaDto } from './dto/asignar-guardia.dto';
import type { TurnoPuestoDto } from './dto/create-puesto.dto';
import { armarPuestosPorTurno } from '../dashboard/cp-dashboard.util';
import { personasParecidas } from '../shared/personas-parecidas.util';
import { hoyEcuador } from '../../bitacora/bitacora-fecha.util';
import { horasEnPuesto } from '../shared/horas-turno.util';
import {
  abrirHistorialPuesto, cerrarHistorialDePuestos, cerrarHistorialPuesto, OrigenHistorial,
  validarCierre, validarDiaHistorial, validarSinSuperponer,
} from './persona-puesto-historial.util';

/** Quién y desde dónde se asigna o quita a alguien de un puesto (para el historial de puestos de la persona). */
export interface ContextoCambioPuesto {
  userId?: number | null;
  origen?: OrigenHistorial;
  /** Al asignar: desde cuándo estuvo (día pasado o hoy; por defecto hoy). Al quitar no se usa. */
  desde?: string;
  /** Al quitar: hasta cuándo estuvo (día pasado o hoy; por defecto hoy). Al asignar no se usa. */
  hasta?: string;
  /** Al asignar: fecha de ingreso de la persona a la empresa; «desde» no puede ser anterior. */
  fechaIngreso?: string | null;
  /** Id de la persona en el listado (para comparar con sus otros períodos). */
  personaId?: number | null;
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
  // `inventario` es opcional: RRHH instancia este servicio solo para asignar guardias; eliminar puestos corre desde Operaciones.
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly inventario?: InventarioService,
  ) {}

  async findAllByContrato(contratoId: number, companyId: number) {
    await this.assertContrato(contratoId, companyId);
    const puestos = await this.prisma.cPPuestoServicio.findMany({
      where: { contratoId, companyId },
      include: { guardias: true },
      orderBy: { nombre: 'asc' },
    });
    // Última visita de supervisión de cada puesto (la fila del puesto la muestra). Si Supervisión aún no tiene su tabla, no estorba.
    let ultimas = new Map<number, string>();
    if (puestos.length) {
      try {
        const filas = await this.prisma.$queryRaw<{ puestoId: number; ultima: Date }[]>(
          Prisma.sql`SELECT "puestoId", MAX("fecha") AS "ultima" FROM "CPSupervisionVisita"
             WHERE "companyId" = ${companyId} AND "puestoId" IN (${Prisma.join(puestos.map((p) => p.id))}) GROUP BY "puestoId"`,
        );
        ultimas = new Map(filas.map((f) => [f.puestoId, f.ultima.toISOString().slice(0, 10)]));
      } catch {
        ultimas = new Map();
      }
    }
    return puestos.map((p) => ({ ...p, ultimaVisita: ultimas.get(p.id) ?? null }));
  }

  /**
   * En qué puestos está asignado cada guardia (de todos los contratos de la empresa), para avisar al elegirlo: «ya está en el puesto X
   * del contrato Y». Solo contratos activos. `excluirPuestoId`: el puesto que se está editando no cuenta como «otro».
   */
  async guardiasAsignados(companyId: number, excluirPuestoId?: number) {
    const filas = await this.prisma.cPPuestoGuardia.findMany({
      where: { puesto: { companyId, contrato: { estado: 'ACTIVO' } }, ...(excluirPuestoId ? { puestoId: { not: excluirPuestoId } } : {}) },
      select: { cedula: true, puestoId: true, puesto: { select: { nombre: true, contrato: { select: { numero: true } } } } },
    });
    return filas.map((f) => ({ cedula: f.cedula, puestoId: f.puestoId, puesto: f.puesto.nombre, contrato: f.puesto.contrato.numero }));
  }

  /**
   * ¿Los horarios que YA existen cruzan a este guardia entre este puesto y otro? (aviso de «Editar puesto», 2026-12-22). Mira de hoy en
   * adelante, en cualquier horario de la empresa, y solo cuenta días con turno de trabajo en los dos puestos a horas que se pisan.
   * Devuelve máximo 10 días; sin horarios todavía, la lista viene vacía (se avisa que se revisará al armarlos).
   */
  async coincidenciasGuardia(companyId: number, puestoId: number, cedula: string) {
    const puesto = await this.prisma.cPPuestoServicio.findFirst({ where: { id: puestoId, companyId }, select: { id: true } });
    if (!puesto) throw new NotFoundException('Puesto no encontrado');
    const filas = await this.prisma.$queryRaw<
      { fecha: string; puestoB: string; ini1: string | null; fin1: string | null; ini2: string | null; fin2: string | null; turnosA: unknown; turnosB: unknown; hayA: number }[]
    >`
      SELECT to_char(a."fecha", 'YYYY-MM-DD') AS "fecha", pb."nombre" AS "puestoB", ta."horaInicio" AS "ini1", ta."horaFin" AS "fin1",
             tb."horaInicio" AS "ini2", tb."horaFin" AS "fin2", pa."turnos" AS "turnosA", pb."turnos" AS "turnosB", 1 AS "hayA"
        FROM "CPHorarioCelda" a
        JOIN "CPHorarioMensual" ha ON ha."id" = a."horarioId" AND ha."companyId" = ${companyId}
        JOIN "CPHorarioCelda" b ON b."cedula" = a."cedula" AND b."fecha" = a."fecha" AND b."puestoId" <> a."puestoId"
        JOIN "CPHorarioMensual" hb ON hb."id" = b."horarioId" AND hb."companyId" = ${companyId}
        JOIN "CPPuestoServicio" pa ON pa."id" = a."puestoId"
        JOIN "CPPuestoServicio" pb ON pb."id" = b."puestoId" AND pb."companyId" = ${companyId}
        JOIN "CPCodigoTurno" ta ON ta."companyId" = ${companyId} AND ta."codigo" = a."codigoTurno" AND ta."esDescanso" = false AND ta."esCustodia" = false
        JOIN "CPCodigoTurno" tb ON tb."companyId" = ${companyId} AND tb."codigo" = b."codigoTurno" AND tb."esDescanso" = false AND tb."esCustodia" = false
       WHERE a."puestoId" = ${puestoId} AND a."cedula" = ${cedula} AND a."fecha" >= ${new Date(`${hoyEcuador()}T00:00:00.000Z`)}
       ORDER BY a."fecha"`;
    const min = (h: string) => { const [x, y] = h.split(':').map(Number); return x * 60 + y; };
    const tramo = (i: string, f: string) => { const a = min(i); let b = min(f); if (b <= a) b += 1440; return [a, b] as const; };
    const cruzan = (f: (typeof filas)[number]) => {
      const h1 = horasEnPuesto({ horaInicio: f.ini1, horaFin: f.fin1 }, f.turnosA);
      const h2 = horasEnPuesto({ horaInicio: f.ini2, horaFin: f.fin2 }, f.turnosB);
      if (!h1.horaInicio || !h1.horaFin || !h2.horaInicio || !h2.horaFin) return true;
      const [a1, b1] = tramo(h1.horaInicio, h1.horaFin);
      const [a2, b2] = tramo(h2.horaInicio, h2.horaFin);
      return a1 < b2 && a2 < b1;
    };
    const dias = new Map<string, string>();
    for (const f of filas.filter(cruzan)) dias.set(`${f.fecha}|${f.puestoB}`, f.fecha);
    return { coincidencias: [...dias.entries()].slice(0, 10).map(([k, fecha]) => ({ fecha, puesto: k.split('|').slice(1).join('|') })) };
  }

  /**
   * Contratos VIGENTES HOY (activos, de entidades no archivadas, con la fecha de hoy entre su inicio y su fin): cuántos puestos hay de
   * 8, 12 y 24 h y cuántos guardias requieren. Misma regla que «Hoy en los puestos»; los que empiezan más adelante no cuentan y se
   * avisan aparte en `puestosPorIniciar` (revisión 2026-12-22: 107 puestos «activos» frente a 62 hoy).
   */
  async resumenPorTurno(companyId: number) {
    const hoy = new Date(`${hoyEcuador()}T00:00:00.000Z`);
    const base = { companyId, estado: 'ACTIVO', entidad: { archivada: false } } as const;
    const [contratos, porIniciar] = await Promise.all([
      this.prisma.cPContrato.findMany({
        where: { ...base, fechaInicio: { lte: hoy }, fechaFin: { gte: hoy } },
        select: {
          id: true,
          numero: true,
          entidad: { select: { nombre: true } },
          puestos: { select: { id: true, nombre: true, tipoTurno: true, cantidadGuardias: true } },
        },
      }),
      this.prisma.cPPuestoServicio.count({ where: { contrato: { ...base, fechaInicio: { gt: hoy } } } }),
    ]);
    const r = armarPuestosPorTurno(
      contratos.map((c) => ({ id: c.id, puestosDetalle: c.puestos.map((p) => ({ tipoTurno: p.tipoTurno, guardias: p.cantidadGuardias })) })),
    );
    // La lista que hay detrás de cada cifra: una jornada que no sea 8, 12 o 24 h cuenta como «OTRO».
    const conocidos = new Set(r.tipos.map((t) => t.tipoTurno));
    const lista = contratos.flatMap((c) =>
      c.puestos.map((p) => ({
        id: p.id,
        nombre: p.nombre,
        jornada: conocidos.has(p.tipoTurno) ? p.tipoTurno : 'OTRO',
        guardias: p.cantidadGuardias,
        contratoId: c.id,
        contratoNumero: c.numero,
        entidadNombre: c.entidad?.nombre ?? '',
      })),
    );
    return { ...r, lista, contratos: contratos.length, contratosConPuestos: contratos.filter((c) => c.puestos.length > 0).length, puestosPorIniciar: porIniciar };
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

  /**
   * Qué se pierde al eliminar el puesto (2026-12-22): guardias, días de horario con turnos y lo que tiene entregado (armas y equipo,
   * que vuelven al rastrillo). La pantalla lo muestra y pide escribir el nombre. Solo lee.
   */
  async impactoEliminacion(id: number, companyId: number) {
    const puesto = await this.prisma.cPPuestoServicio.findFirst({
      where: { id, companyId },
      select: { id: true, nombre: true, contrato: { select: { numero: true, entidad: { select: { nombre: true } } } } },
    });
    if (!puesto) throw new NotFoundException('Puesto de servicio no encontrado');
    const guardias = await this.prisma.cPPuestoGuardia.count({ where: { puestoId: id } });
    const horario = (
      await this.prisma.$queryRaw<{ dias: number; horarios: number }[]>`
        SELECT count(DISTINCT c."fecha")::int AS "dias", count(DISTINCT c."horarioId")::int AS "horarios"
          FROM "CPHorarioCelda" c
          JOIN "CPPuestoServicio" ps ON ps."id" = c."puestoId"
         WHERE c."puestoId" = ${id} AND ps."companyId" = ${companyId}`
    )[0];
    const entregado = this.inventario
      ? await this.inventario.entregadoEnPuestos(companyId, [{ id: puesto.id, nombre: puesto.nombre }])
      : { armas: [], equipo: [] };
    const diasHorario = horario?.dias ?? 0;
    return {
      id: puesto.id,
      nombre: puesto.nombre,
      // Un puesto sin guardias, sin horario y sin nada entregado se borra sin pedir que se escriba su nombre (2026-12-22).
      vacio: guardias === 0 && diasHorario === 0 && entregado.armas.length === 0 && entregado.equipo.length === 0,
      contratoNumero: puesto.contrato.numero,
      entidad: puesto.contrato.entidad.nombre,
      guardias,
      diasHorario,
      horarios: horario?.horarios ?? 0,
      armas: entregado.armas.map((a) => ({ serie: a.serie, clase: a.clase })),
      equipo: entregado.equipo.map((e) => ({ articulo: e.articulo, variante: e.variante, cantidad: e.cantidad })),
    };
  }

  /**
   * Elimina el puesto. `confirmar` es su nombre escrito por la persona (igual que al eliminar un contrato): sin él, o distinto,
   * no se borra, salvo que el puesto esté vacío (sin guardias, horario ni equipo): ahí basta con confirmar en pantalla. Antes de borrar, sus armas y su equipo vuelven al rastrillo con su movimiento en el historial; lo que no tiene
   * historia (guardias, celdas del horario) se borra en cascada. Si algo no puede volver, no se borra nada.
   */
  async remove(id: number, companyId: number, userId?: number | null, confirmar?: string) {
    const impacto = await this.impactoEliminacion(id, companyId);
    if (!impacto.vacio && (confirmar ?? '').trim().toLowerCase() !== impacto.nombre.trim().toLowerCase()) {
      throw new BadRequestException('Escribe el nombre del puesto para confirmar que quieres eliminarlo.');
    }
    let devuelto = { armas: 0, equipo: 0 };
    if (impacto.armas.length + impacto.equipo.length > 0) {
      if (!this.inventario || !userId) throw new BadRequestException('No se pudo devolver el equipo del puesto al rastrillo. Inténtalo desde Operaciones.');
      const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { fullName: true } });
      devuelto = await this.inventario.devolverTodoDePuesto(
        { userId, companyId, nombre: u?.fullName || 'Operaciones' },
        { id, nombre: impacto.nombre },
      );
    }
    // Sus asignaciones se borran en cascada: el historial de quienes estaban ahí se cierra hoy.
    await cerrarHistorialDePuestos(this.prisma, { companyId, puestoId: id, userId });
    const borrado = await this.prisma.cPPuestoServicio.delete({ where: { id } });
    return { ...borrado, devuelto, guardias: impacto.guardias, diasHorario: impacto.diasHorario };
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
    // Una fecha «Desde» del pasado se revisa ANTES de guardar nada.
    let desde: string | undefined;
    if (ctx.desde) {
      desde = validarDiaHistorial(ctx.desde, 'Desde');
      const ubic = (
        await this.prisma.$queryRaw<{ entidad: string; contrato: string; puesto: string }[]>`
          SELECT e."nombre" AS "entidad", c."numero" AS "contrato", ps."nombre" AS "puesto"
            FROM "CPPuestoServicio" ps JOIN "CPContrato" c ON c."id" = ps."contratoId" JOIN "CPEntidadPublica" e ON e."id" = c."entidadId"
           WHERE ps."id" = ${puestoId} AND ps."companyId" = ${companyId}`
      )[0];
      await validarSinSuperponer(this.prisma, {
        companyId, personaId: ctx.personaId, claves: [cedula], desde, hasta: null,
        puesto: { puestoId, entidad: ubic?.entidad ?? '', contrato: ubic?.contrato ?? '', puesto: ubic?.puesto ?? '' },
      });
    }
    const creada = await this.prisma.cPPuestoGuardia.create({
      data: { puestoId, cedula, nombreGuardia },
    });
    // Si vuelve a un puesto del que lo habían quitado, sus turnos de hoy en adelante dejan de estar «por reasignar».
    await this.limpiarPorReasignar(companyId, puestoId, [cedula]);
    // Historial de puestos de la persona (siempre; la clave es la que quedó guardada en el puesto).
    await abrirHistorialPuesto(this.prisma, { companyId, puestoId, claves: [creada.cedula], origen: ctx.origen ?? 'EDITAR_ASIGNAR', userId: ctx.userId, desde });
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
    // Una fecha «Hasta» del pasado se revisa ANTES de quitar nada.
    let hasta: string | undefined;
    if (ctx.hasta) {
      hasta = validarDiaHistorial(ctx.hasta, 'Hasta');
      await validarCierre(this.prisma, { companyId, puestoId, claves: [guardia.cedula], hasta });
    }
    const borrada = await this.prisma.cPPuestoGuardia.delete({ where: { id: guardiaId } });
    await cerrarHistorialPuesto(this.prisma, { companyId, puestoId, claves: [guardia.cedula], origen: ctx.origen ?? 'EDITAR_ASIGNAR', userId: ctx.userId, hasta });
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
