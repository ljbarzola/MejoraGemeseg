/**
 * Listado base de guardias de Operaciones y Custodias (2026-12-08): tabla NUEVA, propia de Operaciones, separada del
 * padrón de RRHH (EmployeeDriveFolder / Drive). Operaciones no depende de Drive ni de la ficha de RRHH; la cédula es la
 * clave para unir ambos listados en el futuro. El despliegue no corre migraciones: GuardiaModule la crea al arrancar.
 * Todo es aditivo (CREATE TABLE / INDEX IF NOT EXISTS); ninguna tabla existente cambia.
 *
 * - `cedula` es opcional (hay guardias que aún no tienen documento): único por empresa solo cuando existe.
 * - `area`: PUESTOS | CUSTODIAS | AMBOS (informativo y filtrable; no restringe a dónde se puede asignar).
 * - `origen`: MANUAL (alta a mano) | IMPORTADO (Excel) | SEMBRADO («Traer de puestos y viajes»).
 */
export const GUARDIAS_LISTADO_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "OpGuardia" (
    "id" SERIAL PRIMARY KEY,
    "companyId" INTEGER NOT NULL,
    "cedula" TEXT,
    "nombre" TEXT NOT NULL,
    "telefono" TEXT,
    "correo" TEXT,
    "area" TEXT NOT NULL DEFAULT 'AMBOS',
    "fechaIngreso" DATE,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "bajaEn" TIMESTAMPTZ(3),
    "bajaMotivo" TEXT,
    "notas" TEXT,
    "origen" TEXT NOT NULL DEFAULT 'MANUAL',
    "creadoPor" INTEGER,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "OpGuardia_company_cedula_idx" ON "OpGuardia"("companyId", "cedula") WHERE "cedula" IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS "OpGuardia_company_idx" ON "OpGuardia"("companyId")`,
];
