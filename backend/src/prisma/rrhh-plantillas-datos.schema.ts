// Datos para las plantillas de documentos de RRHH (2026-12-08): ciudad de firma y datos propios del
// contrato de cada plantilla, RUC / representante legal de la empresa, y la tabla de datos del contrato
// configurables por empresa. `ContractTemplate` y `Company` ya existen en producción y el despliegue no
// corre migraciones; Prisma pide TODAS las columnas del modelo en cada consulta, así que las columnas
// nuevas se aseguran aquí, antes de que arranque cualquier otro módulo. Son solo aditivas y opcionales
// (vacías = la variable sale en blanco): un deploy anterior sigue funcionando con las columnas ya creadas.
export const RRHH_PLANTILLAS_DATOS_DDL = [
  'ALTER TABLE "ContractTemplate" ADD COLUMN IF NOT EXISTS "ciudadFirma" TEXT',
  'ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "ruc" TEXT',
  'ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "representanteLegal" TEXT',
  // Valor de los datos propios del contrato en cada plantilla: { [key]: texto }.
  `ALTER TABLE "ContractTemplate" ADD COLUMN IF NOT EXISTS "datosContrato" JSONB NOT NULL DEFAULT '{}'`,
  // Datos del contrato configurables por empresa (ContractDataDefinition). Tabla nueva: solo la lee código
  // nuevo. Se protege con `to_regclass` porque en una base nueva `Company` la crea `prisma db push` DESPUÉS de
  // este paso (ahí la tabla ya viene del modelo). Mismos nombres de constraint que usa Prisma.
  `DO $$ BEGIN
    IF to_regclass('"Company"') IS NOT NULL THEN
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
    END IF;
  END $$`,
  // Valor habitual de un dato propio (se agregó después de crear la tabla en algunas bases).
  `DO $$ BEGIN
    IF to_regclass('"ContractDataDefinition"') IS NOT NULL THEN
      ALTER TABLE "ContractDataDefinition" ADD COLUMN IF NOT EXISTS "valorHabitual" TEXT;
    END IF;
  END $$`,
  // Tipo de un dato propio (texto, número, fecha, lista…) y las opciones si es lista (2026-12-08). Los que
  // ya existían quedan como texto, que acepta cualquier valor: ninguno deja de encajar.
  `DO $$ BEGIN
    IF to_regclass('"ContractDataDefinition"') IS NOT NULL THEN
      ALTER TABLE "ContractDataDefinition" ADD COLUMN IF NOT EXISTS "tipo" TEXT NOT NULL DEFAULT 'TEXTO';
      ALTER TABLE "ContractDataDefinition" ADD COLUMN IF NOT EXISTS "opciones" JSONB;
    END IF;
  END $$`,
];
