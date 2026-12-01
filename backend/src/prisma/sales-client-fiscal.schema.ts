// Datos fiscales del cliente de Ventas (2026-11-27), para la facturación propia de Contabilidad.
// El despliegue no corre migraciones y Prisma pide todas las columnas de SalesClient en cada
// consulta, así que se aseguran al arrancar. Aditivo y nulo por defecto: el servidor anterior
// sigue funcionando sin ellas.
export const SALES_CLIENT_FISCAL_DDL = [
  'ALTER TABLE "SalesClient" ADD COLUMN IF NOT EXISTS "tipoIdentificacion" TEXT',
  'ALTER TABLE "SalesClient" ADD COLUMN IF NOT EXISTS "razonSocial" TEXT',
  'ALTER TABLE "SalesClient" ADD COLUMN IF NOT EXISTS "emailFacturacion" TEXT',
];
