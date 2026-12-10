import { BadRequestException, ConflictException, Injectable, InternalServerErrorException, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { AREAS_ORG, AreaOrg, CARGOS_BASE, MOTIVOS_BASE } from './padron.util';

export interface MotivoSalida {
  id: number;
  nombre: string;
  cuentaRotacion: boolean;
  activo: boolean;
  orden: number;
  enUso: number;
}
export interface CargoPersonal {
  id: number;
  nombre: string;
  area: AreaOrg;
  activo: boolean;
  orden: number;
  enUso: number;
}

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;
const hoyIso = () => new Date().toISOString().slice(0, 10);
const txt = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Día de salida: AAAA-MM-DD, real y no futuro. */
export function validarDiaSalida(valor: unknown): string {
  const t = txt(valor, 10);
  const d = new Date(`${t}T00:00:00Z`);
  if (!FECHA_ISO.test(t) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t) {
    throw new BadRequestException('Elige la fecha real de la salida.');
  }
  if (t > hoyIso()) throw new BadRequestException('La fecha de salida no puede ser futura.');
  return t;
}

/**
 * Parte del padrón que comparten RRHH y Operaciones: catálogos editables (motivos de salida y cargo → área) y el
 * registro de una salida. Solo depende de la base, por eso lo puede usar también el módulo de Operaciones sin cruzar
 * módulos. La persona vive en «OpGuardia» (ver guardias-listado.schema.ts).
 */
@Injectable()
export class PadronCoreService {
  private readonly logger = new Logger(PadronCoreService.name);

  constructor(private readonly prisma: PrismaService) {}

  private falla(err: unknown, que: string): never {
    if (err instanceof BadRequestException || err instanceof ConflictException || err instanceof NotFoundException) throw err;
    this.logger.error(`${que}: ${(err as Error).message}`, (err as Error).stack);
    throw new InternalServerErrorException(`No se pudo ${que}. Inténtalo de nuevo.`);
  }

  // ───────────────────────────── Motivos de salida ─────────────────────────────

  /** Crea los motivos de fábrica la primera vez que la empresa los necesita (nunca pisa lo ya editado). */
  private async sembrarMotivos(companyId: number) {
    const hay = await this.prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "RrhhMotivoSalida" WHERE "companyId" = ${companyId}`;
    if (hay[0]?.n > 0) return;
    let orden = 0;
    for (const m of MOTIVOS_BASE) {
      await this.prisma.$executeRaw`
        INSERT INTO "RrhhMotivoSalida" ("companyId", "nombre", "cuentaRotacion", "orden") VALUES (${companyId}, ${m.nombre}, ${m.cuentaRotacion}, ${orden++})
        ON CONFLICT DO NOTHING`;
    }
  }

  async listarMotivos(companyId: number, soloActivos = false): Promise<MotivoSalida[]> {
    try {
      await this.sembrarMotivos(companyId);
      return await this.prisma.$queryRaw<MotivoSalida[]>`
        SELECT m."id", m."nombre", m."cuentaRotacion", m."activo", m."orden",
               (SELECT count(*)::int FROM "OpGuardia" g WHERE g."companyId" = m."companyId" AND g."motivoSalidaId" = m."id") AS "enUso"
          FROM "RrhhMotivoSalida" m
         WHERE m."companyId" = ${companyId} AND (${!soloActivos} OR m."activo" = true)
         ORDER BY m."orden", m."id"`;
    } catch (err) {
      return this.falla(err, 'cargar los motivos de salida');
    }
  }

  async crearMotivo(companyId: number, b: Record<string, unknown>) {
    try {
      const nombre = txt(b.nombre, 80);
      if (nombre.length < 3) throw new BadRequestException('Escribe el nombre del motivo.');
      const cuenta = b.cuentaRotacion !== false;
      await this.sembrarMotivos(companyId);
      const fila = await this.prisma.$queryRaw<{ id: number }[]>`
        INSERT INTO "RrhhMotivoSalida" ("companyId", "nombre", "cuentaRotacion", "orden")
        VALUES (${companyId}, ${nombre}, ${cuenta}, COALESCE((SELECT max("orden") + 1 FROM "RrhhMotivoSalida" WHERE "companyId" = ${companyId}), 0))
        RETURNING "id"`;
      return { id: fila[0].id };
    } catch (err) {
      if (/RrhhMotivoSalida_company_nombre_idx|23505/.test(String((err as Error)?.message))) throw new ConflictException('Ya existe un motivo con ese nombre.');
      return this.falla(err, 'guardar el motivo');
    }
  }

  async editarMotivo(companyId: number, id: number, b: Record<string, unknown>) {
    try {
      const actual = (await this.prisma.$queryRaw<{ id: number }[]>`SELECT "id" FROM "RrhhMotivoSalida" WHERE "id" = ${id} AND "companyId" = ${companyId}`)[0];
      if (!actual) throw new NotFoundException('No se encontró ese motivo.');
      const nombre = 'nombre' in b ? txt(b.nombre, 80) : null;
      if (nombre !== null && nombre.length < 3) throw new BadRequestException('Escribe el nombre del motivo.');
      const cuenta = typeof b.cuentaRotacion === 'boolean' ? b.cuentaRotacion : null;
      const activo = typeof b.activo === 'boolean' ? b.activo : null;
      await this.prisma.$executeRaw`
        UPDATE "RrhhMotivoSalida" SET
          "nombre" = COALESCE(${nombre}, "nombre"),
          "cuentaRotacion" = COALESCE(${cuenta}, "cuentaRotacion"),
          "activo" = COALESCE(${activo}, "activo")
        WHERE "id" = ${id} AND "companyId" = ${companyId}`;
      return { ok: true };
    } catch (err) {
      if (/RrhhMotivoSalida_company_nombre_idx|23505/.test(String((err as Error)?.message))) throw new ConflictException('Ya existe un motivo con ese nombre.');
      return this.falla(err, 'guardar el motivo');
    }
  }

  /** Solo se borra un motivo que nadie usó; si ya tiene salidas se desactiva (el dato histórico no se pierde). */
  async quitarMotivo(companyId: number, id: number) {
    try {
      const m = (await this.listarMotivos(companyId)).find((x) => x.id === id);
      if (!m) throw new NotFoundException('No se encontró ese motivo.');
      if (m.enUso > 0) {
        await this.prisma.$executeRaw`UPDATE "RrhhMotivoSalida" SET "activo" = false WHERE "id" = ${id} AND "companyId" = ${companyId}`;
        return { ok: true, desactivado: true };
      }
      await this.prisma.$executeRaw`DELETE FROM "RrhhMotivoSalida" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
      return { ok: true, desactivado: false };
    } catch (err) {
      return this.falla(err, 'quitar el motivo');
    }
  }

  // ───────────────────────────── Cargos y su área ─────────────────────────────

  private async sembrarCargos(companyId: number) {
    const hay = await this.prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "RrhhCargo" WHERE "companyId" = ${companyId}`;
    if (hay[0]?.n > 0) return;
    let orden = 0;
    for (const c of CARGOS_BASE) {
      await this.prisma.$executeRaw`
        INSERT INTO "RrhhCargo" ("companyId", "nombre", "area", "orden") VALUES (${companyId}, ${c.nombre}, ${c.area}, ${orden++})
        ON CONFLICT DO NOTHING`;
    }
  }

  async listarCargos(companyId: number, soloActivos = false): Promise<CargoPersonal[]> {
    try {
      await this.sembrarCargos(companyId);
      return await this.prisma.$queryRaw<CargoPersonal[]>`
        SELECT c."id", c."nombre", c."area", c."activo", c."orden",
               (SELECT count(*)::int FROM "OpGuardia" g WHERE g."companyId" = c."companyId" AND lower(g."cargo") = lower(c."nombre")) AS "enUso"
          FROM "RrhhCargo" c
         WHERE c."companyId" = ${companyId} AND (${!soloActivos} OR c."activo" = true)
         ORDER BY c."orden", c."id"`;
    } catch (err) {
      return this.falla(err, 'cargar los cargos');
    }
  }

  private areaValida(v: unknown): AreaOrg {
    const a = txt(v, 20).toUpperCase() as AreaOrg;
    if (!AREAS_ORG.includes(a)) throw new BadRequestException('El área debe ser Personal de seguridad o Administrativo.');
    return a;
  }

  async crearCargo(companyId: number, b: Record<string, unknown>) {
    try {
      const nombre = txt(b.nombre, 80);
      if (nombre.length < 3) throw new BadRequestException('Escribe el nombre del cargo.');
      const area = this.areaValida(b.area);
      await this.sembrarCargos(companyId);
      const fila = await this.prisma.$queryRaw<{ id: number }[]>`
        INSERT INTO "RrhhCargo" ("companyId", "nombre", "area", "orden")
        VALUES (${companyId}, ${nombre}, ${area}, COALESCE((SELECT max("orden") + 1 FROM "RrhhCargo" WHERE "companyId" = ${companyId}), 0))
        RETURNING "id"`;
      return { id: fila[0].id };
    } catch (err) {
      if (/RrhhCargo_company_nombre_idx|23505/.test(String((err as Error)?.message))) throw new ConflictException('Ya existe un cargo con ese nombre.');
      return this.falla(err, 'guardar el cargo');
    }
  }

  /** Cambiar el área de un cargo cambia el área de todas las personas que lo tienen (el área se guarda en la persona para contar rápido). */
  async editarCargo(companyId: number, id: number, b: Record<string, unknown>) {
    try {
      const actual = (await this.prisma.$queryRaw<{ id: number; nombre: string; area: string }[]>`SELECT "id", "nombre", "area" FROM "RrhhCargo" WHERE "id" = ${id} AND "companyId" = ${companyId}`)[0];
      if (!actual) throw new NotFoundException('No se encontró ese cargo.');
      const nombre = 'nombre' in b ? txt(b.nombre, 80) : actual.nombre;
      if (nombre.length < 3) throw new BadRequestException('Escribe el nombre del cargo.');
      const area = 'area' in b ? this.areaValida(b.area) : (actual.area as AreaOrg);
      const activo = typeof b.activo === 'boolean' ? b.activo : null;
      await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`
          UPDATE "RrhhCargo" SET "nombre" = ${nombre}, "area" = ${area}, "activo" = COALESCE(${activo}, "activo")
          WHERE "id" = ${id} AND "companyId" = ${companyId}`;
        await tx.$executeRaw`
          UPDATE "OpGuardia" SET "cargo" = ${nombre}, "areaOrg" = ${area}, "actualizadoEn" = now()
          WHERE "companyId" = ${companyId} AND lower("cargo") = lower(${actual.nombre})`;
      });
      return { ok: true };
    } catch (err) {
      if (/RrhhCargo_company_nombre_idx|23505/.test(String((err as Error)?.message))) throw new ConflictException('Ya existe un cargo con ese nombre.');
      return this.falla(err, 'guardar el cargo');
    }
  }

  async quitarCargo(companyId: number, id: number) {
    try {
      const c = (await this.listarCargos(companyId)).find((x) => x.id === id);
      if (!c) throw new NotFoundException('No se encontró ese cargo.');
      if (c.enUso > 0) {
        await this.prisma.$executeRaw`UPDATE "RrhhCargo" SET "activo" = false WHERE "id" = ${id} AND "companyId" = ${companyId}`;
        return { ok: true, desactivado: true };
      }
      await this.prisma.$executeRaw`DELETE FROM "RrhhCargo" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
      return { ok: true, desactivado: false };
    } catch (err) {
      return this.falla(err, 'quitar el cargo');
    }
  }

  /** Área de un cargo según el catálogo; si el cargo no está (o está vacío) devuelve null. */
  async areaDeCargo(companyId: number, cargo: string | null | undefined): Promise<AreaOrg | null> {
    const c = (cargo ?? '').trim();
    if (!c) return null;
    const fila = (await this.listarCargos(companyId)).find((x) => x.nombre.toLowerCase() === c.toLowerCase());
    return fila ? fila.area : null;
  }

  // ───────────────────────────── Salida y reingreso ─────────────────────────────

  /**
   * Registra la salida de una persona del padrón con su fecha REAL (puede ser retroactiva) y su motivo del catálogo.
   * Deja `activo = false`, `fechaSalida`, `motivoSalidaId` y, por compatibilidad con Operaciones, `bajaEn` y
   * `bajaMotivo` (nombre del motivo + nota). Si tenía la app del guardia abierta en un celular, cierra esa sesión.
   */
  async registrarSalida(companyId: number, personaId: number, b: { fecha?: unknown; motivoId?: unknown; notas?: unknown }) {
    try {
      const fecha = validarDiaSalida(b.fecha);
      const motivoId = Number(b.motivoId);
      if (!Number.isInteger(motivoId) || motivoId <= 0) throw new BadRequestException('Elige el motivo de la salida.');
      const motivo = (await this.listarMotivos(companyId)).find((m) => m.id === motivoId);
      if (!motivo) throw new BadRequestException('El motivo elegido no existe.');
      const persona = (
        await this.prisma.$queryRaw<{ id: number; cedula: string | null; claveRrhh: string | null; nombre: string; fechaIngreso: string | null }[]>`
          SELECT "id", "cedula", "claveRrhh", "nombre", to_char("fechaIngreso", 'YYYY-MM-DD') AS "fechaIngreso"
            FROM "OpGuardia" WHERE "id" = ${personaId} AND "companyId" = ${companyId}`
      )[0];
      if (!persona) throw new NotFoundException('No se encontró a esa persona.');
      if (persona.fechaIngreso && fecha < persona.fechaIngreso) {
        throw new BadRequestException('La fecha de salida no puede ser anterior a la de ingreso.');
      }
      const notas = txt(b.notas, 250);
      const texto = notas ? `${motivo.nombre}: ${notas}` : motivo.nombre;
      await this.prisma.$executeRaw`
        UPDATE "OpGuardia" SET "activo" = false, "fechaSalida" = ${fecha}::date, "bajaEn" = (${fecha}::date + time '12:00') AT TIME ZONE 'America/Guayaquil',
               "motivoSalidaId" = ${motivoId}, "bajaMotivo" = ${texto}, "actualizadoEn" = now()
         WHERE "id" = ${personaId} AND "companyId" = ${companyId}`;
      const claveApp = persona.cedula;
      if (claveApp) {
        await this.prisma.$executeRaw`
          UPDATE "GuardiaSesion" SET "cerradaEn" = now() WHERE "companyId" = ${companyId} AND "cedula" = ${claveApp} AND "cerradaEn" IS NULL`;
      }
      return { ok: true, persona: { id: persona.id, nombre: persona.nombre, cedula: persona.cedula, claveRrhh: persona.claveRrhh }, motivo: motivo.nombre, fecha };
    } catch (err) {
      return this.falla(err, 'registrar la salida');
    }
  }

  async reactivar(companyId: number, personaId: number) {
    try {
      const n = await this.prisma.$executeRaw`
        UPDATE "OpGuardia" SET "activo" = true, "bajaEn" = NULL, "bajaMotivo" = NULL, "fechaSalida" = NULL, "motivoSalidaId" = NULL, "actualizadoEn" = now()
         WHERE "id" = ${personaId} AND "companyId" = ${companyId}`;
      if (!n) throw new NotFoundException('No se encontró a esa persona.');
      return { ok: true };
    } catch (err) {
      return this.falla(err, 'reactivar a la persona');
    }
  }
}
