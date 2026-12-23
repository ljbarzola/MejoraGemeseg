import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { provinciaDeNombreEntidad } from '../../personal/utils/entidad-folder-format.util';
import { coordenadasValidas, hoyEcuador } from './supervision.util';

export const SIN_PROVINCIA = 'Sin provincia';
export type RolSupervisor = 'TITULAR' | 'SUPLENTE';
const ROLES: RolSupervisor[] = ['TITULAR', 'SUPLENTE'];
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
  asignados: { guardiaId: number; nombre: string; rol: RolSupervisor }[];
}

export interface SupervisorPadron {
  id: number;
  nombre: string;
  cedula: string | null;
  provincia: string | null;
  ciudad: string | null;
  userId: number | null;
  usuarioNombre: string | null;
  puestos: { puestoId: number; rol: RolSupervisor; tipo: 'PUBLICA' | 'PRIVADA'; provincia: string }[];
}

/**
 * Supervisores del padrón y su asignación fija de puestos. «Quién es supervisor» = persona activa del padrón
 * (`OpGuardia`) con cargo «Supervisor»; siguen siendo guardias para horarios, coberturas y reemplazos. Aquí solo se
 * guarda lo que la ficha no tiene (zona y enlace opcional a su usuario de la app) y los puestos fijos (titular o suplente).
 *
 * `supervisoresYPuestos` es la lectura que usa también el «Factor de supervisores» del Resumen.
 */
@Injectable()
export class SupervisoresService {
  constructor(private readonly prisma: PrismaService) {}

  // ------------------------------------------------------------------ lectura base

