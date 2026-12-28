import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { provinciaDeNombreEntidad } from '../../personal/utils/entidad-folder-format.util';
import { coordenadasValidas, hoyEcuador } from './supervision.util';

export const SIN_PROVINCIA = 'Sin provincia';
/** Un puesto tiene como máximo dos supervisores, los dos iguales (sin titular ni suplente). */
export const MAX_SUPERVISORES = 2;
const esTipo = (t: string | null | undefined): 'PUBLICA' | 'PRIVADA' => (t === 'PRIVADA' ? 'PRIVADA' : 'PUBLICA');

export interface PuestoFijo {
  puestoId: number;
  puesto: string;
  contratoId: number;
  contrato: string;
  entidadId: number;
  entidad: string;
  tipo: 'PUBLICA' | 'PRIVADA';
  provincia: string;
  conUbicacion: boolean;
  asignados: { guardiaId: number; nombre: string }[];
  /** Nombres que vienen del Excel y todavía no se enlazan a ninguna persona. */
  sinEnlazar: string[];
}

export interface SupervisorPadron {
  id: number;
  nombre: string;
  cedula: string | null;
  provincia: string | null;
  ciudad: string | null;
  userId: number | null;
  usuarioNombre: string | null;
  /** false = un guardia elegido como supervisor de algún puesto (no tiene el cargo). */
  esSupervisor: boolean;
  puestos: { puestoId: number; tipo: 'PUBLICA' | 'PRIVADA'; provincia: string }[];
}

/**
 * Supervisores del padrón y su asignación fija de puestos. Un puesto tiene 1 o 2 supervisores, iguales. Se eligen de la
 * lista del padrón: primero las personas con cargo «Supervisor» y también cualquier guardia activo. «Supervisor» = quien tiene
 * el cargo o algún puesto a su nombre. Aquí solo se guarda lo que la ficha no tiene (zona, usuario de la app) y los puestos fijos.
 *
 * `supervisoresYPuestos` es la lectura que usa también el «Factor de supervisores» del Resumen.
 */
@Injectable()
export class SupervisoresService {
  constructor(private readonly prisma: PrismaService) {}

  // ------------------------------------------------------------------ lectura base

  /** Todo el personal de seguridad activo: de aquí se elige quién supervisa un puesto. Los de cargo «Supervisor», primero. */
  private async filasPersonas(companyId: number) {
    return this.prisma.$queryRaw<
      {
        id: number;
        nombre: string;
        cedula: string | null;
        claveRrhh: string | null;
        provinciaPadron: string | null;
        provinciaPerfil: string | null;
        ciudad: string | null;
        userId: number | null;
        usuario: string | null;
        esSupervisor: boolean;
        conPuestos: boolean;
      }[]
    >`
      SELECT g."id", g."nombre", g."cedula", g."claveRrhh", g."provincia" AS "provinciaPadron",
             p."provincia" AS "provinciaPerfil", p."ciudad", p."userId", u."fullName" AS usuario,
             COALESCE(g."cargo" ILIKE 'supervisor%', false) AS "esSupervisor",
             EXISTS (SELECT 1 FROM "CPSupervisorPuesto" sp JOIN "CPPuestoServicio" ps ON ps."id" = sp."puestoId"
                      WHERE sp."opGuardiaId" = g."id") AS "conPuestos"
        FROM "OpGuardia" g
        LEFT JOIN "CPSupervisorPerfil" p ON p."opGuardiaId" = g."id"
        LEFT JOIN "User" u ON u."id" = p."userId"
       WHERE g."companyId" = ${companyId} AND g."activo" = true AND g."areaOrg" = 'SEGURIDAD'
       ORDER BY COALESCE(g."cargo" ILIKE 'supervisor%', false) DESC, g."nombre"`;
  }

