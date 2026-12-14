// «Por reasignar» (2026-12-14): cuando a una persona se la quita de un puesto desde su ficha, sus turnos de hoy en adelante NO se
// borran: quedan marcados para que Operaciones decida quién los cubre. La marca vive en CPHorarioCelda, tabla que producción ya
// tiene. Se lee y escribe solo con SQL (no está declarada en schema.prisma), así que una revisión anterior del servidor sigue
// funcionando con la columna ya creada. El despliegue no corre migraciones: se asegura al arrancar (ver user-phone.schema.ts).
// Solo aditivo, con valor por defecto.
export const CP_HORARIO_REASIGNAR_DDL = [
  'ALTER TABLE "CPHorarioCelda" ADD COLUMN IF NOT EXISTS "porReasignar" BOOLEAN NOT NULL DEFAULT false',
];
