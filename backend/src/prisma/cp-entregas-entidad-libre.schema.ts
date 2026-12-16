// «Otra entidad» en Por entregar › Nuevo documento (2026-12-16): un pedido puede hacerse a nombre de una entidad que no está
// registrada (p. ej. una subasta en la que se quiere participar). El nombre escrito vive solo en la solicitud
// (CPSolicitudMensual.entidadNombre) y `entidadId` pasa a ser opcional. No crea entidad, ni carpeta en Drive, ni cuenta en el
// dashboard. CPSolicitudMensual ya existe en producción y el despliegue no corre migraciones: se asegura al arrancar (ver
// user-phone.schema.ts). Solo aditivo: columnas nulables y quitar el NOT NULL de entidadId (nada se borra ni se reescribe).
export const CP_ENTREGAS_ENTIDAD_LIBRE_DDL = [
  'ALTER TABLE "CPSolicitudMensual" ADD COLUMN IF NOT EXISTS "entidadNombre" TEXT',
  'ALTER TABLE "CPSolicitudMensual" ADD COLUMN IF NOT EXISTS "motivo" TEXT',
  'ALTER TABLE "CPSolicitudMensual" ALTER COLUMN "entidadId" DROP NOT NULL',
];
