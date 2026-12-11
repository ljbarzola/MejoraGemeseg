// Sucursales de la numeración de cada plantilla de Documentación (2026-12-11): lista JSON de
// {clave, nombre, prefijo, ciudades}. NULL = nunca configurada; [] = quitadas a propósito (usa el prefijo único).
// `SalesTemplate` ya existe en producción y el despliegue no corre migraciones. La columna NO está en schema.prisma:
// se lee y escribe con SQL propio, así que un deploy anterior sigue funcionando sin ella. Aditiva y opcional.
// Se protege con `to_regclass` porque en una base nueva la tabla la crea otro paso del arranque.
export const SALES_TEMPLATE_SUCURSALES_DDL = [
  `DO $$ BEGIN
    IF to_regclass('"SalesTemplate"') IS NOT NULL THEN
      ALTER TABLE "SalesTemplate" ADD COLUMN IF NOT EXISTS "numberingBranches" JSONB;
    END IF;
  END $$`,
];
