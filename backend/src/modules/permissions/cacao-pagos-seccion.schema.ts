import { MIGRACION_DATOS_DDL, SQL_MARCAR_MIGRACION } from './operaciones-seccion.schema';

/**
 * Cacao separa el dinero del acopio (2026-12-18): la sección nueva CACAO_PAGOS gobierna liquidaciones,
 * anticipos, cuentas por pagar y por cobrar, fijaciones de precio, los reportes de dinero y la pestaña
 * «Dinero» del dashboard. CACAO queda para lo de acopio (proveedores, recepciones, lotes, inventario,
 * clientes, embarques y configuración).
 *
 * Es la misma jugada que CUSTODIAS (`asegurarSeccionCustodias`): para que nadie pierda acceso, UNA SOLA
 * VEZ (la marca queda en `MigracionDatos`; después, si alguien la apaga, no se vuelve a encender sola):
 *   1. CACAO_PAGOS se enciende en cada empresa que tiene CACAO (con su marca «fija para todos»).
 *   2. Cada persona con fila de permiso de CACAO recibe la misma fila (mismo nivel) para CACAO_PAGOS.
 *   3. Quien entraba a Cacao SIN fila (la sección era abierta por omisión) recibe una fila explícita de
 *      ver y escribir, porque CACAO_PAGOS es cerrada por omisión y, si no, perdería el dinero.
 * Es aditivo: solo inserta filas nuevas (`ON CONFLICT DO NOTHING`).
 */
export const MIGRACION_CACAO_PAGOS = 'cacao-pagos-seccion-2026-12';

export const SQL_EMPRESAS_CACAO_PAGOS = `INSERT INTO "CompanySection" ("companyId", "section", "fixedForAll")
  SELECT "companyId", 'CACAO_PAGOS', "fixedForAll"
  FROM "CompanySection"
  WHERE "section" = 'CACAO'
  ON CONFLICT ("companyId", "section") DO NOTHING`;

export const SQL_PERMISOS_CACAO_PAGOS = `INSERT INTO "UserPermission" ("userId", "section", "canView", "canWrite")
  SELECT "userId", 'CACAO_PAGOS', "canView", "canWrite"
  FROM "UserPermission"
  WHERE "section" = 'CACAO'
  ON CONFLICT ("userId", "section") DO NOTHING`;

export const SQL_PERMISOS_CACAO_PAGOS_SIN_FILA = `INSERT INTO "UserPermission" ("userId", "section", "canView", "canWrite")
  SELECT u."id", 'CACAO_PAGOS', true, true
  FROM "User" u
  JOIN "CompanySection" cs ON cs."companyId" = u."companyId" AND cs."section" = 'CACAO'
  WHERE NOT EXISTS (
    SELECT 1 FROM "UserPermission" p WHERE p."userId" = u."id" AND p."section" = 'CACAO'
  )
  ON CONFLICT ("userId", "section") DO NOTHING`;

interface PrismaCrudo {
  $executeRawUnsafe(sql: string, ...valores: unknown[]): Promise<number>;
  $transaction<T>(fn: (tx: PrismaCrudo) => Promise<T>): Promise<T>;
}

/** Devuelve true si la copia se hizo ahora, false si ya estaba hecha. */
export async function asegurarSeccionCacaoPagos(
  prisma: PrismaCrudo,
): Promise<boolean> {
  await prisma.$executeRawUnsafe(MIGRACION_DATOS_DDL);
  return prisma.$transaction(async (tx) => {
    const marcadas = await tx.$executeRawUnsafe(
      SQL_MARCAR_MIGRACION,
      MIGRACION_CACAO_PAGOS,
    );
    if (marcadas === 0) return false;
    await tx.$executeRawUnsafe(SQL_EMPRESAS_CACAO_PAGOS);
    await tx.$executeRawUnsafe(SQL_PERMISOS_CACAO_PAGOS);
    await tx.$executeRawUnsafe(SQL_PERMISOS_CACAO_PAGOS_SIN_FILA);
    return true;
  });
}
