-- Referencia (2026-12-08): el despliegue no corre migraciones; estas columnas se crean al arrancar
-- con src/prisma/rrhh-plantillas-datos.schema.ts. Solo aditivas y nulables.
ALTER TABLE "ContractTemplate" ADD COLUMN IF NOT EXISTS "ciudadFirma" TEXT;
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "ruc" TEXT;
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "representanteLegal" TEXT;
ALTER TABLE "ContractTemplate" ADD COLUMN IF NOT EXISTS "datosContrato" JSONB NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS "ContractDataDefinition" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "sistemaCode" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "order" INTEGER NOT NULL DEFAULT 0,
    "valorHabitual" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContractDataDefinition_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ContractDataDefinition_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "ContractDataDefinition_companyId_key_key" ON "ContractDataDefinition"("companyId", "key");

-- Tipo y opciones de los datos propios (2026-12-08).
ALTER TABLE "ContractDataDefinition" ADD COLUMN IF NOT EXISTS "tipo" TEXT NOT NULL DEFAULT 'TEXTO';
ALTER TABLE "ContractDataDefinition" ADD COLUMN IF NOT EXISTS "opciones" JSONB;
