// Pedir documento (2026-12-17): un pedido puede ser general de la empresa o de un proceso por participar (p. ej. una subasta),
// sin entidad registrada. El nombre del proceso vive solo en la solicitud (CPSolicitudMensual.entidadNombre) y `entidadId`
// pasa a ser opcional. No crea entidad, ni carpeta en Drive, ni cuenta en el
// dashboard. CPSolicitudMensual ya existe en producción y el despliegue no corre migraciones: se asegura al arrancar (ver
// user-phone.schema.ts). Solo aditivo: columnas nulables y quitar el NOT NULL de entidadId (nada se borra ni se reescribe).
export const CP_ENTREGAS_ENTIDAD_LIBRE_DDL = [
  'ALTER TABLE "CPSolicitudMensual" ADD COLUMN IF NOT EXISTS "entidadNombre" TEXT',
  'ALTER TABLE "CPSolicitudMensual" ALTER COLUMN "entidadId" DROP NOT NULL',
  // Pedidos de otras áreas (RRHH a Operaciones…): el área que pide (nulo = Contratación Pública) y quién pidió cada
  // documento (es quien lo aprueba o rechaza). Instantáneas sin FK.
  'ALTER TABLE "CPSolicitudMensual" ADD COLUMN IF NOT EXISTS "areaPide" TEXT',
  'ALTER TABLE "CPEntregaDocumento" ADD COLUMN IF NOT EXISTS "pedidoPorId" INTEGER',
  'ALTER TABLE "CPEntregaDocumento" ADD COLUMN IF NOT EXISTS "pedidoPorNombre" TEXT',
  // Recordatorio de un pedido que lleva días en borrador sin enviarse (2026-12-18): cuándo se le avisó a quien lo creó.
  'ALTER TABLE "CPSolicitudMensual" ADD COLUMN IF NOT EXISTS "recordatorioBorradorAt" TIMESTAMP(3)',
  // Documentos unidos a los pedidos (2026-12-18): de qué tipo es el documento pedido, a qué documento vivo se refiere (renovarlo
  // o usar el vigente), qué versión se usó o se creó al aprobar, y la nota cuando se entrega sin archivo (origen NOTA). Sin FK.
  'ALTER TABLE "CPEntregaDocumento" ADD COLUMN IF NOT EXISTS "tipoId" INTEGER',
  'ALTER TABLE "CPEntregaDocumento" ADD COLUMN IF NOT EXISTS "documentoId" INTEGER',
  'ALTER TABLE "CPEntregaDocumento" ADD COLUMN IF NOT EXISTS "versionId" INTEGER',
  'ALTER TABLE "CPEntregaDocumento" ADD COLUMN IF NOT EXISTS "notaEntrega" TEXT',
];
