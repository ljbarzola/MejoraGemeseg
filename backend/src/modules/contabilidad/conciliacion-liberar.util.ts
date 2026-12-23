import { Prisma } from '@prisma/client';
import type { TipoPareja } from './conciliacion.util';

type Db = Pick<Prisma.TransactionClient, '$queryRaw' | '$executeRaw'>;

/**
 * Cuando se deshace o anula un cobro, un pago o una reposición que ya estaba conciliado con el banco, el movimiento del
 * banco vuelve a «pendiente» y sus parejas se sueltan: así la Conciliación y el Dashboard dejan de contar ese dinero.
 * `idsSql` es la consulta que devuelve los ids de las parejas que se van a borrar (se llama ANTES de borrarlas).
 * Devuelve cuántos movimientos del banco quedaron pendientes.
 */
export async function liberarConciliacion(db: Db, companyId: number, tipo: TipoPareja, idsSql: Prisma.Sql): Promise<number> {
  const movs = await db.$queryRaw<{ movId: number }[]>`
    SELECT DISTINCT k."movId" FROM "ContabConciliacion" k
    WHERE k."companyId" = ${companyId} AND k."tipo" = ${tipo} AND k."parejaId" IN (${idsSql})`;
  const ids = movs.map((m) => m.movId);
  if (ids.length === 0) return 0;
  await db.$executeRaw`DELETE FROM "ContabConciliacion" WHERE "companyId" = ${companyId} AND "movId" = ANY(${ids}::int[])`;
  await db.$executeRaw`
    UPDATE "ContabExtractoMov" SET "estado" = 'PENDIENTE', "nota" = '', "conciliadoPor" = NULL, "conciliadoAt" = NULL
    WHERE "companyId" = ${companyId} AND "id" = ANY(${ids}::int[])`;
  return ids.length;
}

/** Fragmento SQL: «esta pareja está conciliada con un movimiento del banco» (para avisar antes de deshacerla). */
export const conciliadaSql = (tipo: TipoPareja, columnaId: Prisma.Sql) =>
  Prisma.sql`EXISTS (SELECT 1 FROM "ContabConciliacion" k WHERE k."tipo" = ${tipo} AND k."parejaId" = ${columnaId})`;
