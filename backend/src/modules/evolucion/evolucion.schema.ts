/**
 * Tablas de los históricos de evolución (2026-12-15). Tablas NUEVAS sin modelo de Prisma (el despliegue no corre
 * migraciones): se aseguran al arrancar. Todo es aditivo; no cambia ninguna tabla existente.
 *
 * - `KpiFotoMensual`: una fila por (empresa, módulo, clave, mes, dimensión). `origen` = FOTO (se anotó ese mes) o
 *   RECONSTRUIDO (se calculó después con la información de hoy). Sirve para lo que no tiene historia y para
 *   congelar el cierre de lo reconstruible pero editable.
 * - `TareaCompletada`: cuándo se completó cada tarea (la tabla Task solo guarda `updatedAt`). La llena un
 *   disparador de Postgres que NUNCA bloquea el cambio de estado (cualquier error se traga). Las tareas que ya
 *   estaban completadas se anotan una vez con su `updatedAt` como aproximación (origen RECONSTRUIDO).
 */
export const EVOLUCION_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "KpiFotoMensual" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "modulo" TEXT NOT NULL,
    "clave" TEXT NOT NULL,
    "mes" TEXT NOT NULL,
    "dimension" TEXT NOT NULL DEFAULT '',
    "valor" DOUBLE PRECISION NOT NULL,
    "extra" JSONB,
    "origen" TEXT NOT NULL DEFAULT 'FOTO',
    "creadoAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "KpiFotoMensual_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "KpiFotoMensual_unica_idx" ON "KpiFotoMensual"("companyId", "modulo", "clave", "mes", "dimension")`,
  `CREATE TABLE IF NOT EXISTS "TareaCompletada" (
    "id" SERIAL NOT NULL,
    "taskId" INTEGER NOT NULL,
    "companyId" INTEGER,
    "completadaAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "origen" TEXT NOT NULL DEFAULT 'EVENTO',
    CONSTRAINT "TareaCompletada_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "TareaCompletada_company_idx" ON "TareaCompletada"("companyId", "completadaAt")`,
  `CREATE INDEX IF NOT EXISTS "TareaCompletada_task_idx" ON "TareaCompletada"("taskId")`,
  `CREATE OR REPLACE FUNCTION "fn_tarea_completada"() RETURNS trigger AS $fn$
  BEGIN
    BEGIN
      IF NEW."status"::text = 'DONE' AND (TG_OP = 'INSERT' OR OLD."status"::text IS DISTINCT FROM 'DONE') THEN
        INSERT INTO "TareaCompletada" ("taskId", "companyId", "completadaAt", "origen")
        VALUES (
          NEW."id",
          COALESCE(
            (SELECT u."companyId" FROM "Project" p JOIN "User" u ON u."id" = p."createdById" WHERE p."id" = NEW."projectId"),
            (SELECT u."companyId" FROM "User" u WHERE u."id" = NEW."createdById")
          ),
          CURRENT_TIMESTAMP, 'EVENTO');
      END IF;
    EXCEPTION WHEN OTHERS THEN
      NULL; -- registrar la fecha nunca debe impedir guardar la tarea
    END;
    RETURN NEW;
  END
  $fn$ LANGUAGE plpgsql`,
  `DROP TRIGGER IF EXISTS "trg_tarea_completada" ON "Task"`,
  `CREATE TRIGGER "trg_tarea_completada" AFTER INSERT OR UPDATE OF "status" ON "Task"
    FOR EACH ROW EXECUTE FUNCTION "fn_tarea_completada"()`,
  // Una sola vez: tareas ya completadas, con su última modificación como fecha aproximada.
  `INSERT INTO "TareaCompletada" ("taskId", "companyId", "completadaAt", "origen")
    SELECT t."id",
      COALESCE(
        (SELECT u."companyId" FROM "Project" p JOIN "User" u ON u."id" = p."createdById" WHERE p."id" = t."projectId"),
        (SELECT u."companyId" FROM "User" u WHERE u."id" = t."createdById")),
      t."updatedAt", 'RECONSTRUIDO'
    FROM "Task" t
    WHERE t."status"::text = 'DONE' AND NOT EXISTS (SELECT 1 FROM "TareaCompletada" c WHERE c."taskId" = t."id")`,
];
