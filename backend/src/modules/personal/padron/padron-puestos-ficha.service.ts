import { BadRequestException, ConflictException, ForbiddenException, Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { CPPuestosService, TurnosFuturos } from '../../contratacion-publica/puestos/puestos.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { PermissionsService } from '../../permissions/permissions.service';
import { PadronService } from './padron.service';
import { cargarUbicacionesPuesto, ubicacionesDe, UbicacionPuesto } from './padron-ubicacion.util';
import {
  actualizarFechasHistorial, borrarFilaManual, crearFilaManual, FilaHistorialPuesto, listarHistorialPuestos, obtenerFilaHistorial, OrigenHistorial,
  validarDiaHistorial, validarHastaDesde, validarSinSuperponer,
} from '../../contratacion-publica/puestos/persona-puesto-historial.util';

export interface ActorFicha {
  userId: number;
  companyId: number;
}

/** Módulos desde los que se puede poner o quitar un puesto: el permiso de escritura de ESE módulo (cabecera X-Modulo). */
export type ModuloFicha = 'RRHH' | 'OPERACIONES';

export interface PuestoAsignable {
  entidadId: number;
  entidad: string;
  contratoId: number;
  contrato: string;
  puestoId: number;
  puesto: string;
  tipoTurno: string;
  requeridos: number;
  asignados: number;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/**
 * Poner y quitar puestos desde la ficha de la persona (2026-12-14). Es la misma operación que hace Operaciones en «Editar /
 * asignar guardias» (CPPuestosService.asignarGuardia / removeGuardia: mismas validaciones y mismo guardado en CPPuestoGuardia),
 * vista desde la persona. Al quitar, los turnos de hoy en adelante quedan «por reasignar» (no se borran) y se avisa por la campana
 * a quienes escriben en Operaciones de la empresa.
 */
/**
 * La misma persona puede tener su fila de historial abierta con dos claves (la interna «ID-…» y su cédula): se vería el mismo puesto
 * dos veces con las mismas fechas. Aquí se muestra una sola.
 */
async function listarSinRepetidos(...args: Parameters<typeof listarHistorialPuestos>): Promise<FilaHistorialPuesto[]> {
  const filas = await listarHistorialPuestos(...args);
  const vistas = new Set<string>();
  return filas.filter((f) => {
    const k = [f.puestoId ?? `${f.entidad}|${f.contrato}|${f.puesto}`, f.desde, f.hasta ?? ''].join('#');
    if (vistas.has(k)) return false;
    vistas.add(k);
    return true;
  });
}

@Injectable()
export class PadronPuestosFichaService {
  private readonly logger = new Logger(PadronPuestosFichaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly puestos: CPPuestosService,
    private readonly padron: PadronService,
    private readonly notifications: NotificationsService,
    private readonly permisos: PermissionsService,
  ) {}

  /** Solo RRHH y Operaciones modifican puestos desde la ficha; Custodias y Contratación Pública solo consultan. */
  static moduloDeEscritura(cabecera?: string | string[]): ModuloFicha {
    const m = (Array.isArray(cabecera) ? cabecera[0] : cabecera)?.trim().toUpperCase();
    if (!m || m === 'RRHH') return 'RRHH';
    if (m === 'OPERACIONES') return 'OPERACIONES';
    throw new ForbiddenException('Desde este módulo la ficha es solo de consulta: los puestos se asignan desde RRHH u Operaciones.');
  }

  private falla(err: unknown, que: string): never {
    if (err instanceof BadRequestException || err instanceof ConflictException || err instanceof NotFoundException || err instanceof ForbiddenException) throw err;
    this.logger.error(`${que}: ${(err as Error).message}`, (err as Error).stack);
    throw new InternalServerErrorException(`No se pudo ${que}. Inténtalo de nuevo.`);
  }

  /** Entidades → contratos ACTIVOS → puestos, en plano (la pantalla arma la cascada). Solo de la empresa del usuario. */
  async asignables(companyId: number): Promise<PuestoAsignable[]> {
    try {
      return await this.prisma.$queryRaw<PuestoAsignable[]>`
        SELECT e."id" AS "entidadId", e."nombre" AS "entidad", ct."id" AS "contratoId", ct."numero" AS "contrato",
               ps."id" AS "puestoId", ps."nombre" AS "puesto", ps."tipoTurno", ps."cantidadGuardias"::int AS "requeridos",
               (SELECT count(*)::int FROM "CPPuestoGuardia" pg WHERE pg."puestoId" = ps."id") AS "asignados"
          FROM "CPPuestoServicio" ps
          JOIN "CPContrato" ct ON ct."id" = ps."contratoId" AND ct."companyId" = ps."companyId"
          JOIN "CPEntidadPublica" e ON e."id" = ct."entidadId"
         WHERE ps."companyId" = ${companyId} AND ct."estado" = 'ACTIVO' AND e."archivada" = false
         ORDER BY lower(e."nombre"), ct."numero", lower(ps."nombre")`;
    } catch (err) {
      return this.falla(err, 'cargar los puestos disponibles');
    }
  }

  private async persona(companyId: number, id: number) {
    const p = (
      await this.prisma.$queryRaw<{ id: number; nombre: string; cedula: string | null; claveRrhh: string | null; activo: boolean; fechaIngreso: string | null }[]>`
        SELECT "id", "nombre", "cedula", "claveRrhh", "activo", to_char("fechaIngreso", 'YYYY-MM-DD') AS "fechaIngreso" FROM "OpGuardia" WHERE "id" = ${id} AND "companyId" = ${companyId}`
    )[0];
    if (!p) throw new NotFoundException('No se encontró a esa persona.');
    return p;
  }

  private origenDe(modulo: ModuloFicha): OrigenHistorial {
    return modulo === 'OPERACIONES' ? 'FICHA_OPERACIONES' : 'FICHA_RRHH';
  }

  /** «Historial de puestos» de la ficha: todos los puestos en que estuvo (entidad, contrato, puesto, desde, hasta). Solo lectura. */
  async historial(companyId: number, personaId: number): Promise<FilaHistorialPuesto[]> {
    try {
      const p = await this.persona(companyId, personaId);
      return await listarSinRepetidos(this.prisma, { companyId, personaId: p.id, claves: this.clavesDe(p) });
    } catch (err) {
      return this.falla(err, 'cargar el historial de puestos');
    }
  }

  /** ¿La persona tiene hoy ese puesto asignado? (una fila abierta del historial sin asignación quedó sin cerrar). */
  private async tienePuestoAsignado(companyId: number, claves: string[], puestoId: number | null): Promise<boolean> {
    if (puestoId == null) return false;
    const filas = await this.prisma.$queryRaw<{ n: number }[]>`
      SELECT 1 AS n FROM "CPPuestoGuardia" pg JOIN "CPPuestoServicio" ps ON ps."id" = pg."puestoId"
       WHERE pg."puestoId" = ${puestoId} AND ps."companyId" = ${companyId} AND pg."cedula" = ANY(${claves}::text[]) LIMIT 1`;
    return filas.length > 0;
  }

  /** Cambia el Desde/Hasta de una fila (RRHH y Operaciones con escritura). Corregir el «Desde» deja de marcarlo como aproximado. */
  async editarFila(actor: ActorFicha, personaId: number, filaId: number, b: { desde?: unknown; hasta?: unknown }): Promise<FilaHistorialPuesto[]> {
    try {
      const p = await this.persona(actor.companyId, personaId);
      const claves = this.clavesDe(p);
      const fila = await obtenerFilaHistorial(this.prisma, { companyId: actor.companyId, personaId: p.id, claves, filaId });
      const desde = validarDiaHistorial(b.desde, 'Desde');
      let hasta: string | null = null;
      const sigueAsignado = fila.hasta === null && (await this.tienePuestoAsignado(actor.companyId, claves, fila.puestoId));
      if (fila.hasta === null && sigueAsignado) {
        if (b.hasta !== null && b.hasta !== undefined && b.hasta !== '') {
          throw new BadRequestException('Todavía está en ese puesto: para cerrarlo usa «Quitar» en el bloque «Puestos».');
        }
      } else if (fila.hasta === null && (b.hasta === null || b.hasta === undefined || b.hasta === '')) {
        // La fila quedó abierta pero ya no tiene ese puesto: se puede dejar así o ponerle la fecha en que salió.
      } else {
        if (b.hasta === null || b.hasta === undefined || b.hasta === '') throw new BadRequestException('Un puesto que ya dejó necesita su fecha «Hasta».');
        hasta = validarDiaHistorial(b.hasta, 'Hasta');
        validarHastaDesde(desde, hasta);
      }
      await validarSinSuperponer(this.prisma, {
        companyId: actor.companyId, personaId: p.id, claves, desde, hasta, excluirId: fila.id,
        puesto: { puestoId: fila.puestoId, entidad: fila.entidad, contrato: fila.contrato, puesto: fila.puesto },
      });
      await actualizarFechasHistorial(this.prisma, { companyId: actor.companyId, filaId: fila.id, desde, hasta });
      return await listarSinRepetidos(this.prisma, { companyId: actor.companyId, personaId: p.id, claves });
    } catch (err) {
      return this.falla(err, 'guardar las fechas del historial');
    }
  }

  /** Anota a mano un puesto pasado: del catálogo (`puestoId`) o con entidad y puesto como texto libre. Desde y Hasta son obligatorios. */
  async agregarFila(
    actor: ActorFicha,
    personaId: number,
    b: { puestoId?: unknown; entidad?: unknown; contrato?: unknown; puesto?: unknown; desde?: unknown; hasta?: unknown },
  ): Promise<FilaHistorialPuesto[]> {
    try {
      const p = await this.persona(actor.companyId, personaId);
      const claves = this.clavesDe(p);
      const desde = validarDiaHistorial(b.desde, 'Desde');
      const hasta = validarDiaHistorial(b.hasta, 'Hasta');
      validarHastaDesde(desde, hasta);
      const texto = (v: unknown, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
      let puesto: { puestoId: number | null; entidad: string; contrato: string; puesto: string; contratoId?: number | null; entidadId?: number | null };
      const puestoId = Number(b.puestoId);
      if (b.puestoId !== undefined && b.puestoId !== null && b.puestoId !== '') {
        const c = (
          await this.prisma.$queryRaw<{ entidad: string; entidadId: number; contrato: string; contratoId: number; puesto: string }[]>`
            SELECT e."nombre" AS "entidad", e."id" AS "entidadId", c."numero" AS "contrato", c."id" AS "contratoId", ps."nombre" AS "puesto"
              FROM "CPPuestoServicio" ps JOIN "CPContrato" c ON c."id" = ps."contratoId" JOIN "CPEntidadPublica" e ON e."id" = c."entidadId"
             WHERE ps."id" = ${Number.isInteger(puestoId) ? puestoId : 0} AND ps."companyId" = ${actor.companyId}`
        )[0];
        if (!c) throw new BadRequestException('Ese puesto ya no está en el catálogo. Escribe la entidad y el puesto.');
        puesto = { puestoId, ...c };
      } else {
        const entidad = texto(b.entidad);
        const nombre = texto(b.puesto);
        if (!entidad || !nombre) throw new BadRequestException('Escribe la entidad y el puesto (o elige uno del catálogo).');
        puesto = { puestoId: null, entidad, contrato: texto(b.contrato), puesto: nombre };
      }
      await validarSinSuperponer(this.prisma, { companyId: actor.companyId, personaId: p.id, claves, desde, hasta, puesto });
      await crearFilaManual(this.prisma, {
        companyId: actor.companyId, personaId: p.id, clave: p.claveRrhh ?? p.cedula ?? `ID-P${p.id}`, puesto, desde, hasta, userId: actor.userId,
      });
      return await listarSinRepetidos(this.prisma, { companyId: actor.companyId, personaId: p.id, claves });
    } catch (err) {
      return this.falla(err, 'agregar el puesto al historial');
    }
  }

  /** Borra una fila anotada a mano; las que generó el sistema no se borran. */
  async borrarFila(actor: ActorFicha, personaId: number, filaId: number): Promise<FilaHistorialPuesto[]> {
    try {
      const p = await this.persona(actor.companyId, personaId);
      const claves = this.clavesDe(p);
      const fila = await obtenerFilaHistorial(this.prisma, { companyId: actor.companyId, personaId: p.id, claves, filaId });
      if (fila.origen !== 'MANUAL') throw new BadRequestException('Solo se pueden borrar los puestos anotados a mano. Los que registró el sistema se corrigen con sus fechas.');
      await borrarFilaManual(this.prisma, { companyId: actor.companyId, filaId: fila.id });
      return await listarSinRepetidos(this.prisma, { companyId: actor.companyId, personaId: p.id, claves });
    } catch (err) {
      return this.falla(err, 'borrar el puesto del historial');
    }
  }

  private clavesDe(p: { id: number; cedula: string | null; claveRrhh: string | null }): string[] {
    return [...new Set([p.claveRrhh, p.cedula].filter((c): c is string => !!c))];
  }

  /** La asignación debe ser de esta persona (por cualquiera de sus claves) y de un puesto de la empresa del usuario. */
  private async asignacionDe(companyId: number, p: { id: number; cedula: string | null; claveRrhh: string | null }, asignacionId: number) {
    const claves = this.clavesDe(p);
    const mapa = await cargarUbicacionesPuesto(this.prisma, companyId);
    const u = ubicacionesDe(mapa, claves).find((x) => x.asignacionId === asignacionId);
    if (!u) throw new NotFoundException('Esa persona ya no está en ese puesto.');
    return { u, claves };
  }

  /** Cuántos turnos tiene hoy en adelante en ese puesto: lo que el diálogo de «Quitar» dice antes de confirmar. */
  async avisoQuitar(actor: ActorFicha, personaId: number, asignacionId: number) {
    try {
      const p = await this.persona(actor.companyId, personaId);
      const { u, claves } = await this.asignacionDe(actor.companyId, p, asignacionId);
      const turnos = await this.puestos.turnosFuturos(actor.companyId, u.puestoId, [u.clave, ...claves]);
      return { puesto: u.puesto, entidad: u.entidad, contrato: u.contrato, ...turnos, texto: this.textoTurnos(turnos) };
    } catch (err) {
      return this.falla(err, 'revisar los turnos de la persona');
    }
  }

  /** «Tiene 12 turnos desde el 15/12 en el horario de diciembre de 2026» (varios horarios: separados por coma). */
  private textoTurnos(t: TurnosFuturos): string {
    if (t.total === 0) return '';
    const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
    const partes = t.porHorario.map((h) => `${h.turnos} ${h.turnos === 1 ? 'turno' : 'turnos'} desde el ${ddmm(h.desde)} en el horario de ${MESES[h.mes - 1]} de ${h.anio}`);
    return `Tiene ${partes.join(', ')}`;
  }

  async asignar(actor: ActorFicha, modulo: ModuloFicha, personaId: number, puestoId: number, desde?: string) {
    try {
      const p = await this.persona(actor.companyId, personaId);
      if (!p.activo) throw new BadRequestException('Esa persona ya salió: reactívala antes de asignarle un puesto.');
      const destino = (await this.asignables(actor.companyId)).find((x) => x.puestoId === puestoId);
      if (!destino) throw new BadRequestException('Ese puesto no está disponible: elige un puesto de un contrato activo.');
      const mapa = await cargarUbicacionesPuesto(this.prisma, actor.companyId);
      if (ubicacionesDe(mapa, this.clavesDe(p)).some((x) => x.puestoId === puestoId)) {
        throw new BadRequestException('Esa persona ya está asignada a este puesto.');
      }
      // Quien aún no tiene clave de RRHH la recibe aquí (la misma interna fija que usa el alta), para que el puesto no dependa de la cédula.
      const clave = p.claveRrhh ?? p.cedula ?? `ID-P${p.id}`;
      if (!p.claveRrhh && !p.cedula) {
        await this.prisma.$executeRaw`UPDATE "OpGuardia" SET "claveRrhh" = ${clave} WHERE "id" = ${p.id} AND "companyId" = ${actor.companyId} AND "claveRrhh" IS NULL`;
      }
      // Misma lógica y validaciones que «Editar / asignar guardias» de Operaciones.
      await this.puestos.asignarGuardia(puestoId, { cedula: clave, nombreGuardia: p.nombre }, actor.companyId, { userId: actor.userId, origen: this.origenDe(modulo), desde, fechaIngreso: p.fechaIngreso, personaId: p.id });
      await this.avisar(actor, modulo, {
        asigno: true, nombre: p.nombre, puesto: destino.puesto, entidad: destino.entidad, turnos: 0, link: `/operaciones/contratos/${destino.contratoId}`,
      });
      return this.padron.obtener(actor.companyId, p.id, null);
    } catch (err) {
      return this.falla(err, 'asignar el puesto');
    }
  }

  async quitar(actor: ActorFicha, modulo: ModuloFicha, personaId: number, asignacionId: number, hasta?: string) {
    try {
      const p = await this.persona(actor.companyId, personaId);
      const { u, claves } = await this.asignacionDe(actor.companyId, p, asignacionId);
      const r = await this.puestos.removeGuardia(u.puestoId, asignacionId, actor.companyId, [u.clave, ...claves], { userId: actor.userId, origen: this.origenDe(modulo), hasta });
      const horario = r.turnosPorReasignar > 0 ? (await this.puestos.turnosFuturos(actor.companyId, u.puestoId, [u.clave, ...claves])).porHorario[0] : undefined;
      // `turnosFuturos` ya no cuenta con la persona fuera del puesto? Sí cuenta: las celdas siguen ahí (marcadas), solo cambia la marca.
      await this.avisar(actor, modulo, {
        asigno: false, nombre: p.nombre, puesto: u.puesto, entidad: u.entidad, turnos: r.turnosPorReasignar,
        link: horario ? `/operaciones/horarios/${horario.horarioId}` : `/operaciones/contratos/${u.contratoId}`,
      });
      return { persona: await this.padron.obtener(actor.companyId, p.id, null), turnosPorReasignar: r.turnosPorReasignar };
    } catch (err) {
      return this.falla(err, 'quitar el puesto');
    }
  }

  /**
   * Aviso por la campana a quienes escriben en Operaciones de la empresa. Desde RRHH: «RRHH asignó a X al puesto Y (entidad)».
   * Desde Operaciones dice quién lo hizo, y nunca se le manda a esa misma persona. Si falla, el cambio ya quedó hecho: solo se registra.
   */
  private async avisar(
    actor: ActorFicha,
    modulo: ModuloFicha,
    d: { asigno: boolean; nombre: string; puesto: string; entidad: string; turnos: number; link: string },
  ) {
    try {
      const destinatarios = (await this.permisos.getCompanyUserIdsWithWriteAccess(actor.companyId, 'OPERACIONES')).filter((u) => u !== actor.userId);
      if (destinatarios.length === 0) return;
      let quien = 'RRHH';
      if (modulo === 'OPERACIONES') {
        const u = await this.prisma.user.findFirst({ where: { id: actor.userId, companyId: actor.companyId }, select: { fullName: true } });
        quien = `${u?.fullName ?? 'Alguien de Operaciones'} (Operaciones)`;
      }
      const message = d.asigno
        ? `${quien} asignó a ${d.nombre} al puesto ${d.puesto} (${d.entidad}).`
        : `${quien} quitó a ${d.nombre} del puesto ${d.puesto} (${d.entidad})${d.turnos > 0 ? `; quedan ${d.turnos} ${d.turnos === 1 ? 'turno' : 'turnos'} por reasignar` : ''}.`;
      for (const userId of destinatarios) {
        await this.notifications.create({
          userId,
          companyId: actor.companyId,
          title: d.asigno ? 'Persona asignada a un puesto' : 'Persona quitada de un puesto',
          message,
          link: d.link,
        });
      }
    } catch (err) {
      this.logger.warn(`No se pudo avisar el cambio de puesto de ${d.nombre}: ${(err as Error).message}`);
    }
  }
}

export type { UbicacionPuesto };
