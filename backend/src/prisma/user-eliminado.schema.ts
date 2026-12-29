// «Eliminar» un usuario con historial (2026-12-29): la fila no se puede borrar sin romper tareas, contratos,
// cotizaciones… así que queda marcada con la fecha. Igual que `phone` (user-phone.schema.ts), la columna está en
// schema.prisma y Prisma la pide en cada consulta de User: se asegura aquí, al conectar, antes que cualquier otro
// módulo. Aditiva y opcional: un deploy anterior sigue funcionando con la columna ya creada.
export const USER_ELIMINADO_DDL = [
  'ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "eliminadoEn" TIMESTAMP(3)',
];
