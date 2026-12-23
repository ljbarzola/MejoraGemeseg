/**
 * Tablas de la Conciliación bancaria (2026-12-09). NUEVAS, sin modelo de Prisma (el despliegue no corre migraciones):
 * se aseguran al arrancar y se leen/escriben con SQL directo.
 *
 * - `ContabExtracto`: un estado de cuenta subido (archivo, banco, rango de fechas).
 * - `ContabExtractoMov`: cada movimiento del banco; `monto` con signo (crédito + / débito −).
 * - `ContabConciliacion`: con qué cobro o pago se emparejó (varias filas si un movimiento paga varias cosas).
 *   Un cobro o pago solo puede estar emparejado una vez (índice único). NADA de esto modifica los cobros ni los pagos.
 */
export const CONCILIACION_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "ContabExtracto" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL DEFAULT '',
    "banco" TEXT NOT NULL DEFAULT '',
    "cuenta" TEXT NOT NULL DEFAULT '',
    "desde" DATE,
    "hasta" DATE,
    "createdBy" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabExtracto_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "ContabExtracto_company_idx" ON "ContabExtracto"("companyId", "createdAt")`,
  `CREATE TABLE IF NOT EXISTS "ContabExtractoMov" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "extractoId" INTEGER NOT NULL,
    "fila" INTEGER NOT NULL DEFAULT 0,
    "fecha" DATE NOT NULL,
    "descripcion" TEXT NOT NULL DEFAULT '',
    "referencia" TEXT NOT NULL DEFAULT '',
    "monto" DECIMAL(14,2) NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "nota" TEXT NOT NULL DEFAULT '',
    "huella" TEXT NOT NULL,
    "conciliadoPor" INTEGER,
    "conciliadoAt" TIMESTAMPTZ,
    CONSTRAINT "ContabExtractoMov_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ContabExtractoMov_monto_check" CHECK ("monto" <> 0)
  )`,
  // 2026-12-22: nota libre del equipo en cualquier movimiento (distinta de la nota del «sin pareja»; no se borra al conciliar ni al deshacer).
  `ALTER TABLE "ContabExtractoMov" ADD COLUMN IF NOT EXISTS "notaLibre" TEXT`,
  `ALTER TABLE "ContabExtractoMov" ADD COLUMN IF NOT EXISTS "notaPor" INTEGER`,
  `ALTER TABLE "ContabExtractoMov" ADD COLUMN IF NOT EXISTS "notaAt" TIMESTAMPTZ`,
  // Una sola nota por movimiento: la antigua «nota del sin pareja» pasa a la nota libre (se copia una vez; no se borra nada).
  `UPDATE "ContabExtractoMov" SET "notaLibre" = "nota", "notaPor" = "conciliadoPor", "notaAt" = COALESCE("conciliadoAt", CURRENT_TIMESTAMP) WHERE "estado" = 'SIN_PAREJA' AND "nota" <> '' AND "notaLibre" IS NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabExtractoMov_huella_key" ON "ContabExtractoMov"("companyId", "huella")`,
  `CREATE INDEX IF NOT EXISTS "ContabExtractoMov_extracto_idx" ON "ContabExtractoMov"("extractoId")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabExtractoMov" ADD CONSTRAINT "ContabExtractoMov_extractoId_fkey"
      FOREIGN KEY ("extractoId") REFERENCES "ContabExtracto"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  `CREATE TABLE IF NOT EXISTS "ContabConciliacion" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "movId" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "parejaId" INTEGER NOT NULL,
    "monto" DECIMAL(14,2) NOT NULL,
    "creadoPor" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabConciliacion_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabConciliacion_pareja_key" ON "ContabConciliacion"("companyId", "tipo", "parejaId")`,
  `CREATE INDEX IF NOT EXISTS "ContabConciliacion_mov_idx" ON "ContabConciliacion"("movId")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabConciliacion" ADD CONSTRAINT "ContabConciliacion_movId_fkey"
      FOREIGN KEY ("movId") REFERENCES "ContabExtractoMov"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
];
