/**
 * Documentos para el cliente (2026-12-03, Fase D): control de documentos (BASC/ISO), envío automático al llegar y más
 * datos en el historial de envíos. Se crea al arrancar, sin migraciones, y todo es aditivo: columnas nuevas con valor por
 * defecto o nulas en tablas que ya existen (un deploy anterior sigue funcionando con ellas). Estas tablas no tienen
 * modelo de Prisma: se usan con SQL. Va DESPUÉS de CUSTODIAS_CONFIG_DDL (que crea CustodiaConfig y CustodiaEnvio).
 */
export const CUSTODIAS_DOCUMENTOS_DDL: string[] = [
  // Código, versión y vigencia por documento: {"GUIA":{codigo,version,vigenteDesde,mostrar},"TRAZABILIDAD":{…}}. Nulo = vacío.
  `ALTER TABLE "CustodiaConfig" ADD COLUMN IF NOT EXISTS "controlDocumentos" JSONB`,
  // Al llegar el viaje, el servidor envía solo los documentos al cliente.
  `ALTER TABLE "CustodiaConfig" ADD COLUMN IF NOT EXISTS "envioAutomaticoLlegada" BOOLEAN NOT NULL DEFAULT true`,
  // Cuáles: ["GUIA","TRAZABILIDAD"]. Nulo = los dos.
  `ALTER TABLE "CustodiaConfig" ADD COLUMN IF NOT EXISTS "documentosAutomaticos" JSONB`,
  `ALTER TABLE "CustodiaConfig" ADD COLUMN IF NOT EXISTS "incluirNoRealizadasAutomatico" BOOLEAN NOT NULL DEFAULT false`,

  // Historial de envíos: qué documentos llevó, si lo mandó el servidor y cómo terminó.
  `ALTER TABLE "CustodiaEnvio" ADD COLUMN IF NOT EXISTS "documentos" JSONB`,
  `ALTER TABLE "CustodiaEnvio" ADD COLUMN IF NOT EXISTS "incluirNoRealizadas" BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE "CustodiaEnvio" ADD COLUMN IF NOT EXISTS "automatico" BOOLEAN NOT NULL DEFAULT false`,
  // ENVIADO | ERROR | SIN_DESTINATARIO | OMITIDO_LOCAL | PENDIENTE. Nulo en los envíos anteriores (se deduce de «ok»).
  `ALTER TABLE "CustodiaEnvio" ADD COLUMN IF NOT EXISTS "estado" TEXT`,
  // Un solo envío automático por viaje: así repetir el evento de llegada nunca manda dos correos.
  `CREATE UNIQUE INDEX IF NOT EXISTS "CustodiaEnvio_automatico_custodiaId_key" ON "CustodiaEnvio"("custodiaId") WHERE "automatico" = true`,
];
