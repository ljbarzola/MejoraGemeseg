import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { hoyEcuador } from '../../bitacora/bitacora-fecha.util';

/**
 * Historial de puestos de cada persona (2026-12-14). ÚNICO punto que lo escribe: lo llaman `CPPuestosService.asignarGuardia` y
 * `removeGuardia` (que usan la ficha de RRHH, la de Operaciones y «Editar / asignar guardias»), la importación de contratos
 * (`importacion-contrato.service`), el borrado de puestos/contratos y «poner cédula». Funciona con el cliente normal o con el de una
 * transacción. La clave de la persona es la misma que guarda `CPPuestoGuardia.cedula`.
 */
export type DbHistorial = Pick<Prisma.TransactionClient, '$executeRaw' | '$queryRaw'>;

/** De dónde vino el cambio (se guarda tal cual; los textos legibles los arma quien los muestre). */
export type OrigenHistorial = 'FICHA_RRHH' | 'FICHA_OPERACIONES' | 'EDITAR_ASIGNAR' | 'IMPORTACION' | 'CARGA_INICIAL' | 'PUESTO_ELIMINADO' | 'MANUAL';

export interface FilaHistorialPuesto {
  id: number;
  entidad: string;
  contrato: string;
  puesto: string;
  desde: string;
  hasta: string | null;
  desdeAproximado: boolean;
  origen: string;
  /** Id del puesto del catálogo; null en los puestos pasados anotados a mano que ya no existen. */
  puestoId: number | null;
  /**
   * Solo importa si `hasta` es null: false = la fila quedó abierta pero la persona YA NO tiene ese puesto asignado hoy (se quitó
   * sin cerrar la fila, o se cargó así). La pantalla no debe decir «Sigue en el puesto» en ese caso.
   */
  vigente?: boolean;
}

/** Abre una fila (entidad, contrato y puesto de hoy) por cada clave que aún no tenga una abierta en ese puesto. */
export async function abrirHistorialPuesto(
  db: DbHistorial,
  p: { companyId: number; puestoId: number; claves: string[]; origen: OrigenHistorial; userId?: number | null; desde?: string },
): Promise<void> {
  const desde = p.desde ?? hoyEcuador();
  for (const clave of [...new Set(p.claves.map((c) => c.trim()).filter(Boolean))]) {
    await db.$executeRaw`
      INSERT INTO "PersonaPuestoHistorial"
        ("companyId", "clave", "opGuardiaId", "puestoId", "contratoId", "entidadId", "entidad", "contrato", "puesto", "desde", "origen", "creadoPor")
      SELECT ps."companyId", ${clave},
             (SELECT g."id" FROM "OpGuardia" g WHERE g."companyId" = ps."companyId" AND (g."claveRrhh" = ${clave} OR g."cedula" = ${clave}) ORDER BY g."id" LIMIT 1),
             ps."id", ps."contratoId", c."entidadId", e."nombre", c."numero", ps."nombre", ${desde}::date, ${p.origen}, ${p.userId ?? null}
        FROM "CPPuestoServicio" ps
        JOIN "CPContrato" c ON c."id" = ps."contratoId"
        JOIN "CPEntidadPublica" e ON e."id" = c."entidadId"
       WHERE ps."id" = ${p.puestoId} AND ps."companyId" = ${p.companyId}
         AND NOT EXISTS (
           SELECT 1 FROM "PersonaPuestoHistorial" h
            WHERE h."companyId" = ps."companyId" AND h."clave" = ${clave} AND h."puestoId" = ps."id" AND h."hasta" IS NULL)`;
  }
}

