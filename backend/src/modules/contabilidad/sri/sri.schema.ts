/** Tabla del emisor ante el SRI por empresa (historica: desde 2026-12-14 la fuente de verdad es ContabEmisor, ver emisores.schema.ts; esta tabla solo sirve para sembrar el primer emisor). */
export const SRI_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "ContabSriConfig" (
    "companyId" INTEGER NOT NULL,
    "ambiente" INTEGER NOT NULL DEFAULT 1,
    "razonSocial" TEXT NOT NULL DEFAULT '',
    "nombreComercial" TEXT NOT NULL DEFAULT '',
    "ruc" TEXT NOT NULL DEFAULT '',
    "dirMatriz" TEXT NOT NULL DEFAULT '',
    "dirEstablecimiento" TEXT NOT NULL DEFAULT '',
    "obligadoContabilidad" BOOLEAN NOT NULL DEFAULT false,
    "contribuyenteEspecial" TEXT NOT NULL DEFAULT '',
    "contribuyenteRimpe" TEXT NOT NULL DEFAULT '',
    "agenteRetencion" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabSriConfig_pkey" PRIMARY KEY ("companyId")
  )`,
  // Certificado .p12 de la empresa, cifrado (ver sri-cifrado.util.ts). Columnas aditivas y nulas.
  `ALTER TABLE "ContabSriConfig" ADD COLUMN IF NOT EXISTS "certP12Enc" TEXT`,
  `ALTER TABLE "ContabSriConfig" ADD COLUMN IF NOT EXISTS "certClaveEnc" TEXT`,
  `ALTER TABLE "ContabSriConfig" ADD COLUMN IF NOT EXISTS "certNombreArchivo" TEXT`,
  `ALTER TABLE "ContabSriConfig" ADD COLUMN IF NOT EXISTS "certTitular" TEXT`,
  `ALTER TABLE "ContabSriConfig" ADD COLUMN IF NOT EXISTS "certVenceEl" TIMESTAMPTZ`,
  `ALTER TABLE "ContabSriConfig" ADD COLUMN IF NOT EXISTS "certSubidoEl" TIMESTAMPTZ`,
  `DO $$ BEGIN
    ALTER TABLE "ContabSriConfig" ADD CONSTRAINT "ContabSriConfig_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
];