  /** Los que cuentan como supervisores: con el cargo o con algún puesto a su nombre. */
  private async filasSupervisores(companyId: number) {
    return (await this.filasPersonas(companyId)).filter((f) => f.esSupervisor || f.conPuestos).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  /** La lista para el selector de supervisores (supervisores primero, después los guardias). */
  async personas(companyId: number) {
    return (await this.filasPersonas(companyId)).map((f) => ({
      id: f.id,
      nombre: f.nombre,
      cedula: f.cedula,
      provincia: f.provinciaPerfil?.trim() || f.provinciaPadron?.trim() || null,
      userId: f.userId,
      esSupervisor: f.esSupervisor,
    }));
  }

  /** Todos los puestos de contratos activos (entidades no archivadas) con quién los atiende de forma fija. */
  async puestos(companyId: number): Promise<PuestoFijo[]> {
    const [puestos, asignaciones, supervisores, textos] = await Promise.all([
      this.prisma.$queryRaw<
        { puestoId: number; puesto: string; contratoId: number; contrato: string; entidadId: number; entidad: string; provincia: string | null; tipo: string | null; conUbicacion: boolean }[]
      >`
        SELECT ps."id" AS "puestoId", ps."nombre" AS puesto, ct."id" AS "contratoId", ct."numero" AS contrato,
               e."id" AS "entidadId", e."nombre" AS entidad, e."provincia", e."tipo", (ub."puestoId" IS NOT NULL) AS "conUbicacion"
          FROM "CPPuestoServicio" ps
          JOIN "CPContrato" ct ON ct."id" = ps."contratoId"
          JOIN "CPEntidadPublica" e ON e."id" = ct."entidadId"
          LEFT JOIN "CPSupervisionPuestoUbicacion" ub ON ub."puestoId" = ps."id"
         WHERE ps."companyId" = ${companyId} AND ct."estado" = 'ACTIVO' AND e."archivada" = false
           -- Solo contratos vigentes hoy (la misma regla de «Hoy» y del Dashboard): los que empiezan en 2027 no cuentan todavía.
           AND (NOW() AT TIME ZONE 'America/Guayaquil')::date BETWEEN ct."fechaInicio" AND ct."fechaFin"
         ORDER BY e."nombre", ct."numero", ps."nombre"`,
      this.prisma.$queryRaw<{ puestoId: number; opGuardiaId: number }[]>`
        SELECT "puestoId", "opGuardiaId" FROM "CPSupervisorPuesto" WHERE "companyId" = ${companyId} ORDER BY "id" ASC`,
      this.filasSupervisores(companyId),
      this.prisma.$queryRaw<{ puestoId: number; nombre: string }[]>`
        SELECT "puestoId", "nombre" FROM "CPSupervisorPuestoTexto" WHERE "companyId" = ${companyId} ORDER BY "nombre"`,
    ]);
    const nombres = new Map(supervisores.map((s) => [s.id, s.nombre]));
    return puestos.map((p) => ({
      puestoId: p.puestoId,
      puesto: p.puesto,
      contratoId: p.contratoId,
      contrato: p.contrato,
      entidadId: p.entidadId,
      entidad: p.entidad,
      tipo: esTipo(p.tipo),
      provincia: p.provincia?.trim() || provinciaDeNombreEntidad(p.entidad) || SIN_PROVINCIA,
      conUbicacion: !!p.conUbicacion,
      sinEnlazar: textos.filter((t) => t.puestoId === p.puestoId).map((t) => t.nombre),
      // Solo cuentan las personas activas del padrón (si alguien se fue, su puesto vuelve a «sin supervisor»).
      asignados: asignaciones
        .filter((a) => a.puestoId === p.puestoId && nombres.has(a.opGuardiaId))
        .map((a) => ({ guardiaId: a.opGuardiaId, nombre: nombres.get(a.opGuardiaId)! })),
    }));
  }

  /**
   * «Supervisores y sus puestos»: lo que lee el Factor de supervisores del Resumen. Cada supervisor del padrón con su
   * zona y sus puestos fijos y, aparte, los puestos que ningún supervisor atiende.
   */
  async supervisoresYPuestos(companyId: number): Promise<{ supervisores: SupervisorPadron[]; puestosSinSupervisor: PuestoFijo[] }> {
    const [filas, puestos] = await Promise.all([this.filasSupervisores(companyId), this.puestos(companyId)]);
    const supervisores: SupervisorPadron[] = filas.map((f) => ({
      id: f.id,
      nombre: f.nombre,
      cedula: f.cedula,
      provincia: f.provinciaPerfil?.trim() || f.provinciaPadron?.trim() || null,
      ciudad: f.ciudad?.trim() || null,
      userId: f.userId,
      usuarioNombre: f.usuario,
      esSupervisor: f.esSupervisor,
      puestos: puestos.flatMap((p) =>
        p.asignados.filter((a) => a.guardiaId === f.id).map(() => ({ puestoId: p.puestoId, tipo: p.tipo, provincia: p.provincia })),
      ),
    }));
    return { supervisores, puestosSinSupervisor: puestos.filter((p) => p.asignados.length === 0) };
  }

  /** La lista de la pestaña «Supervisores». */
  async listar(companyId: number) {
    const { supervisores, puestosSinSupervisor } = await this.supervisoresYPuestos(companyId);
    const cedulas = supervisores.map((s) => s.cedula).filter((c): c is string => !!c);
    const hoy = hoyEcuador();
    const enHorario = cedulas.length
      ? await this.prisma.$queryRaw<{ cedula: string; turnos: number }[]>`
          SELECT c."cedula", COUNT(*)::int AS turnos
            FROM "CPHorarioCelda" c
            JOIN "CPHorarioMensual" h ON h."id" = c."horarioId"
            JOIN "CPCodigoTurno" ct ON ct."companyId" = h."companyId" AND ct."codigo" = c."codigoTurno" AND ct."esDescanso" = false
           WHERE h."companyId" = ${companyId} AND h."estado" <> 'RECHAZADO' AND c."cedula" = ANY(${cedulas})
             AND c."fecha" >= (${hoy}::date - 15) AND c."fecha" <= (${hoy}::date + 31)
           GROUP BY c."cedula"`
      : [];
    const turnos = new Map(enHorario.map((e) => [e.cedula, e.turnos]));
    return {
      supervisores: supervisores.map((s) => ({
        id: s.id,
        nombre: s.nombre,
        cedula: s.cedula,
        provincia: s.provincia,
        ciudad: s.ciudad,
        userId: s.userId,
        usuarioNombre: s.usuarioNombre,
        tieneUsuario: !!s.userId,
        puestos: s.puestos.length,
        esSupervisor: s.esSupervisor,
        publicos: s.puestos.filter((p) => p.tipo === 'PUBLICA').length,
        privados: s.puestos.filter((p) => p.tipo === 'PRIVADA').length,
        turnosEnHorarios: s.cedula ? (turnos.get(s.cedula) ?? 0) : 0,
      }))
        // Primero quienes atienden puestos (más puestos arriba); los que no tienen ninguno, al final.
        .sort((a, b) => b.puestos - a.puestos || a.nombre.localeCompare(b.nombre)),
      puestosSinSupervisor: puestosSinSupervisor.length,
    };
  }

  /** El supervisor de la persona que entró a la app (si su usuario está enlazado a una ficha del padrón). */
  async deUsuario(companyId: number, userId: number): Promise<{ id: number; nombre: string } | null> {
    const f = await this.prisma.$queryRaw<{ id: number; nombre: string }[]>`
      SELECT g."id", g."nombre" FROM "CPSupervisorPerfil" p JOIN "OpGuardia" g ON g."id" = p."opGuardiaId"
       WHERE p."companyId" = ${companyId} AND p."userId" = ${userId} AND g."activo" = true
         AND (g."cargo" ILIKE 'supervisor%' OR EXISTS (SELECT 1 FROM "CPSupervisorPuesto" sp WHERE sp."opGuardiaId" = g."id"))
       LIMIT 1`;
    return f[0] ?? null;
  }

  async detalle(companyId: number, guardiaId: number) {
    const { supervisores } = await this.supervisoresYPuestos(companyId);
    const s = supervisores.find((x) => x.id === guardiaId);
    if (!s) throw new NotFoundException('Supervisor no encontrado');
    const todos = await this.puestos(companyId);
    const hoy = hoyEcuador();
    const ids = s.puestos.map((p) => p.puestoId);
    const ultimas = ids.length
      ? await this.prisma.$queryRaw<{ puestoId: number; ultima: Date }[]>`
          SELECT "puestoId", MAX("fecha") AS ultima FROM "CPSupervisionVisita"
           WHERE "companyId" = ${companyId} AND "puestoId" = ANY(${ids}) GROUP BY "puestoId"`
      : [];
    const ultima = new Map(ultimas.map((u) => [u.puestoId, u.ultima.toISOString().slice(0, 10)]));
    return {
      ...s,
      hoy,
      puestosFijos: todos
        .filter((p) => p.asignados.some((x) => x.guardiaId === guardiaId))
        .map((p) => ({ ...p, ultimaVisita: ultima.get(p.puestoId) ?? null })),
    };
  }

  // ------------------------------------------------------------------ ficha: zona y usuario enlazado

  private async exigirPersona(companyId: number, guardiaId: number) {
    const f = await this.prisma.$queryRaw<{ id: number; nombre: string }[]>`
      SELECT "id", "nombre" FROM "OpGuardia"
       WHERE "id" = ${guardiaId} AND "companyId" = ${companyId} AND "activo" = true AND "areaOrg" = 'SEGURIDAD'`;
    if (!f[0]) throw new NotFoundException('Esa persona ya no está activa en el padrón de seguridad.');
    return f[0];
  }

  async guardarPerfil(companyId: number, guardiaId: number, dto: { provincia?: string | null; ciudad?: string | null; userId?: number | null }) {
    await this.exigirPersona(companyId, guardiaId);
    const actual = await this.prisma.$queryRaw<{ provincia: string | null; ciudad: string | null; userId: number | null }[]>`
      SELECT "provincia", "ciudad", "userId" FROM "CPSupervisorPerfil" WHERE "opGuardiaId" = ${guardiaId}`;
    const prev = actual[0];
    const provincia = dto.provincia !== undefined ? dto.provincia?.trim() || null : (prev?.provincia ?? null);
    const ciudad = dto.ciudad !== undefined ? dto.ciudad?.trim() || null : (prev?.ciudad ?? null);
    let userId = dto.userId !== undefined ? dto.userId : (prev?.userId ?? null);
    if (userId !== null) {
      const usuario = await this.prisma.user.findFirst({ where: { id: userId, companyId, isActive: true }, select: { id: true } });
      if (!usuario) throw new BadRequestException('Ese usuario no existe o está desactivado.');
      const otro = await this.prisma.$queryRaw<{ nombre: string }[]>`
        SELECT g."nombre" FROM "CPSupervisorPerfil" p JOIN "OpGuardia" g ON g."id" = p."opGuardiaId"
         WHERE p."companyId" = ${companyId} AND p."userId" = ${userId} AND p."opGuardiaId" <> ${guardiaId} LIMIT 1`;
      if (otro[0]) throw new BadRequestException(`Ese usuario ya está enlazado a ${otro[0].nombre}.`);
    } else userId = null;
    await this.prisma.$executeRaw`
      INSERT INTO "CPSupervisorPerfil" ("opGuardiaId", "companyId", "provincia", "ciudad", "userId", "updatedAt")
      VALUES (${guardiaId}, ${companyId}, ${provincia}, ${ciudad}, ${userId}, NOW())
      ON CONFLICT ("opGuardiaId") DO UPDATE SET "provincia" = EXCLUDED."provincia", "ciudad" = EXCLUDED."ciudad",
        "userId" = EXCLUDED."userId", "updatedAt" = NOW()`;
    return this.detalle(companyId, guardiaId);
  }

  /** Usuarios de la app que se pueden enlazar a un supervisor (activos y sin enlace). */
  async usuariosParaEnlazar(companyId: number) {
    const [usuarios, enlazados] = await Promise.all([
      this.prisma.user.findMany({ where: { companyId, isActive: true }, select: { id: true, fullName: true, email: true }, orderBy: { fullName: 'asc' } }),
      this.prisma.$queryRaw<{ userId: number }[]>`SELECT "userId" FROM "CPSupervisorPerfil" WHERE "companyId" = ${companyId} AND "userId" IS NOT NULL`,
    ]);
    const usados = new Set(enlazados.map((e) => e.userId));
    return usuarios.map((u) => ({ id: u.id, nombre: u.fullName, correo: u.email, enlazado: usados.has(u.id) }));
  }

  // ------------------------------------------------------------------ puestos fijos

  async asignar(companyId: number, guardiaId: number, puestoIds: number[]) {
    await this.exigirPersona(companyId, guardiaId);
    const ids = [...new Set(puestoIds)];
    if (!ids.length) throw new BadRequestException('Elige al menos un puesto.');
    const todos = await this.puestos(companyId);
    const validos = new Map(todos.map((p) => [p.puestoId, p]));
    const desconocido = ids.find((i) => !validos.has(i));
    if (desconocido) throw new NotFoundException('Uno de los puestos no existe o su contrato no está activo.');
    const llenos = ids
      .map((i) => validos.get(i)!)
      .filter((p) => p.asignados.length >= MAX_SUPERVISORES && !p.asignados.some((a) => a.guardiaId === guardiaId));
    if (llenos.length) {
      const ej = llenos[0];
      throw new BadRequestException(
        `«${ej.puesto}»${llenos.length > 1 ? ` y ${llenos.length - 1} más` : ''} ya tiene dos supervisores (${ej.asignados.map((a) => a.nombre).join(' y ')}). Quita uno primero.`,
      );
    }
    for (const puestoId of ids) {
      await this.prisma.$executeRaw`
        INSERT INTO "CPSupervisorPuesto" ("companyId", "puestoId", "opGuardiaId") VALUES (${companyId}, ${puestoId}, ${guardiaId})
        ON CONFLICT ("puestoId", "opGuardiaId") DO NOTHING`;
    }
    return this.detalle(companyId, guardiaId);
  }

  async quitar(companyId: number, guardiaId: number, puestoId: number) {
    await this.exigirPersona(companyId, guardiaId);
    await this.prisma.$executeRaw`
      DELETE FROM "CPSupervisorPuesto" WHERE "companyId" = ${companyId} AND "opGuardiaId" = ${guardiaId} AND "puestoId" = ${puestoId}`;
    // Un guardia que se queda sin puestos deja de salir como supervisor: en ese caso no hay ficha que devolver.
    const sigue = (await this.supervisoresYPuestos(companyId)).supervisores.some((x) => x.id === guardiaId);
    return sigue ? this.detalle(companyId, guardiaId) : null;
  }

  private async exigirPuesto(companyId: number, puestoId: number) {
    const p = await this.prisma.cPPuestoServicio.findFirst({ where: { id: puestoId, companyId }, select: { id: true } });
    if (!p) throw new NotFoundException('Puesto no encontrado');
  }

  /** Quién supervisa un puesto (para la ficha del puesto): las personas elegidas y lo que quedó escrito del Excel sin enlazar. */
  async dePuesto(companyId: number, puestoId: number) {
    await this.exigirPuesto(companyId, puestoId);
    const [asignados, textos] = await Promise.all([
      this.prisma.$queryRaw<{ guardiaId: number; nombre: string }[]>`
        SELECT g."id" AS "guardiaId", g."nombre" FROM "CPSupervisorPuesto" sp
          JOIN "OpGuardia" g ON g."id" = sp."opGuardiaId" AND g."activo" = true
         WHERE sp."companyId" = ${companyId} AND sp."puestoId" = ${puestoId} ORDER BY sp."id"`,
      this.prisma.$queryRaw<{ nombre: string }[]>`
        SELECT "nombre" FROM "CPSupervisorPuestoTexto" WHERE "companyId" = ${companyId} AND "puestoId" = ${puestoId} ORDER BY "nombre"`,
    ]);
    return { asignados, sinEnlazar: textos.map((t) => t.nombre) };
  }

  /** Deja el puesto con estas personas (hasta dos) y, de lo escrito en el Excel, solo lo que se conserva (nunca agrega texto). */
  async fijarDePuesto(companyId: number, puestoId: number, guardiaIds: number[], sinEnlazar: string[]) {
    await this.exigirPuesto(companyId, puestoId);
    const ids = [...new Set(guardiaIds)];
    if (ids.length > MAX_SUPERVISORES) throw new BadRequestException('Un puesto puede tener hasta dos supervisores.');
    for (const id of ids) await this.exigirPersona(companyId, id);
    await this.prisma.$transaction([
      this.prisma.$executeRaw`
        DELETE FROM "CPSupervisorPuesto" WHERE "companyId" = ${companyId} AND "puestoId" = ${puestoId} AND NOT ("opGuardiaId" = ANY(${ids}::int[]))`,
      ...ids.map((id) => this.prisma.$executeRaw`
        INSERT INTO "CPSupervisorPuesto" ("companyId", "puestoId", "opGuardiaId") VALUES (${companyId}, ${puestoId}, ${id})
        ON CONFLICT ("puestoId", "opGuardiaId") DO NOTHING`),
      this.prisma.$executeRaw`
        DELETE FROM "CPSupervisorPuestoTexto" WHERE "companyId" = ${companyId} AND "puestoId" = ${puestoId} AND NOT ("nombre" = ANY(${sinEnlazar}::text[]))`,
    ]);
    return this.dePuesto(companyId, puestoId);
  }

  /** Supervisor de cada puesto del contrato para proponer el cronograma (con dos, se propone el primero anotado). */
  async supervisoresDeContrato(companyId: number, contratoId: number) {
    const filas = await this.prisma.$queryRaw<{ puestoId: number; guardiaId: number; nombre: string; userId: number | null }[]>`
      SELECT DISTINCT ON (sp."puestoId") sp."puestoId", g."id" AS "guardiaId", g."nombre", p."userId"
        FROM "CPSupervisorPuesto" sp
        JOIN "CPPuestoServicio" ps ON ps."id" = sp."puestoId"
        JOIN "OpGuardia" g ON g."id" = sp."opGuardiaId" AND g."activo" = true
        LEFT JOIN "CPSupervisorPerfil" p ON p."opGuardiaId" = g."id"
       WHERE sp."companyId" = ${companyId} AND ps."contratoId" = ${contratoId}
       ORDER BY sp."puestoId", sp."id"`;
    return new Map(filas.map((f) => [f.puestoId, f]));
  }

  /** Ficha mínima de supervisores para elegir en un punto del cronograma. */
  async deIds(companyId: number, ids: number[]) {
    if (!ids.length) return new Map<number, { id: number; nombre: string; userId: number | null; cedula: string | null; claveRrhh: string | null }>();
    const filas = await this.filasPersonas(companyId);
    return new Map(filas.filter((f) => ids.includes(f.id)).map((f) => [f.id, { id: f.id, nombre: f.nombre, userId: f.userId, cedula: f.cedula, claveRrhh: f.claveRrhh }]));
  }

  /**
   * Días en que estos supervisores tienen un turno de trabajo en Horarios (no descanso, horario no rechazado).
   * Un supervisor sigue siendo guardia y puede cubrir turnos: si ese día también tiene visitas planeadas, se avisa.
   */
  async turnosEnRango(companyId: number, claves: string[], desde: string, hasta: string) {
    const unicas = [...new Set(claves.filter(Boolean))];
    const out = new Map<string, Map<string, string>>();
    if (!unicas.length) return out;
    const filas = await this.prisma.$queryRaw<{ cedula: string; fecha: Date; codigo: string; puesto: string }[]>`
      SELECT c."cedula", c."fecha", c."codigoTurno" AS codigo, ps."nombre" AS puesto
        FROM "CPHorarioCelda" c
        JOIN "CPHorarioMensual" h ON h."id" = c."horarioId"
        JOIN "CPPuestoServicio" ps ON ps."id" = c."puestoId"
        JOIN "CPCodigoTurno" ct ON ct."companyId" = h."companyId" AND ct."codigo" = c."codigoTurno" AND ct."esDescanso" = false
       WHERE h."companyId" = ${companyId} AND h."estado" <> 'RECHAZADO' AND c."cedula" = ANY(${unicas})
         AND c."fecha" >= ${desde}::date AND c."fecha" <= ${hasta}::date`;
    for (const f of filas) {
      const m = out.get(f.cedula) ?? new Map<string, string>();
      m.set(f.fecha.toISOString().slice(0, 10), `turno ${f.codigo} en ${f.puesto}`);
      out.set(f.cedula, m);
    }
    return out;
  }

  // ------------------------------------------------------------------ ubicación del puesto

  async fijarUbicacion(companyId: number, puestoId: number, lat: number, lng: number) {
    if (!coordenadasValidas(lat, lng)) throw new BadRequestException('La ubicación no es válida.');
    const p = await this.prisma.cPPuestoServicio.findFirst({ where: { id: puestoId, companyId }, select: { id: true } });
    if (!p) throw new NotFoundException('Puesto no encontrado');
    await this.prisma.$executeRaw`
      INSERT INTO "CPSupervisionPuestoUbicacion" ("puestoId", "companyId", "lat", "lng", "updatedAt") VALUES (${puestoId}, ${companyId}, ${lat}, ${lng}, NOW())
      ON CONFLICT ("puestoId") DO UPDATE SET "lat" = EXCLUDED."lat", "lng" = EXCLUDED."lng", "updatedAt" = NOW()`;
    return { ok: true };
  }

  async quitarUbicacion(companyId: number, puestoId: number) {
    await this.prisma.$executeRaw`DELETE FROM "CPSupervisionPuestoUbicacion" WHERE "puestoId" = ${puestoId} AND "companyId" = ${companyId}`;
    return { ok: true };
  }

  async ubicacionDePuesto(companyId: number, puestoId: number): Promise<{ lat: number; lng: number } | null> {
    const f = await this.prisma.$queryRaw<{ lat: number; lng: number }[]>`
      SELECT "lat", "lng" FROM "CPSupervisionPuestoUbicacion" WHERE "puestoId" = ${puestoId} AND "companyId" = ${companyId}`;
    return f[0] ? { lat: Number(f[0].lat), lng: Number(f[0].lng) } : null;
  }

  async ubicacionesDe(companyId: number, puestoIds: number[]) {
    if (!puestoIds.length) return new Map<number, { lat: number; lng: number }>();
    const f = await this.prisma.$queryRaw<{ puestoId: number; lat: number; lng: number }[]>`
      SELECT "puestoId", "lat", "lng" FROM "CPSupervisionPuestoUbicacion" WHERE "companyId" = ${companyId} AND "puestoId" = ANY(${puestoIds})`;
    return new Map(f.map((x) => [x.puestoId, { lat: Number(x.lat), lng: Number(x.lng) }]));
  }
}