/** Cierra (hasta = hoy) las filas abiertas de esas claves en ese puesto. Si salió el mismo día que entró, «hasta» = «desde». */
export async function cerrarHistorialPuesto(
  db: DbHistorial,
  p: { companyId: number; puestoId: number; claves: string[]; origen: OrigenHistorial; userId?: number | null; hasta?: string },
): Promise<void> {
  const claves = [...new Set(p.claves.map((c) => c.trim()).filter(Boolean))];
  if (claves.length === 0) return;
  const hasta = p.hasta ?? hoyEcuador();
  await db.$executeRaw`
    UPDATE "PersonaPuestoHistorial"
       SET "hasta" = GREATEST(${hasta}::date, "desde"), "origenCierre" = ${p.origen}, "cerradoPor" = ${p.userId ?? null}
     WHERE "companyId" = ${p.companyId} AND "puestoId" = ${p.puestoId} AND "hasta" IS NULL AND "clave" = ANY(${claves}::text[])`;
}

/** Al eliminar un puesto o un contrato entero (sus asignaciones se borran en cascada): se cierran todas sus filas abiertas. */
export async function cerrarHistorialDePuestos(
  db: DbHistorial,
  p: { companyId: number; puestoId?: number; contratoId?: number; userId?: number | null },
): Promise<void> {
  if (p.puestoId == null && p.contratoId == null) return;
  const hoy = hoyEcuador();
  await db.$executeRaw`
    UPDATE "PersonaPuestoHistorial"
       SET "hasta" = GREATEST(${hoy}::date, "desde"), "origenCierre" = 'PUESTO_ELIMINADO', "cerradoPor" = ${p.userId ?? null}
     WHERE "companyId" = ${p.companyId} AND "hasta" IS NULL
       AND ((${p.puestoId ?? null}::int IS NOT NULL AND "puestoId" = ${p.puestoId ?? null}::int)
         OR (${p.contratoId ?? null}::int IS NOT NULL AND "contratoId" = ${p.contratoId ?? null}::int))`;
}

/** Cuando a alguien se le pone la cédula, su clave interna cambia: el historial la sigue. */
export async function renombrarClaveHistorial(db: DbHistorial, companyId: number, desde: string[], hacia: string): Promise<void> {
  const claves = [...new Set(desde.map((c) => c.trim()).filter((c) => c && c !== hacia))];
  if (claves.length === 0) return;
  await db.$executeRaw`UPDATE "PersonaPuestoHistorial" SET "clave" = ${hacia} WHERE "companyId" = ${companyId} AND "clave" = ANY(${claves}::text[])`;
}

/** Todo el historial de una persona (por cualquiera de sus claves o por su id en el listado), lo más reciente primero. */
export async function listarHistorialPuestos(
  db: DbHistorial,
  p: { companyId: number; personaId: number; claves: string[] },
): Promise<FilaHistorialPuesto[]> {
  const claves = [...new Set(p.claves.map((c) => c.trim()).filter(Boolean))];
  return db.$queryRaw<FilaHistorialPuesto[]>`
    SELECT h."id", h."entidad", h."contrato", h."puesto", to_char(h."desde", 'YYYY-MM-DD') AS "desde", to_char(h."hasta", 'YYYY-MM-DD') AS "hasta",
           h."desdeAproximado", h."origen", h."puestoId",
           (h."hasta" IS NOT NULL OR EXISTS (
              SELECT 1 FROM "CPPuestoGuardia" pg WHERE pg."puestoId" = h."puestoId" AND pg."cedula" = ANY(${claves}::text[]))) AS "vigente"
      FROM "PersonaPuestoHistorial" h
     WHERE h."companyId" = ${p.companyId} AND (h."opGuardiaId" = ${p.personaId} OR h."clave" = ANY(${claves}::text[]))
     ORDER BY (h."hasta" IS NULL) DESC, COALESCE(h."hasta", h."desde") DESC, h."desde" DESC, h."id" DESC`;
}

// ───────────────────── Fechas del pasado: validaciones y cambios a mano (2026-12-14) ─────────────────────
// La plataforma es nueva: el historial admite cargar lo que pasó antes (y, por ahora, también fechas futuras: libertad total, se irá
// restringiendo). Solo hay un límite de cordura (día real entre 1950 y 2100); «Hasta» no puede ser anterior a «Desde» y los períodos de
// un mismo puesto no se superponen. Ya NO se bloquea «Desde» anterior al ingreso de la persona: la pantalla solo lo avisa.