  private async filasSupervisores(companyId: number) {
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
      }[]
    >`
      SELECT g."id", g."nombre", g."cedula", g."claveRrhh", g."provincia" AS "provinciaPadron",
             p."provincia" AS "provinciaPerfil", p."ciudad", p."userId", u."fullName" AS usuario
        FROM "OpGuardia" g
        LEFT JOIN "CPSupervisorPerfil" p ON p."opGuardiaId" = g."id"
        LEFT JOIN "User" u ON u."id" = p."userId"
       WHERE g."companyId" = ${companyId} AND g."activo" = true AND g."areaOrg" = 'SEGURIDAD'
         AND g."cargo" ILIKE 'supervisor%'
       ORDER BY g."nombre"`;
  }

  /** Todos los puestos de contratos activos (entidades no archivadas) con quién los atiende de forma fija. */
  async puestos(companyId: number): Promise<PuestoFijo[]> {
    const [puestos, asignaciones, supervisores] = await Promise.all([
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
      this.prisma.$queryRaw<{ puestoId: number; opGuardiaId: number; rol: string }[]>`
        SELECT "puestoId", "opGuardiaId", "rol" FROM "CPSupervisorPuesto" WHERE "companyId" = ${companyId} ORDER BY "rol" ASC, "id" ASC`,
      this.filasSupervisores(companyId),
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
      // Solo cuentan los supervisores activos del padrón (si alguien se fue, su puesto vuelve a «sin supervisor»).
      asignados: asignaciones
        .filter((a) => a.puestoId === p.puestoId && nombres.has(a.opGuardiaId))
        .map((a) => ({ guardiaId: a.opGuardiaId, nombre: nombres.get(a.opGuardiaId)!, rol: (a.rol === 'SUPLENTE' ? 'SUPLENTE' : 'TITULAR') as RolSupervisor })),
    }));
  }

  /**
   * «Supervisores y sus puestos»: lo que lee el Factor de supervisores del Resumen. Cada supervisor del padrón con su
   * zona y sus puestos fijos (titular o suplente) y, aparte, los puestos que ningún supervisor atiende.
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
      puestos: puestos.flatMap((p) =>
        p.asignados.filter((a) => a.guardiaId === f.id).map((a) => ({ puestoId: p.puestoId, rol: a.rol, tipo: p.tipo, provincia: p.provincia })),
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
        titular: s.puestos.filter((p) => p.rol === 'TITULAR').length,
        suplente: s.puestos.filter((p) => p.rol === 'SUPLENTE').length,
        publicos: s.puestos.filter((p) => p.tipo === 'PUBLICA').length,
        privados: s.puestos.filter((p) => p.tipo === 'PRIVADA').length,
        turnosEnHorarios: s.cedula ? (turnos.get(s.cedula) ?? 0) : 0,
      }))
        // Primero quienes atienden puestos (más puestos arriba); los que no tienen ninguno, al final.
        .sort((a, b) => b.puestos - a.puestos || a.nombre.localeCompare(b.nombre)),
      puestosSinSupervisor: puestosSinSupervisor.length,
    };
  }

  async opciones(companyId: number) {
    const filas = await this.filasSupervisores(companyId);
    return filas.map((f) => ({
      id: f.id,
      nombre: f.nombre,
      userId: f.userId,
      provincia: f.provinciaPerfil?.trim() || f.provinciaPadron?.trim() || null,
    }));
  }

  /** El supervisor de la persona que entró a la app (si su usuario está enlazado a una ficha del padrón). */
  async deUsuario(companyId: number, userId: number): Promise<{ id: number; nombre: string } | null> {
    const f = await this.prisma.$queryRaw<{ id: number; nombre: string }[]>`
      SELECT g."id", g."nombre" FROM "CPSupervisorPerfil" p JOIN "OpGuardia" g ON g."id" = p."opGuardiaId"
       WHERE p."companyId" = ${companyId} AND p."userId" = ${userId} AND g."activo" = true AND g."cargo" ILIKE 'supervisor%'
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
        .map((p) => ({ p, a: p.asignados.find((x) => x.guardiaId === guardiaId) }))
        .filter((x) => !!x.a)
        .map(({ p, a }) => ({ ...p, rol: a!.rol, ultimaVisita: ultima.get(p.puestoId) ?? null })),
    };
  }

  // ------------------------------------------------------------------ ficha: zona y usuario enlazado

  private async exigirSupervisor(companyId: number, guardiaId: number) {
    const f = await this.prisma.$queryRaw<{ id: number; nombre: string }[]>`
      SELECT "id", "nombre" FROM "OpGuardia"
       WHERE "id" = ${guardiaId} AND "companyId" = ${companyId} AND "activo" = true AND "cargo" ILIKE 'supervisor%'`;
    if (!f[0]) throw new NotFoundException('Esa persona no es un supervisor activo del padrón.');
    return f[0];
  }

  async guardarPerfil(companyId: number, guardiaId: number, dto: { provincia?: string | null; ciudad?: string | null; userId?: number | null }) {
    await this.exigirSupervisor(companyId, guardiaId);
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

  async asignar(companyId: number, guardiaId: number, puestoIds: number[], rol: string) {
    await this.exigirSupervisor(companyId, guardiaId);
    if (!ROLES.includes(rol as RolSupervisor)) throw new BadRequestException('El rol debe ser titular o suplente.');
    const ids = [...new Set(puestoIds)];
    if (!ids.length) throw new BadRequestException('Elige al menos un puesto.');
    const todos = await this.puestos(companyId);
    const validos = new Map(todos.map((p) => [p.puestoId, p]));
    const desconocido = ids.find((i) => !validos.has(i));
    if (desconocido) throw new NotFoundException('Uno de los puestos no existe o su contrato no está activo.');
    if (rol === 'TITULAR') {
      const ocupados = ids
        .map((i) => validos.get(i)!)
        .filter((p) => p.asignados.some((a) => a.rol === 'TITULAR' && a.guardiaId !== guardiaId));
      if (ocupados.length) {
        const ej = ocupados[0];
        const quien = ej.asignados.find((a) => a.rol === 'TITULAR')!.nombre;
        throw new BadRequestException(
          `«${ej.puesto}»${ocupados.length > 1 ? ` y ${ocupados.length - 1} más` : ''} ya tiene titular (${quien}). Quítalo primero o asígnalo como suplente.`,
        );
      }
    }
    for (const puestoId of ids) {
      await this.prisma.$executeRaw`
        INSERT INTO "CPSupervisorPuesto" ("companyId", "puestoId", "opGuardiaId", "rol") VALUES (${companyId}, ${puestoId}, ${guardiaId}, ${rol})
        ON CONFLICT ("puestoId", "opGuardiaId") DO UPDATE SET "rol" = EXCLUDED."rol"`;
    }
    return this.detalle(companyId, guardiaId);
  }

  async quitar(companyId: number, guardiaId: number, puestoId: number) {
    await this.exigirSupervisor(companyId, guardiaId);
    await this.prisma.$executeRaw`
      DELETE FROM "CPSupervisorPuesto" WHERE "companyId" = ${companyId} AND "opGuardiaId" = ${guardiaId} AND "puestoId" = ${puestoId}`;
    return this.detalle(companyId, guardiaId);
  }

  /** Titular de cada puesto del contrato (para proponer el cronograma). */
  async titularesDeContrato(companyId: number, contratoId: number) {
    const filas = await this.prisma.$queryRaw<{ puestoId: number; guardiaId: number; nombre: string; userId: number | null }[]>`
      SELECT sp."puestoId", g."id" AS "guardiaId", g."nombre", p."userId"
        FROM "CPSupervisorPuesto" sp
        JOIN "CPPuestoServicio" ps ON ps."id" = sp."puestoId"
        JOIN "OpGuardia" g ON g."id" = sp."opGuardiaId" AND g."activo" = true AND g."cargo" ILIKE 'supervisor%'
        LEFT JOIN "CPSupervisorPerfil" p ON p."opGuardiaId" = g."id"
       WHERE sp."companyId" = ${companyId} AND ps."contratoId" = ${contratoId} AND sp."rol" = 'TITULAR'`;
    return new Map(filas.map((f) => [f.puestoId, f]));
  }

  /** Ficha mínima de supervisores para elegir en un punto del cronograma. */
  async deIds(companyId: number, ids: number[]) {
    if (!ids.length) return new Map<number, { id: number; nombre: string; userId: number | null; cedula: string | null; claveRrhh: string | null }>();
    const filas = await this.filasSupervisores(companyId);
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
