// Papeles en una tarea y avance (2026-12-14). El despliegue no corre migraciones y Prisma
// pide todas las columnas de cada modelo en cada consulta, así que las dos columnas nuevas
// de tablas que ya existen se aseguran al arrancar (PrismaService.asegurarColumnas).
// Son aditivas y no rompen un deploy anterior:
//  - TaskAssignee.role: RESPONSABLE (la hace) o EN_COPIA (solo está al tanto). Con DEFAULT
//    'RESPONSABLE', todas las asignaciones que ya existen quedan como Responsables.
//  - Task.progress: avance 0-100, nulo = sin avance reportado.
// La tabla nueva TaskComment (historial) la crea TasksService.onModuleInit.
export const TASK_AVANCE_DDL = [
  `ALTER TABLE "TaskAssignee" ADD COLUMN IF NOT EXISTS "role" TEXT NOT NULL DEFAULT 'RESPONSABLE'`,
  'ALTER TABLE "Task" ADD COLUMN IF NOT EXISTS "progress" INTEGER',
];

/** Tabla del historial de la tarea (comentarios, avance y cambios). Idempotente. */
export const TASK_COMMENT_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "TaskComment" (
    "id" SERIAL NOT NULL,
    "taskId" INTEGER NOT NULL,
    "authorId" INTEGER NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'COMMENT',
    "text" TEXT,
    "progress" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TaskComment_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "TaskComment_taskId_createdAt_idx" ON "TaskComment"("taskId", "createdAt")`,
  `DO $$ BEGIN
    ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_taskId_fkey"
      FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  `DO $$ BEGIN
    ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_authorId_fkey"
      FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
];
