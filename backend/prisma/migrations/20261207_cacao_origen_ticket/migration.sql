-- 2026-12-07: origen del ticket de la recepción (MANUAL | IMPORTED | SCANNED) y registro de correcciones
-- de una recepción protegida. Idempotente. El despliegue NO corre migraciones, pero el servidor lo aplica
-- solo al arrancar (cacao-config.schema.ts); este archivo es el registro / para quien lo aplique a mano.

ALTER TABLE IF EXISTS "CacaoReception" ADD COLUMN IF NOT EXISTS "origin" TEXT DEFAULT 'MANUAL';

CREATE TABLE IF NOT EXISTS "CacaoReceptionCorrection" (
  "id" SERIAL NOT NULL,
  "companyId" INTEGER NOT NULL,
  "receptionId" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "tareBefore" DOUBLE PRECISION NOT NULL,
  "tareAfter" DOUBLE PRECISION NOT NULL,
  "netBefore" DOUBLE PRECISION NOT NULL,
  "netAfter" DOUBLE PRECISION NOT NULL,
  "humidityBefore" DOUBLE PRECISION NOT NULL,
  "humidityAfter" DOUBLE PRECISION NOT NULL,
  "impuritiesBefore" DOUBLE PRECISION NOT NULL,
  "impuritiesAfter" DOUBLE PRECISION NOT NULL,
  "createdBy" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CacaoReceptionCorrection_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CacaoReceptionCorrection_receptionId_idx" ON "CacaoReceptionCorrection" ("receptionId");
