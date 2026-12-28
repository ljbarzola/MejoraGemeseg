import { BadRequestException, Injectable, InternalServerErrorException, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { DATOS_PENDIENTES_DDL } from './datos-pendientes.schema';

export type AreaPendiente = 'OPERACIONES' | 'RRHH' | 'CONTRATACION_PUBLICA';
export const AREAS_PENDIENTE: AreaPendiente[] = ['OPERACIONES', 'RRHH', 'CONTRATACION_PUBLICA'];
/** Tipos conocidos y el área a la que pertenecen. Cada aviso es de UN área y solo la ve quien tiene permiso de esa sección. */
export const TIPOS_PENDIENTE: Record<string, AreaPendiente> = {
  PUESTO_SIN_DEFINIR: 'OPERACIONES',
  PUESTO_A_CONFIRMAR: 'OPERACIONES',
  PUESTOS_POR_REVISAR: 'OPERACIONES',
  ESTADO_POR_CONFIRMAR: 'RRHH',
  SALIDA_POR_CONFIRMAR: 'RRHH',
  ORDEN_REPETIDA: 'CONTRATACION_PUBLICA',
  ORDEN_SIN_FECHAS: 'CONTRATACION_PUBLICA',
  // Datos de la persona que no cuadran al unir los listados (los escribe el padrón): son de RRHH.
  NOMBRE_DISTINTO: 'RRHH',
  FECHA_INGRESO_DISTINTA: 'RRHH',
  ESTADO_DISTINTO: 'RRHH',
  POSIBLE_DUPLICADO: 'RRHH',
  ENLAZADO_POR_NOMBRE: 'RRHH',
};

export interface DatoPendienteFila {
  id: number;
  area: AreaPendiente;
  tipo: string;
  cedula: string | null;
  nombre: string;
  detalle: string;
  datos: Record<string, unknown>;
  creadoEn: Date;
  resuelto: boolean;
  resueltoEn: Date | null;
  /** Id de la persona en el padrón si ya existe (para abrir su ficha); null si todavía no está en la plataforma. */
  personaId: number | null;
  /** Ruta de la pantalla donde se corrige (acceso rápido); null si se resuelve desde la ficha de la persona. */
  destino: string | null;
}

export interface NuevoPendiente {
  companyId: number;
  /** Si no viene, sale del tipo (los conocidos). */
  area?: AreaPendiente;
  tipo: string;
  /** Distingue avisos del mismo tipo que no tienen cédula (p. ej. el id del contrato). Por defecto, la cédula. */
  clave?: string;
  destino?: string | null;
  cedula: string | null;
  nombre: string;
  detalle: string;
  datos: Record<string, unknown>;
}

@Injectable()
export class DatosPendientesService implements OnModuleInit {
  private readonly logger = new Logger(DatosPendientesService.name);
  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    await this.asegurarEsquema();
  }

  async asegurarEsquema() {
    for (const sql of DATOS_PENDIENTES_DDL) await this.prisma.$executeRawUnsafe(sql);
    await this.pasarConflictosViejos();
  }

  /**
   * Los «conflictos por revisar al unir los listados» (tabla vieja `RrhhPersonaConflicto`) pasan a ser avisos de RRHH. Solo
   * copia los que siguen sin resolver (los resueltos se respetan porque el padrón no vuelve a avisar una clave ya existente). No
   * borra ni cambia nada de la tabla vieja. Idempotente. Un fallo se anota y no tumba el arranque.
   */
  private async pasarConflictosViejos() {
    try {
      const existe = (await this.prisma.$queryRaw<{ t: string | null }[]>`SELECT to_regclass('"RrhhPersonaConflicto"')::text AS t`)[0]?.t;
      if (!existe) return;
      await this.prisma.$executeRaw`
        INSERT INTO "DatoPendiente" ("companyId", "area", "tipo", "clave", "cedula", "nombre", "detalle", "datos", "creadoEn")
        SELECT c."companyId", 'RRHH', c."tipo", c."clave", g."cedula", COALESCE(g."nombre", ''),
               CASE c."tipo"
                 WHEN 'NOMBRE_DISTINTO' THEN 'El nombre no coincide entre los registros de la persona: confirmar la grafía correcta.'
                 WHEN 'FECHA_INGRESO_DISTINTA' THEN 'La fecha de ingreso no coincide entre los registros de la persona: confirmar la correcta.'
                 WHEN 'ESTADO_DISTINTO' THEN CASE WHEN c."clave" LIKE '%-baja'
                      THEN 'Está dado de baja pero no tiene registrada su salida: registrarla (fecha y motivo).'
                      ELSE 'Tiene una salida registrada pero sigue activo: confirmar si debe darse de baja.' END
                 WHEN 'POSIBLE_DUPLICADO' THEN 'Hay dos personas con el mismo nombre y cédulas distintas (o una sin cédula). Si son la misma, revisar la cédula correcta y registrar la salida de la repetida.'
                 ELSE 'Dato por confirmar.' END,
               jsonb_build_object('personaId', c."personaId", 'otraPersonaId', c."otraPersonaId", 'origen', 'union-padron', 'detalleOriginal', c."detalle"), c."creadoEn"
          FROM "RrhhPersonaConflicto" c LEFT JOIN "OpGuardia" g ON g."id" = c."personaId" AND g."companyId" = c."companyId"
         WHERE c."resuelto" = false AND c."tipo" <> 'ENLAZADO_POR_NOMBRE'
        ON CONFLICT ("companyId", "tipo", "clave") DO NOTHING`;
    } catch (err) {
      this.logger.warn(`No se pudieron pasar los conflictos viejos a avisos: ${(err as Error).message}`);
    }
  }

  private falla(err: unknown, que: string): never {
    if (err instanceof BadRequestException || err instanceof NotFoundException) throw err;
    this.logger.error(`${que}: ${(err as Error).message}`, (err as Error).stack);
    throw new InternalServerErrorException(`No se pudo ${que}. Inténtalo de nuevo.`);
  }

  /**
   * Cierra solos los avisos cuyo dato ya está en la plataforma: RRHH (la persona ya existe en el padrón) y «puesto sin definir»
   * (la persona ya tiene un puesto). «Puesto a confirmar» solo lo cierra una persona. Solo marca; no borra.
   */
  private async cerrarResueltos(companyId: number) {
    try {
      await this.prisma.$executeRaw`
        UPDATE "DatoPendiente" d SET "resuelto" = true, "resueltoEn" = now()
         WHERE d."companyId" = ${companyId} AND d."resuelto" = false AND d."cedula" IS NOT NULL
           AND (
             (d."tipo" IN ('ESTADO_POR_CONFIRMAR', 'SALIDA_POR_CONFIRMAR')
               AND EXISTS (SELECT 1 FROM "OpGuardia" g WHERE g."companyId" = d."companyId" AND (g."cedula" = d."cedula" OR g."claveRrhh" = d."cedula")))
             OR (d."tipo" = 'PUESTO_SIN_DEFINIR'
               AND EXISTS (SELECT 1 FROM "CPPuestoGuardia" pg JOIN "CPPuestoServicio" ps ON ps."id" = pg."puestoId"
                            WHERE ps."companyId" = d."companyId" AND pg."cedula" = d."cedula"))
           )`;
      // Los que vienen de la unión del padrón se cierran solos cuando la persona ya no existe (o, en duplicados, una quedó de baja).
      await this.prisma.$executeRaw`
        UPDATE "DatoPendiente" d SET "resuelto" = true, "resueltoEn" = now()
         WHERE d."companyId" = ${companyId} AND d."resuelto" = false AND d."datos"->>'origen' = 'union-padron'
           AND (
             (d."datos"->>'personaId' ~ '^[0-9]+$' AND NOT EXISTS (SELECT 1 FROM "OpGuardia" g WHERE g."companyId" = d."companyId" AND g."id" = (CASE WHEN d."datos"->>'personaId' ~ '^[0-9]+$' THEN (d."datos"->>'personaId')::int END)))
             OR (d."tipo" = 'POSIBLE_DUPLICADO' AND EXISTS (
                  SELECT 1 FROM "OpGuardia" g WHERE g."companyId" = d."companyId" AND g."activo" = false
                     AND g."id" IN (CASE WHEN d."datos"->>'personaId' ~ '^[0-9]+$' THEN (d."datos"->>'personaId')::int END,
                                    CASE WHEN d."datos"->>'otraPersonaId' ~ '^[0-9]+$' THEN (d."datos"->>'otraPersonaId')::int END)))
           )`;
    } catch (err) {
      this.logger.warn(`No se pudieron cerrar los datos pendientes ya resueltos: ${(err as Error).message}`);
    }
  }

  async listar(companyId: number, area: AreaPendiente, incluirResueltos = false): Promise<DatoPendienteFila[]> {
    await this.cerrarResueltos(companyId);
    try {
      return await this.prisma.$queryRaw<DatoPendienteFila[]>`
        SELECT d."id", d."area", d."tipo", d."cedula", d."nombre", d."detalle", d."datos", d."creadoEn", d."resuelto", d."resueltoEn", d."destino",
               COALESCE(
                 (SELECT g."id" FROM "OpGuardia" g WHERE g."companyId" = d."companyId" AND d."cedula" IS NOT NULL
                   AND (g."cedula" = d."cedula" OR g."claveRrhh" = d."cedula") ORDER BY g."id" LIMIT 1),
                 (SELECT g."id" FROM "OpGuardia" g WHERE g."companyId" = d."companyId" AND d."datos"->>'personaId' ~ '^[0-9]+$'
                   AND g."id" = (CASE WHEN d."datos"->>'personaId' ~ '^[0-9]+$' THEN (d."datos"->>'personaId')::int END)),
                 -- Avisos sin cédula de estos dos tipos: guardan el id de la persona en «datos.id».
                 (SELECT g."id" FROM "OpGuardia" g WHERE g."companyId" = d."companyId" AND d."tipo" IN ('ACTIVO_SIN_LISTADO', 'SALIDA_ACTIVO')
                   AND g."id" = (CASE WHEN d."datos"->>'id' ~ '^[0-9]+$' THEN (d."datos"->>'id')::int END))) AS "personaId"
          FROM "DatoPendiente" d
         WHERE d."companyId" = ${companyId} AND d."area" = ${area} AND (${incluirResueltos} OR d."resuelto" = false)
         ORDER BY d."resuelto", d."tipo", d."nombre", d."id"`;
    } catch (err) {
      return this.falla(err, 'cargar los avisos');
    }
  }

  async marcar(companyId: number, area: AreaPendiente, id: number, resuelto: boolean, userId: number | null) {
    try {
      const n = await this.prisma.$executeRaw`
        UPDATE "DatoPendiente"
           SET "resuelto" = ${resuelto}, "resueltoPor" = ${resuelto ? userId : null}, "resueltoEn" = ${resuelto ? new Date() : null}
         WHERE "id" = ${id} AND "companyId" = ${companyId} AND "area" = ${area}`;
      if (!n) throw new NotFoundException('No se encontró ese aviso.');
      return { ok: true };
    } catch (err) {
      return this.falla(err, 'actualizar el aviso');
    }
  }

  /** Registra un aviso (idempotente: no repite el mismo tipo para la misma persona). true = se creó. */
  async registrar(p: NuevoPendiente): Promise<boolean> {
    const area = p.area ?? TIPOS_PENDIENTE[p.tipo];
    if (!area || !AREAS_PENDIENTE.includes(area)) throw new BadRequestException('Área del aviso no válida.');
    if (TIPOS_PENDIENTE[p.tipo] && TIPOS_PENDIENTE[p.tipo] !== area) throw new BadRequestException('Ese tipo de aviso es de otra área.');
    if (!/^[A-Z][A-Z0-9_]{2,40}$/.test(p.tipo)) throw new BadRequestException('Tipo de aviso no válido.');
    const clave = p.clave ?? p.cedula ?? p.nombre;
    const n = await this.prisma.$executeRaw`
      INSERT INTO "DatoPendiente" ("companyId", "area", "tipo", "clave", "cedula", "nombre", "detalle", "datos", "destino")
      VALUES (${p.companyId}, ${area}, ${p.tipo}, ${clave}, ${p.cedula}, ${p.nombre}, ${p.detalle}, ${JSON.stringify(p.datos)}::jsonb, ${p.destino ?? null})
      ON CONFLICT ("companyId", "tipo", "clave") DO NOTHING`;
    return n > 0;
  }
}
