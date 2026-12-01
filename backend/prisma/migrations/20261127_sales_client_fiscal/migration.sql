-- Referencia: las columnas se crean al arrancar (src/prisma/sales-client-fiscal.schema.ts). Aditivo y nulo.
ALTER TABLE "SalesClient" ADD COLUMN IF NOT EXISTS "tipoIdentificacion" TEXT;
ALTER TABLE "SalesClient" ADD COLUMN IF NOT EXISTS "razonSocial" TEXT;
ALTER TABLE "SalesClient" ADD COLUMN IF NOT EXISTS "emailFacturacion" TEXT;
