// Tipo de documento de cada plantilla de Documentación (2026-12-03): Contrato, Adenda, Garantía, Acta de entrega,
// Orden de compra u Otro (las mismas claves de ventas-documento-tipos.const.ts). Los documentos generados desde la
// plantilla heredan ese tipo.
// `SalesTemplate` ya existe en producción y el despliegue no corre migraciones; Prisma pide todas las columnas en cada
// consulta, así que la columna se asegura aquí. Es aditiva y opcional: un deploy anterior sigue funcionando.
// Se protege con `to_regclass` porque en una base nueva la tabla la crea el esquema de Ventas después de este paso.
export const SALES_TEMPLATE_TIPO_DDL = [
  `DO $$ BEGIN
    IF to_regclass('"SalesTemplate"') IS NOT NULL THEN
      ALTER TABLE "SalesTemplate" ADD COLUMN IF NOT EXISTS "documentType" TEXT;
    END IF;
  END $$`,
];