export const FECHA_MINIMA_HISTORIAL = '1950-01-01';
export const FECHA_MAXIMA_HISTORIAL = '2100-12-31';
const ES_ISO = /^\d{4}-\d{2}-\d{2}$/;
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Un día AAAA-MM-DD real, entre 1950 y 2100. `etiqueta` es el nombre del campo en el mensaje. */
export function validarDiaHistorial(valor: unknown, etiqueta: 'Desde' | 'Hasta'): string {
  const t = typeof valor === 'string' ? valor.trim().slice(0, 10) : '';
  const d = new Date(`${t}T00:00:00Z`);
  if (!ES_ISO.test(t) || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t) {
    throw new BadRequestException(`La fecha «${etiqueta}» no es válida. Usa día/mes/año.`);
  }
  if (t < FECHA_MINIMA_HISTORIAL) throw new BadRequestException(`La fecha «${etiqueta}» no puede ser anterior a 1950.`);
  if (t > FECHA_MAXIMA_HISTORIAL) throw new BadRequestException(`La fecha «${etiqueta}» no puede ser posterior a 2100.`);
  return t;
}

export function validarHastaDesde(desde: string, hasta: string): void {
  if (hasta < desde) throw new BadRequestException(`La fecha «Hasta» (${dmy(hasta)}) no puede ser anterior a la fecha «Desde» (${dmy(desde)}).`);
}

export interface PuestoDeFila {
  puestoId: number | null;
  entidad: string;
  contrato: string;
  puesto: string;
}

/** Falla si el período se cruza con otro de la MISMA persona en el MISMO puesto (por id de puesto o, sin id, por el texto). */
export async function validarSinSuperponer(
  db: DbHistorial,
  p: { companyId: number; personaId?: number | null; claves: string[]; puesto: PuestoDeFila; desde: string; hasta: string | null; excluirId?: number | null },
): Promise<void> {
  const claves = [...new Set(p.claves.map((c) => c.trim()).filter(Boolean))];
  const norm = (s: string) => s.trim().toLowerCase();
  const filas = await db.$queryRaw<{ desde: string; hasta: string | null }[]>`
    SELECT to_char("desde", 'DD/MM/YYYY') AS "desde", to_char("hasta", 'DD/MM/YYYY') AS "hasta"
      FROM "PersonaPuestoHistorial"
     WHERE "companyId" = ${p.companyId}
       AND ("opGuardiaId" = ${p.personaId ?? null}::int OR "clave" = ANY(${claves}::text[]))
       AND (${p.excluirId ?? null}::int IS NULL OR "id" <> ${p.excluirId ?? null}::int)
       AND (
         (${p.puesto.puestoId}::int IS NOT NULL AND "puestoId" = ${p.puesto.puestoId}::int)
         OR (${p.puesto.puestoId}::int IS NULL AND "puestoId" IS NULL
             AND lower(btrim("entidad")) = ${norm(p.puesto.entidad)} AND lower(btrim("contrato")) = ${norm(p.puesto.contrato)} AND lower(btrim("puesto")) = ${norm(p.puesto.puesto)})
       )
       -- Los extremos que solo se tocan (salió el día X y volvió el día X) no cuentan como superposición.
       AND "desde" < COALESCE(${p.hasta}::date, 'infinity'::date)
       AND COALESCE("hasta", 'infinity'::date) > ${p.desde}::date
     LIMIT 1`;
  if (filas.length > 0) {
    const f = filas[0];
    throw new BadRequestException(
      `Ya estuvo en ese puesto ${f.hasta ? `del ${f.desde} al ${f.hasta}` : `desde el ${f.desde} y sigue allí`}: los períodos de un mismo puesto no pueden superponerse. Ajusta las fechas.`,
    );
  }
}

