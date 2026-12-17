/**
 * Plan de cuentas por empresa (2026-12-16, M-060).
 *
 * Cada empresa emisora (Gemeseg, Megamont, Adasmeg… = `ContabEmisor`) tiene su propio plan: el mismo código puede existir
 * en dos empresas con otro nombre. Todo es aditivo y se crea al arrancar (el despliegue no corre migraciones); sin modelo
 * de Prisma, se lee y escribe con SQL directo (`plan-cuentas.service.ts`).
 *
 *  - `ContabCuenta`: una fila por cuenta. `padreId` arma el árbol; `esGrupo` distingue las cuentas que solo agrupan de las
 *    de movimiento (las únicas donde se puede asignar un gasto). `activa` reemplaza al borrado: una cuenta no se elimina.
 *  - `ContabCuentaCategoria`: qué cuenta de movimiento usa cada categoría de gasto en cada empresa.
 *  - `ContabCuentaCambio`: historial por lote (un alta, una edición o una importación completa) con la foto de las cuentas
 *    antes y después; sirve para «Deshacer» el último cambio.
 */
export const PLAN_CUENTAS_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "ContabCuenta" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "emisorId" INTEGER NOT NULL,
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "nivel" INTEGER NOT NULL DEFAULT 1,
    "padreId" INTEGER,
    "esGrupo" BOOLEAN NOT NULL DEFAULT FALSE,
    "activa" BOOLEAN NOT NULL DEFAULT TRUE,
    "clase" TEXT,
    "createdBy" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabCuenta_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabCuenta_codigo_key" ON "ContabCuenta"("emisorId", "codigo")`,
  `CREATE INDEX IF NOT EXISTS "ContabCuenta_padre_idx" ON "ContabCuenta"("emisorId", "padreId")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabCuenta" ADD CONSTRAINT "ContabCuenta_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "ContabCuenta" ADD CONSTRAINT "ContabCuenta_emisorId_fkey"
      FOREIGN KEY ("emisorId") REFERENCES "ContabEmisor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "ContabCuenta" ADD CONSTRAINT "ContabCuenta_padreId_fkey"
      FOREIGN KEY ("padreId") REFERENCES "ContabCuenta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,

  `CREATE TABLE IF NOT EXISTS "ContabCuentaCategoria" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "emisorId" INTEGER NOT NULL,
    "categoria" TEXT NOT NULL,
    "cuentaId" INTEGER NOT NULL,
    "updatedBy" INTEGER,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabCuentaCategoria_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabCuentaCategoria_key" ON "ContabCuentaCategoria"("emisorId", "categoria")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabCuentaCategoria" ADD CONSTRAINT "ContabCuentaCategoria_emisorId_fkey"
      FOREIGN KEY ("emisorId") REFERENCES "ContabEmisor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
  `DO $$ BEGIN
    ALTER TABLE "ContabCuentaCategoria" ADD CONSTRAINT "ContabCuentaCategoria_cuentaId_fkey"
      FOREIGN KEY ("cuentaId") REFERENCES "ContabCuenta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,

  `CREATE TABLE IF NOT EXISTS "ContabCuentaCambio" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "emisorId" INTEGER NOT NULL,
    "accion" TEXT NOT NULL,
    "resumen" TEXT NOT NULL DEFAULT '',
    "cambios" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "deshecho" BOOLEAN NOT NULL DEFAULT FALSE,
    "createdBy" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabCuentaCambio_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "ContabCuentaCambio_emisor_idx" ON "ContabCuentaCambio"("emisorId", "id")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabCuentaCambio" ADD CONSTRAINT "ContabCuentaCambio_emisorId_fkey"
      FOREIGN KEY ("emisorId") REFERENCES "ContabEmisor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  EXCEPTION WHEN duplicate_object THEN NULL; END $$`,
];
