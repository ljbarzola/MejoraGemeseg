/**
 * Tabla "LicenciaRenovacion": licencias de software con fecha de renovación y aviso (p. ej. el software contable:
 * Matriz en enero, sucursal en marzo, otra empresa en abril).
 *
 * Por qué una tabla aparte: `Tool`/`ToolAssignment` no guardan vencimiento y el despliegue no corre migraciones
 * ni se edita `schema.prisma` por esto, así que se crea al arrancar (idempotente, aditiva; `ToolsService.onModuleInit`)
 * y se lee con SQL directo. No toca las tablas existentes. Una sentencia por llamada (adaptador de Prisma).
 */
export const LICENCIA_RENOVACION_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "LicenciaRenovacion" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "empresa" TEXT,
    "renovacion" DATE NOT NULL,
    "avisoDias" INTEGER NOT NULL DEFAULT 30,
    "notas" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LicenciaRenovacion_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "LicenciaRenovacion_companyId_renovacion_idx" ON "LicenciaRenovacion"("companyId", "renovacion")`,
];