/** Antes de quitar a alguien de un puesto con una fecha «Hasta»: no puede ser anterior a su «Desde» de ese puesto. */
export async function validarCierre(
  db: DbHistorial,
  p: { companyId: number; puestoId: number; claves: string[]; hasta: string },
): Promise<void> {
  const claves = [...new Set(p.claves.map((c) => c.trim()).filter(Boolean))];
  if (claves.length === 0) return;
  const abiertas = await db.$queryRaw<{ desde: string }[]>`
    SELECT to_char(max("desde"), 'YYYY-MM-DD') AS "desde" FROM "PersonaPuestoHistorial"
     WHERE "companyId" = ${p.companyId} AND "puestoId" = ${p.puestoId} AND "hasta" IS NULL AND "clave" = ANY(${claves}::text[])`;
  const desde = abiertas[0]?.desde;
  if (desde) validarHastaDesde(desde, p.hasta);
}

export interface FilaHistorialCompleta extends FilaHistorialPuesto {
  clave: string;
  opGuardiaId: number | null;
  contratoId: number | null;
}

/** Una fila del historial, solo si es de esta persona (por su id en el listado o por cualquiera de sus claves) y de esta empresa. */
export async function obtenerFilaHistorial(
  db: DbHistorial,
  p: { companyId: number; personaId: number; claves: string[]; filaId: number },
): Promise<FilaHistorialCompleta> {
  const claves = [...new Set(p.claves.map((c) => c.trim()).filter(Boolean))];
  const f = (
    await db.$queryRaw<FilaHistorialCompleta[]>`
      SELECT "id", "clave", "opGuardiaId", "contratoId", "entidad", "contrato", "puesto", to_char("desde", 'YYYY-MM-DD') AS "desde",
             to_char("hasta", 'YYYY-MM-DD') AS "hasta", "desdeAproximado", "origen", "puestoId"
        FROM "PersonaPuestoHistorial"
       WHERE "id" = ${p.filaId} AND "companyId" = ${p.companyId} AND ("opGuardiaId" = ${p.personaId} OR "clave" = ANY(${claves}::text[]))`
  )[0];
  if (!f) throw new NotFoundException('No se encontró esa fila del historial.');
  return f;
}

/** Cambia las fechas de una fila. Corregir el «Desde» lo deja de marcar como aproximado. */
export async function actualizarFechasHistorial(
  db: DbHistorial,
  p: { companyId: number; filaId: number; desde: string; hasta: string | null },
): Promise<void> {
  await db.$executeRaw`
    UPDATE "PersonaPuestoHistorial" SET "desde" = ${p.desde}::date, "hasta" = ${p.hasta}::date, "desdeAproximado" = false
     WHERE "id" = ${p.filaId} AND "companyId" = ${p.companyId}`;
}

/** Un puesto pasado anotado a mano (origen MANUAL). `puesto.puestoId` es del catálogo, o null con el texto libre. */
export async function crearFilaManual(
  db: DbHistorial,
  p: { companyId: number; clave: string; personaId: number; puesto: PuestoDeFila & { contratoId?: number | null; entidadId?: number | null }; desde: string; hasta: string; userId?: number | null },
): Promise<void> {
  await db.$executeRaw`
    INSERT INTO "PersonaPuestoHistorial"
      ("companyId", "clave", "opGuardiaId", "puestoId", "contratoId", "entidadId", "entidad", "contrato", "puesto", "desde", "hasta", "origen", "creadoPor")
    VALUES (${p.companyId}, ${p.clave}, ${p.personaId}, ${p.puesto.puestoId}, ${p.puesto.contratoId ?? null}, ${p.puesto.entidadId ?? null},
            ${p.puesto.entidad}, ${p.puesto.contrato}, ${p.puesto.puesto}, ${p.desde}::date, ${p.hasta}::date, 'MANUAL', ${p.userId ?? null})`;
}

/** Borra una fila: solo las anotadas a mano. Las que genera el sistema (al asignar o quitar) se corrigen, no se borran. */
export async function borrarFilaManual(db: DbHistorial, p: { companyId: number; filaId: number }): Promise<void> {
  await db.$executeRaw`DELETE FROM "PersonaPuestoHistorial" WHERE "id" = ${p.filaId} AND "companyId" = ${p.companyId} AND "origen" = 'MANUAL'`;
}
