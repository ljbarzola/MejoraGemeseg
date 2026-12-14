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
export type OrigenHistorial = 'FICHA_RRHH' | 'FICHA_OPERACIONES' | 'EDITAR_ASIGNAR' | 'IMPORTACION' | 'CARGA_INICIAL' | 'PUESTO_ELIMINADO';

export interface FilaHistorialPuesto {
  id: number;
  entidad: string;
  contrato: string;
  puesto: string;
  desde: string;
  hasta: string | null;
  desdeAproximado: boolean;
  origen: string;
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
  p: { companyId: number; puestoId: number; claves: string[]; origen: OrigenHistorial; userId?: number | null },
): Promise<void> {
  const claves = [...new Set(p.claves.map((c) => c.trim()).filter(Boolean))];
  if (claves.length === 0) return;
  const hoy = hoyEcuador();
  await db.$executeRaw`
    UPDATE "PersonaPuestoHistorial"
       SET "hasta" = GREATEST(${hoy}::date, "desde"), "origenCierre" = ${p.origen}, "cerradoPor" = ${p.userId ?? null}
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
    SELECT "id", "entidad", "contrato", "puesto", to_char("desde", 'YYYY-MM-DD') AS "desde", to_char("hasta", 'YYYY-MM-DD') AS "hasta",
           "desdeAproximado", "origen"
      FROM "PersonaPuestoHistorial"
     WHERE "companyId" = ${p.companyId} AND ("opGuardiaId" = ${p.personaId} OR "clave" = ANY(${claves}::text[]))
     ORDER BY ("hasta" IS NULL) DESC, "desde" DESC, "id" DESC`;
}
