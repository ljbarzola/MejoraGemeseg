import {
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import * as path from 'path';
import { PrismaService } from '../../../prisma/prisma.service';
import { InventarioService } from '../../operaciones-inventario/inventario.service';
import { claveAdjunto } from '../contratos/contratos.service';
import { cerrarHistorialDePuestos } from '../puestos/persona-puesto-historial.util';

/**
 * «Eliminar entidad» (2026-12-16): borra la entidad EN SU TOTALIDAD (contratos, puestos, horarios, bitácoras, entregas, avisos…)
 * en UNA sola transacción, hijo → padre. Reglas que NO se negocian:
 *  - Los guardias (OpGuardia) NUNCA se borran: solo se borran sus asignaciones a los puestos de esta entidad.
 *  - El inventario NO es de Contratación Pública: armas y equipo entregados en esos puestos no bloquean ni se borran; quedan
 *    desvinculados del puesto (puestoId = NULL, con el nombre del puesto como texto) y Inventario los sigue mostrando.
 *  - Drive no se toca: la carpeta y sus archivos quedan donde están; solo dejan de estar enlazados.
 *  - Lo que es historial de otras áreas se conserva (movimientos de inventario, historial laboral de las personas,
 *    la entidad de RRHH, los históricos mensuales de la empresa, el registro de los agentes).
 * Muchas tablas hijas se crean al arrancar y NO tienen clave foránea (solo guardan el id del puesto o del contrato), por eso se
 * borran una por una aquí; la lista sale de revisar todas las columnas puestoId/contratoId/entidadId del esquema.
 */

export interface ImpactoEntidad {
  entidad: { id: number; nombre: string; archivada: boolean; tieneCarpetaDrive: boolean };
  contratos: { total: number; numeros: string[]; mas: number };
  puestos: number;
  /** Personas asignadas a esos puestos: NO se borran, solo quedan sin puesto. */
  guardias: { total: number; nombres: string[]; mas: number };
  horarios: number;
  celdas: number;
  informes: number;
  adendas: number;
  adjuntos: number;
  /** Datos de la orden de compra (CPContratoEconomia). */
  ordenes: number;
  bitacoras: number;
  solicitudes: number;
  documentos: number;
  /** Documentos entregados como archivo en Drive: el archivo NO se borra. */
  documentosEnDrive: number;
  ausencias: number;
  marcaciones: number;
  supervision: { cronogramas: number; visitas: number; asignaciones: number };
  appGuardia: { registros: number; alertas: number; consignas: number; dispositivos: number; puntosRonda: number };
  avisos: number;
  /** Lo que queda como historial de otras áreas (no se borra). */
  conservado: { historialLaboral: number; movimientosInventario: number; rrhhEnlazada: boolean };
  /** Armas y equipo entregados en esos puestos: solo se informa; siguen en Inventario sin puesto. */
  inventario: { armas: number; equipo: number };
  /** Documentos de «Documentos» que aplican a esta entidad: NO se borran, quedan sin entidad (con el nombre como texto). */
  documentosDeEmpresa: number;
}

interface Alcance {
  entidad: { id: number; nombre: string; archivada: boolean; driveFolderId: string | null };
  companyId: number;
  contratos: { id: number; numero: string }[];
  contratoIds: number[];
  puestos: { id: number; nombre: string }[];
  puestoIds: number[];
  horarioIds: number[];
  bitacoraIds: number[];
  solicitudIds: number[];
  entregaIds: number[];
}

type Cuenta = { n: number }[];
const num = (r: Cuenta) => Number(r[0]?.n ?? 0);
const hasta5 = <T>(l: T[]) => ({ lista: l.slice(0, 5), mas: Math.max(0, l.length - 5) });

@Injectable()
export class EntidadEliminacionService {
  private readonly logger = new Logger(EntidadEliminacionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly inventario: InventarioService,
  ) {}

  // ------------------------------------------------------------------ alcance

  private async alcance(id: number, companyId: number): Promise<Alcance> {
    const entidad = await this.prisma.cPEntidadPublica.findFirst({
      where: { id, companyId },
      select: { id: true, nombre: true, archivada: true, driveFolderId: true },
    });
    if (!entidad) throw new NotFoundException('Entidad pública no encontrada');
    const contratos = await this.prisma.cPContrato.findMany({
      where: { entidadId: id, companyId },
      select: { id: true, numero: true },
      orderBy: { numero: 'asc' },
    });
    const contratoIds = contratos.map((c) => c.id);
    const puestos = await this.prisma.cPPuestoServicio.findMany({
      where: { companyId, contratoId: { in: contratoIds } },
      select: { id: true, nombre: true },
    });
    const puestoIds = puestos.map((p) => p.id);
    const ids = async (q: Promise<{ id: number }[]>) => (await q).map((r) => r.id);
    const horarioIds = await ids(
      this.prisma.$queryRaw`SELECT "id" FROM "CPHorarioMensual" WHERE "companyId" = ${companyId} AND "contratoId" = ANY(${contratoIds}::int[])`,
    );
    const bitacoraIds = await ids(
      this.prisma.$queryRaw`SELECT "id" FROM "CPBitacora" WHERE "companyId" = ${companyId}
        AND ("entidadId" = ${id} OR "contratoId" = ANY(${contratoIds}::int[]) OR "puestoId" = ANY(${puestoIds}::int[]))`,
    );
    const solicitudIds = await ids(
      this.prisma.$queryRaw`SELECT "id" FROM "CPSolicitudMensual" WHERE "companyId" = ${companyId} AND "entidadId" = ${id}`,
    );
    const entregaIds = await ids(
      this.prisma.$queryRaw`SELECT "id" FROM "CPEntregaDocumento" WHERE "solicitudId" = ANY(${solicitudIds}::int[])`,
    );
    return { entidad, companyId, contratos, contratoIds, puestos, puestoIds, horarioIds, bitacoraIds, solicitudIds, entregaIds };
  }

  /** Expresiones regulares (solo con números) de las rutas guardadas en avisos y notificaciones que apuntan a esta entidad. */
  private patronesDeRutas(a: Alcance) {
    const fin = '([?/#]|$)';
    const lista = (ids: number[]) => ids.join('|');
    const partes = [`^/contratacion-publica/entidades/${a.entidad.id}${fin}`];
    if (a.contratoIds.length) partes.push(`^/(operaciones|contratacion-publica)/contratos/(${lista(a.contratoIds)})${fin}`);
    if (a.horarioIds.length) partes.push(`^/operaciones/horarios/(${lista(a.horarioIds)})${fin}`);
    if (a.bitacoraIds.length) partes.push(`^/operaciones/bitacoras/(${lista(a.bitacoraIds)})${fin}`);
    return partes.join('|');
  }

  /** Avisos de «Datos pendientes» (destino o clave = contrato) y notificaciones con enlace a la entidad, sus contratos, horarios o bitácoras. */
  private async contarAvisos(a: Alcance): Promise<number> {
    const patron = this.patronesDeRutas(a);
    const claves = a.contratoIds.map(String);
    const pendientes = num(
      await this.prisma.$queryRaw<Cuenta>`SELECT count(*)::int AS n FROM "DatoPendiente" WHERE "companyId" = ${a.companyId}
        AND ("destino" ~ ${patron} OR ("tipo" IN ('PUESTOS_POR_REVISAR', 'ORDEN_REPETIDA', 'ORDEN_SIN_FECHAS') AND "clave" = ANY(${claves}::text[])))`,
    );
    const notifs = num(
      await this.prisma.$queryRaw<Cuenta>`SELECT count(*)::int AS n FROM "Notification" WHERE "companyId" = ${a.companyId} AND "link" ~ ${patron}`,
    );
    return pendientes + notifs;
  }

  /** La entidad de RRHH enlazada (puede no existir la columna en una base muy vieja: se trata como «no hay»). */
  private async rrhhEnlazada(a: Alcance): Promise<number> {
    try {
      return num(
        await this.prisma.$queryRaw<Cuenta>`SELECT count(*)::int AS n FROM "Entidad" WHERE "companyId" = ${a.companyId} AND "cpEntidadId" = ${a.entidad.id}`,
      );
    } catch (err) {
      this.logger.warn(`No se pudo revisar la entidad enlazada de RRHH: ${(err as Error).message}`);
      return 0;
    }
  }

  // ------------------------------------------------------------------ impacto

  /** Todo lo que se llevaría la eliminación, con cifras, para el diálogo de confirmación. No cambia nada. */
  async impacto(id: number, companyId: number): Promise<ImpactoEntidad> {
    try {
      return await this.calcularImpacto(id, companyId);
    } catch (err) {
      if (err instanceof NotFoundException) throw err;
      this.logger.error(`No se pudo calcular el impacto de eliminar la entidad ${id}: ${(err as Error).message}`, (err as Error).stack);
      throw new InternalServerErrorException('No se pudo revisar qué contiene la entidad. Inténtalo de nuevo.');
    }
  }

  private async calcularImpacto(id: number, companyId: number): Promise<ImpactoEntidad> {
    const a = await this.alcance(id, companyId);
    const c = a.contratoIds;
    const p = a.puestoIds;
    const q = this.prisma;

    const guardiasFilas = await q.$queryRaw<{ cedula: string; nombre: string }[]>`
      SELECT DISTINCT ON ("cedula") "cedula", "nombreGuardia" AS "nombre" FROM "CPPuestoGuardia" WHERE "puestoId" = ANY(${p}::int[])`;
    const guardias = guardiasFilas.map((g) => g.nombre).sort((x, y) => x.localeCompare(y, 'es'));

    const [adendas, adjuntos, ordenes, horarios, celdas, informes, bitacoras, documentos, documentosEnDrive] = await Promise.all([
      q.cPContratoAdenda.count({ where: { contratoId: { in: c } } }),
      q.cPContratoAdjunto.count({ where: { contratoId: { in: c } } }),
      q.$queryRaw<Cuenta>`SELECT count(*)::int AS n FROM "CPContratoEconomia" WHERE "contratoId" = ANY(${c}::int[])`.then(num),
      Promise.resolve(a.horarioIds.length),
      q.$queryRaw<Cuenta>`SELECT count(*)::int AS n FROM "CPHorarioCelda" WHERE "horarioId" = ANY(${a.horarioIds}::int[]) OR "puestoId" = ANY(${p}::int[])`.then(num),
      q.cPInformeMensual.count({ where: { contratoId: { in: c } } }),
      Promise.resolve(a.bitacoraIds.length),
      Promise.resolve(a.entregaIds.length),
      q.$queryRaw<Cuenta>`SELECT count(*)::int AS n FROM "CPEntregaDocumento" WHERE "solicitudId" = ANY(${a.solicitudIds}::int[]) AND "origen" = 'ARCHIVO'`.then(num),
    ]);

    const [ausencias, marcaciones, cronogramas, visitas, asignaciones] = await Promise.all([
      q.$queryRaw<Cuenta>`SELECT count(*)::int AS n FROM "CPAusencia" WHERE "companyId" = ${companyId} AND ("puestoId" = ANY(${p}::int[]) OR "contratoId" = ANY(${c}::int[]))`.then(num),
      q.$queryRaw<Cuenta>`SELECT count(*)::int AS n FROM "CPLlegada" WHERE "companyId" = ${companyId} AND "puestoId" = ANY(${p}::int[])`.then(num),
      q.$queryRaw<Cuenta>`SELECT count(*)::int AS n FROM "CPSupervisionCronograma" WHERE "companyId" = ${companyId} AND "contratoId" = ANY(${c}::int[])`.then(num),
      q.$queryRaw<Cuenta>`SELECT count(*)::int AS n FROM "CPSupervisionVisita" WHERE "companyId" = ${companyId} AND ("contratoId" = ANY(${c}::int[]) OR "puestoId" = ANY(${p}::int[]))`.then(num),
      q.$queryRaw<Cuenta>`SELECT count(*)::int AS n FROM "CPSupervisorPuesto" WHERE "companyId" = ${companyId} AND "puestoId" = ANY(${p}::int[])`.then(num),
    ]);

    const [registros, alertas, consignas, dispositivos, puntosRonda] = await Promise.all([
      q.$queryRaw<Cuenta>`SELECT count(*)::int AS n FROM "GuardiaRegistro" WHERE "companyId" = ${companyId} AND "puestoId" = ANY(${p}::int[])`.then(num),
      q.$queryRaw<Cuenta>`SELECT count(*)::int AS n FROM "GuardiaAlerta" WHERE "companyId" = ${companyId} AND "puestoId" = ANY(${p}::int[])`.then(num),
      q.$queryRaw<Cuenta>`SELECT count(*)::int AS n FROM "GuardiaConsigna" WHERE "companyId" = ${companyId} AND "puestoId" = ANY(${p}::int[])`.then(num),
      q.$queryRaw<Cuenta>`SELECT count(*)::int AS n FROM "GuardiaDispositivo" WHERE "companyId" = ${companyId} AND "puestoId" = ANY(${p}::int[])`.then(num),
      q.$queryRaw<Cuenta>`SELECT count(*)::int AS n FROM "GuardiaPuntoRonda" WHERE "companyId" = ${companyId} AND "puestoId" = ANY(${p}::int[])`.then(num),
    ]);

    const historialLaboral = num(
      await q.$queryRaw<Cuenta>`SELECT count(*)::int AS n FROM "PersonaPuestoHistorial" WHERE "companyId" = ${companyId}
        AND ("entidadId" = ${id} OR "contratoId" = ANY(${c}::int[]) OR "puestoId" = ANY(${p}::int[]))`,
    );
    const movimientosInventario = num(
      await q.$queryRaw<Cuenta>`SELECT count(*)::int AS n FROM "InvMovimiento" WHERE "companyId" = ${companyId} AND "puestoId" = ANY(${p}::int[])`,
    );

    const entregado = await this.inventario.entregadoEnPuestos(companyId, a.puestos);
    const unidades = entregado.equipo.reduce((x, e) => x + e.cantidad, 0);

    const documentosDeEmpresa = num(
      await q.$queryRaw<Cuenta>`SELECT CASE WHEN to_regclass('"DocDocumento"') IS NULL THEN 0
        ELSE (SELECT count(*)::int FROM "DocDocumento" WHERE "companyId" = ${companyId} AND "entidadId" = ${id}) END AS n`,
    );

    const nums = hasta5(a.contratos.map((x) => x.numero));
    const nom = hasta5(guardias);
    return {
      entidad: { id: a.entidad.id, nombre: a.entidad.nombre, archivada: a.entidad.archivada, tieneCarpetaDrive: !!a.entidad.driveFolderId },
      contratos: { total: a.contratos.length, numeros: nums.lista, mas: nums.mas },
      puestos: a.puestos.length,
      guardias: { total: guardias.length, nombres: nom.lista, mas: nom.mas },
      horarios,
      celdas,
      informes,
      adendas,
      adjuntos,
      ordenes,
      bitacoras,
      solicitudes: a.solicitudIds.length,
      documentos,
      documentosEnDrive,
      ausencias,
      marcaciones,
      supervision: { cronogramas, visitas, asignaciones },
      appGuardia: { registros, alertas, consignas, dispositivos, puntosRonda },
      avisos: await this.contarAvisos(a),
      conservado: { historialLaboral, movimientosInventario, rrhhEnlazada: (await this.rrhhEnlazada(a)) > 0 },
      inventario: { armas: entregado.armas.length, equipo: unidades },
      documentosDeEmpresa,
    };
  }

  // ----------------------------------------------------------------- eliminar

  /**
   * Borra la entidad y todo lo que depende de ella (la confirmación la pide la pantalla). Todo o nada: si algo falla, la
   * transacción se deshace y no cambia nada. Deja constancia en el registro del servidor (quién y qué).
   */
  async eliminar(id: number, companyId: number, actor: { userId?: number; email?: string }) {
    const a = await this.alcance(id, companyId);
    const antes = await this.calcularImpacto(id, companyId);
    const rrhh = (await this.rrhhEnlazada(a)) > 0;
    const claves = await this.clavesDeArchivos(a);

    let borrados: Record<string, number>;
    try {
      borrados = await this.prisma.$transaction((tx) => this.borrarTodo(tx, a, rrhh, actor.userId ?? null), {
        timeout: 120_000,
        maxWait: 10_000,
      });
    } catch (err) {
      this.logger.error(
        `No se pudo eliminar la entidad ${id} («${a.entidad.nombre}», empresa ${companyId}, usuario ${actor.userId ?? '?'}): ${(err as Error).message}`,
        (err as Error).stack,
      );
      throw new InternalServerErrorException('No se pudo eliminar la entidad. No se borró nada; inténtalo de nuevo.');
    }

    // Constancia de quién borró qué (no hay tabla de auditoría: queda en el registro del servidor).
    this.logger.warn(
      `ENTIDAD ELIMINADA ${JSON.stringify({
        entidadId: id,
        nombre: a.entidad.nombre,
        companyId,
        usuarioId: actor.userId ?? null,
        usuario: actor.email ?? null,
        driveFolderId: a.entidad.driveFolderId,
        guardiasSinPuesto: antes.guardias.total,
        borrados,
      })}`,
    );

    // Los archivos guardados en nuestra base (StoredFile) de lo borrado se limpian aparte: si falla no deshace nada.
    try {
      if (claves.length) await this.prisma.storedFile.deleteMany({ where: { key: { in: claves } } });
    } catch (err) {
      this.logger.warn(`No se pudieron limpiar ${claves.length} archivo(s) guardados de la entidad ${id}: ${(err as Error).message}`);
    }
    return { ok: true, nombre: a.entidad.nombre, guardiasSinPuesto: antes.guardias.total };
  }

  /** Claves de StoredFile de lo que se va a borrar (adjuntos de contratos, hojas de bitácora, fotos de supervisión y de la app del guardia). */
  private async clavesDeArchivos(a: Alcance): Promise<string[]> {
    const q = this.prisma;
    const claves: string[] = [];
    const adjuntos = await q.cPContratoAdjunto.findMany({ where: { contratoId: { in: a.contratoIds } }, select: { filePath: true } });
    for (const x of adjuntos) claves.push(claveAdjunto(a.companyId, path.basename(x.filePath)));
    const filas = await q.$queryRaw<{ k: string | null }[]>`
      SELECT "archivoKey" AS k FROM "CPBitacora" WHERE "id" = ANY(${a.bitacoraIds}::int[])
      UNION ALL SELECT "fotoKey" FROM "CPSupervisionVisita" WHERE "companyId" = ${a.companyId} AND ("contratoId" = ANY(${a.contratoIds}::int[]) OR "puestoId" = ANY(${a.puestoIds}::int[]))
      UNION ALL SELECT "fotoKey" FROM "GuardiaRegistro" WHERE "companyId" = ${a.companyId} AND "puestoId" = ANY(${a.puestoIds}::int[])`;
    for (const f of filas) if (f.k) claves.push(f.k);
    return [...new Set(claves)];
  }

  /** Los borrados, hijo → padre, con el cliente de la transacción. Devuelve cuántas filas se llevó cada tabla. */
  private async borrarTodo(
    tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0],
    a: Alcance,
    rrhhEnlazada: boolean,
    userId: number | null,
  ): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    const c = a.contratoIds;
    const p = a.puestoIds;
    const co = a.companyId;
    const anota = (tabla: string, n: number) => {
      if (n) out[tabla] = (out[tabla] ?? 0) + n;
    };

    // 1) Historial laboral de las personas: NO se borra; las filas abiertas de estos contratos se cierran hoy (como al borrar un puesto).
    for (const contratoId of c) await cerrarHistorialDePuestos(tx, { companyId: co, contratoId, userId });

    // 1a) Documentos de la empresa (permisos, pólizas…): NO se borran; los de esta entidad se desenlazan (guardan su nombre como texto).
    const hayDocumentos = (await tx.$queryRaw<{ existe: boolean }[]>`SELECT to_regclass('"DocDocumento"') IS NOT NULL AS existe`)[0]?.existe;
    if (hayDocumentos) {
      anota('DocDocumento(desenlazados)', await tx.$executeRaw`UPDATE "DocDocumento" SET "entidadId" = NULL, "updatedAt" = now()
        WHERE "companyId" = ${co} AND "entidadId" = ${a.entidad.id}`);
    }

    // 1b) Inventario: NO se borra. Las armas y los movimientos de estos puestos pasan a «sin puesto» (puestoId NULL) y conservan el
    // nombre del puesto como texto, que es como Inventario ya muestra lo que no está atado a un puesto de la aplicación.
    anota('InvArma(desvinculadas)', await tx.$executeRaw`UPDATE "InvArma" a SET "puestoNombre" = COALESCE(a."puestoNombre", ps."nombre"), "puestoId" = NULL
      FROM "CPPuestoServicio" ps WHERE a."companyId" = ${co} AND a."puestoId" = ps."id" AND ps."id" = ANY(${p}::int[])`);
    anota('InvMovimiento(desvinculados)', await tx.$executeRaw`UPDATE "InvMovimiento" m SET "puestoNombre" = COALESCE(m."puestoNombre", ps."nombre"), "puestoId" = NULL
      FROM "CPPuestoServicio" ps WHERE m."companyId" = ${co} AND m."puestoId" = ps."id" AND ps."id" = ANY(${p}::int[])`);

    // 2) App del guardia por puesto (sin claves foráneas).
    anota('GuardiaConsignaLectura', await tx.$executeRaw`DELETE FROM "GuardiaConsignaLectura" WHERE "companyId" = ${co}
      AND "consignaId" IN (SELECT "id" FROM "GuardiaConsigna" WHERE "companyId" = ${co} AND "puestoId" = ANY(${p}::int[]))`);
    anota('GuardiaConsigna', await tx.$executeRaw`DELETE FROM "GuardiaConsigna" WHERE "companyId" = ${co} AND "puestoId" = ANY(${p}::int[])`);
    anota('GuardiaAlerta', await tx.$executeRaw`DELETE FROM "GuardiaAlerta" WHERE "companyId" = ${co} AND "puestoId" = ANY(${p}::int[])`);
    anota('GuardiaItemPropuesto', await tx.$executeRaw`DELETE FROM "GuardiaItemPropuesto" WHERE "companyId" = ${co} AND "puestoId" = ANY(${p}::int[])`);
    anota('GuardiaRegistro', await tx.$executeRaw`DELETE FROM "GuardiaRegistro" WHERE "companyId" = ${co} AND "puestoId" = ANY(${p}::int[])`);
    anota('GuardiaSesion', await tx.$executeRaw`DELETE FROM "GuardiaSesion" WHERE "companyId" = ${co}
      AND "dispositivoId" IN (SELECT "id" FROM "GuardiaDispositivo" WHERE "companyId" = ${co} AND "puestoId" = ANY(${p}::int[]))`);
    anota('GuardiaDispositivoCodigo', await tx.$executeRaw`DELETE FROM "GuardiaDispositivoCodigo" WHERE "companyId" = ${co}
      AND ("puestoId" = ANY(${p}::int[]) OR "dispositivoId" IN (SELECT "id" FROM "GuardiaDispositivo" WHERE "companyId" = ${co} AND "puestoId" = ANY(${p}::int[])))`);
    anota('GuardiaDispositivo', await tx.$executeRaw`DELETE FROM "GuardiaDispositivo" WHERE "companyId" = ${co} AND "puestoId" = ANY(${p}::int[])`);
    anota('GuardiaPuntoRonda', await tx.$executeRaw`DELETE FROM "GuardiaPuntoRonda" WHERE "companyId" = ${co} AND "puestoId" = ANY(${p}::int[])`);
    anota('GuardiaPuestoConfig', await tx.$executeRaw`DELETE FROM "GuardiaPuestoConfig" WHERE "companyId" = ${co} AND "puestoId" = ANY(${p}::int[])`);

    // 3) Supervisión: visitas (con su ubicación), puntos de cronogramas (y su plan por día en cascada), cronogramas, asignaciones y ubicaciones.
    anota('CPSupervisionVisitaGeo', await tx.$executeRaw`DELETE FROM "CPSupervisionVisitaGeo" WHERE "visitaId" IN
      (SELECT "id" FROM "CPSupervisionVisita" WHERE "companyId" = ${co} AND ("contratoId" = ANY(${c}::int[]) OR "puestoId" = ANY(${p}::int[])))`);
    anota('CPSupervisionVisita', await tx.$executeRaw`DELETE FROM "CPSupervisionVisita" WHERE "companyId" = ${co}
      AND ("contratoId" = ANY(${c}::int[]) OR "puestoId" = ANY(${p}::int[]))`);
    anota('CPSupervisionPunto', await tx.$executeRaw`DELETE FROM "CPSupervisionPunto" WHERE "puestoId" = ANY(${p}::int[])
      OR "cronogramaId" IN (SELECT "id" FROM "CPSupervisionCronograma" WHERE "companyId" = ${co} AND "contratoId" = ANY(${c}::int[]))`);
    anota('CPSupervisionCronograma', await tx.$executeRaw`DELETE FROM "CPSupervisionCronograma" WHERE "companyId" = ${co} AND "contratoId" = ANY(${c}::int[])`);
    anota('CPSupervisorPuesto', await tx.$executeRaw`DELETE FROM "CPSupervisorPuesto" WHERE "companyId" = ${co} AND "puestoId" = ANY(${p}::int[])`);
    anota('CPSupervisorPuestoTexto', await tx.$executeRaw`DELETE FROM "CPSupervisorPuestoTexto" WHERE "companyId" = ${co} AND "puestoId" = ANY(${p}::int[])`);
    // Dotación del contrato: las filas son lo que exigía el contrato, se van con él. Primero se suelta el arma (sigue en Inventario,
    // como en 1b) y solo se borran filas sin arma. El historial (InvDotacionEvento) se conserva.
    await tx.$executeRaw`UPDATE "InvDotacion" SET "armaId" = NULL, "updatedAt" = now()
      WHERE "companyId" = ${co} AND "contratoId" = ANY(${c}::int[]) AND "armaId" IS NOT NULL`;
    anota('InvDotacion', await tx.$executeRaw`DELETE FROM "InvDotacion" WHERE "companyId" = ${co} AND "contratoId" = ANY(${c}::int[]) AND "armaId" IS NULL`);
    anota('CPSupervisionPuestoUbicacion', await tx.$executeRaw`DELETE FROM "CPSupervisionPuestoUbicacion" WHERE "companyId" = ${co} AND "puestoId" = ANY(${p}::int[])`);
    anota('CPPuestoUbicacion', await tx.$executeRaw`DELETE FROM "CPPuestoUbicacion" WHERE "companyId" = ${co} AND "puestoId" = ANY(${p}::int[])`);

    // 4) Llegadas y ausencias.
    anota('CPLlegadaAviso', await tx.$executeRaw`DELETE FROM "CPLlegadaAviso" WHERE "companyId" = ${co} AND "puestoId" = ANY(${p}::int[])`);
    anota('CPLlegada', await tx.$executeRaw`DELETE FROM "CPLlegada" WHERE "companyId" = ${co} AND "puestoId" = ANY(${p}::int[])`);
    anota('CPLlegadaPuesto', await tx.$executeRaw`DELETE FROM "CPLlegadaPuesto" WHERE "companyId" = ${co} AND "puestoId" = ANY(${p}::int[])`);
    anota('CPAusencia', await tx.$executeRaw`DELETE FROM "CPAusencia" WHERE "companyId" = ${co} AND ("puestoId" = ANY(${p}::int[]) OR "contratoId" = ANY(${c}::int[]))`);

    // 5) Bitácoras (registros, novedades, hallazgos y dotación caen con ellas).
    anota('CPPuestoDotacion', await tx.$executeRaw`DELETE FROM "CPPuestoDotacion" WHERE "companyId" = ${co}
      AND ("puestoId" = ANY(${p}::int[]) OR "bitacoraId" = ANY(${a.bitacoraIds}::int[]))`);
    anota('CPBitacoraDotacion', await tx.$executeRaw`DELETE FROM "CPBitacoraDotacion" WHERE "bitacoraId" = ANY(${a.bitacoraIds}::int[])`);
    anota('CPBitacoraHallazgo', await tx.$executeRaw`DELETE FROM "CPBitacoraHallazgo" WHERE "bitacoraId" = ANY(${a.bitacoraIds}::int[])`);
    anota('CPBitacoraNovedad', await tx.$executeRaw`DELETE FROM "CPBitacoraNovedad" WHERE "bitacoraId" = ANY(${a.bitacoraIds}::int[])`);
    anota('CPBitacoraRegistro', await tx.$executeRaw`DELETE FROM "CPBitacoraRegistro" WHERE "bitacoraId" = ANY(${a.bitacoraIds}::int[])`);
    anota('CPBitacora', await tx.$executeRaw`DELETE FROM "CPBitacora" WHERE "id" = ANY(${a.bitacoraIds}::int[])`);

    // 6) Entregas de documentos (solicitudes mensuales): revisión de la IA, responsables, historial, documentos y solicitudes.
    anota('CPEntregaRevisionIA', await tx.$executeRaw`DELETE FROM "CPEntregaRevisionIA" WHERE "entregaId" = ANY(${a.entregaIds}::int[])`);
    anota('CPEntregaResponsable', await tx.cPEntregaResponsable.deleteMany({ where: { entregaId: { in: a.entregaIds } } }).then((r) => r.count));
    anota('CPEntregaHistorial', await tx.cPEntregaHistorial.deleteMany({ where: { entregaId: { in: a.entregaIds } } }).then((r) => r.count));
    anota('CPEntregaDocumento', await tx.cPEntregaDocumento.deleteMany({ where: { solicitudId: { in: a.solicitudIds } } }).then((r) => r.count));
    anota('CPSolicitudMensual', await tx.cPSolicitudMensual.deleteMany({ where: { entidadId: a.entidad.id, companyId: co } }).then((r) => r.count));

    // 7) Contratos, de lo más chico a lo más grande.
    anota('CPHorarioCelda', await tx.cPHorarioCelda.deleteMany({ where: { OR: [{ horarioId: { in: a.horarioIds } }, { puestoId: { in: p } }] } }).then((r) => r.count));
    anota('CPInformeMensual', await tx.cPInformeMensual.deleteMany({ where: { contratoId: { in: c } } }).then((r) => r.count));
    anota('CPHorarioMensual', await tx.cPHorarioMensual.deleteMany({ where: { id: { in: a.horarioIds } } }).then((r) => r.count));
    anota('CPPatronRotacion', await tx.cPPatronRotacion.deleteMany({ where: { puestoId: { in: p } } }).then((r) => r.count));
    anota('CPPuestoGuardia', await tx.cPPuestoGuardia.deleteMany({ where: { puestoId: { in: p } } }).then((r) => r.count));
    anota('CPPuestoServicio', await tx.cPPuestoServicio.deleteMany({ where: { id: { in: p } } }).then((r) => r.count));
    anota('CPContratoEconomia', await tx.$executeRaw`DELETE FROM "CPContratoEconomia" WHERE "contratoId" = ANY(${c}::int[])`);
    anota('CPContratoAdjunto', await tx.cPContratoAdjunto.deleteMany({ where: { contratoId: { in: c } } }).then((r) => r.count));
    anota('CPContratoAdenda', await tx.cPContratoAdenda.deleteMany({ where: { contratoId: { in: c } } }).then((r) => r.count));
    // Una renovación de otra entidad que apunte a un contrato de ésta se queda sin «origen» (la clave foránea es SET NULL).
    anota('CPContrato', await tx.cPContrato.deleteMany({ where: { id: { in: c } } }).then((r) => r.count));

    // 8) Avisos y notificaciones que apuntaban a estas pantallas (el enlace quedaría roto).
    const patron = this.patronesDeRutas(a);
    const claves = c.map(String);
    anota('DatoPendiente', await tx.$executeRaw`DELETE FROM "DatoPendiente" WHERE "companyId" = ${co}
      AND ("destino" ~ ${patron} OR ("tipo" IN ('PUESTOS_POR_REVISAR', 'ORDEN_REPETIDA', 'ORDEN_SIN_FECHAS') AND "clave" = ANY(${claves}::text[])))`);
    anota('Notification', await tx.$executeRaw`DELETE FROM "Notification" WHERE "companyId" = ${co} AND "link" ~ ${patron}`);

    // 9) La entidad de RRHH (requisitos y asignaciones de guardias) NO se borra: queda «sin enlazar», como ya prevé RRHH.
    if (rrhhEnlazada) {
      anota('Entidad(RRHH) desenlazada', await tx.$executeRaw`UPDATE "Entidad" SET "cpEntidadId" = NULL, "updatedAt" = now()
        WHERE "companyId" = ${co} AND "cpEntidadId" = ${a.entidad.id}`);
    }

    // 10) Por fin, la entidad (su carpeta de Drive no se toca).
    anota('CPEntidadPublica', await tx.cPEntidadPublica.deleteMany({ where: { id: a.entidad.id, companyId: co } }).then((r) => r.count));
    return out;
  }
}
