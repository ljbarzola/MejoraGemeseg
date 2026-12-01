// Complejidad de una tarea (2026-11-26). El despliegue no corre migraciones y
// Prisma pide todas las columnas de Task en cada consulta, así que la columna
// se asegura al arrancar. Es aditiva y opcional: las tareas existentes quedan
// sin complejidad (NULL).
export const TASK_COMPLEJIDAD_DDL = [
  'ALTER TABLE "Task" ADD COLUMN IF NOT EXISTS "complexity" INTEGER',
];
