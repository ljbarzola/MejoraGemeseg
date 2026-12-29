/**
 * Tablas del módulo «Documentos» (2026-12-18): documentos de la empresa que vencen o se renuevan (permisos, pólizas, convenio
 * marco…). El despliegue no corre migraciones: el módulo ejecuta esto al arrancar (mismo mecanismo que
 * cp-entregas-entidad-libre.schema.ts). Todo es nuevo y aditivo: nada previo lo lee y no se borra nada. Sin modelo Prisma
 * (SQL directo). Estas tablas nunca llegaron a producción (antes se llamaban DocEmpresaDocumento / DocEmpresaVersion).
 *
 *  - DocTipo: catálogo reutilizable por empresa; cualquiera que pida documentos puede crear un tipo.
 *  - DocDocumento: un documento vivo (tipo + a qué aplica: empresa, provincia, entidad o arma).
 *  - DocVersion: una fila por archivo, enlace o nota entregados. La vigente es la `esActual`; las demás son «Versiones anteriores».
 *  - DocConfig: el límite de puestos antiguo de «Por provincia»; desde 2026-12-29 es un dato de cada tipo (`desdePuestos`).
 */
export const DOCUMENTOS_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "DocTipo" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "alcance" TEXT NOT NULL DEFAULT 'GENERAL',
    "vence" BOOLEAN NOT NULL DEFAULT true,
    "vigenciaMeses" INTEGER,
    "diasRenovar" INTEGER NOT NULL DEFAULT 90,
    "diasAviso" TEXT NOT NULL DEFAULT '90,60,30',
    "exigeArchivo" BOOLEAN NOT NULL DEFAULT false,
    "enlaceVerificar" TEXT,
    "esencial" BOOLEAN NOT NULL DEFAULT false,
    "descripcion" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creadoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DocTipo_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "DocTipo_companyId_codigo_key" ON "DocTipo"("companyId", "codigo")`,

  `CREATE TABLE IF NOT EXISTS "DocDocumento" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "tipoId" INTEGER NOT NULL,
    "nombre" TEXT,
    "alcance" TEXT NOT NULL DEFAULT 'GENERAL',
    "provincia" TEXT,
    "entidadId" INTEGER,
    "entidadNombre" TEXT,
    "armaId" INTEGER,
    "armaSerie" TEXT,
    "numero" TEXT,
    "emisor" TEXT,
    "emitidoEl" DATE,
    "venceEl" DATE,
    "responsableId" INTEGER,
    "notas" TEXT,
    "hitosAvisados" TEXT[] NOT NULL DEFAULT '{}',
    "archivado" BOOLEAN NOT NULL DEFAULT false,
    "creadoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DocDocumento_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DocDocumento_tipoId_fkey" FOREIGN KEY ("tipoId") REFERENCES "DocTipo"("id") ON DELETE RESTRICT ON UPDATE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS "DocDocumento_companyId_idx" ON "DocDocumento"("companyId", "archivado")`,
  `CREATE INDEX IF NOT EXISTS "DocDocumento_tipoId_idx" ON "DocDocumento"("tipoId")`,
  `CREATE INDEX IF NOT EXISTS "DocDocumento_entidadId_idx" ON "DocDocumento"("entidadId")`,

  `CREATE TABLE IF NOT EXISTS "DocVersion" (
    "id" SERIAL NOT NULL,
    "documentoId" INTEGER NOT NULL,
    "companyId" INTEGER NOT NULL,
    "numero" TEXT,
    "emitidoEl" DATE,
    "venceEl" DATE,
    "archivoNombre" TEXT,
    "archivoMime" TEXT,
    "driveFileId" TEXT,
    "driveUrl" TEXT,
    "enlace" TEXT,
    "nota" TEXT,
    "pedidoId" INTEGER,
    "subidoPorNombre" TEXT,
    "esActual" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DocVersion_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "DocVersion_documentoId_fkey" FOREIGN KEY ("documentoId") REFERENCES "DocDocumento"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS "DocVersion_documentoId_idx" ON "DocVersion"("documentoId", "esActual")`,

  `CREATE TABLE IF NOT EXISTS "DocConfig" (
    "companyId" INTEGER NOT NULL,
    "umbralPuestos" INTEGER NOT NULL DEFAULT 10,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DocConfig_pkey" PRIMARY KEY ("companyId")
  )`,
  // «Renovar desde» propio del documento (2026-12-18, Nuevo unificado): si está vacío se usa el del tipo (días antes de vencer).
  'ALTER TABLE "DocDocumento" ADD COLUMN IF NOT EXISTS "renovarDesde" DATE',
  // «Se exige desde N puestos» (2026-12-29): vacío = siempre. El relleno corre una sola vez, al crear la columna (así lo
  // que después se deje vacío no se vuelve a pisar): la sucursal hereda el límite que la empresa tenía (10 si no lo cambió).
  `DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'DocTipo' AND column_name = 'desdePuestos') THEN
      ALTER TABLE "DocTipo" ADD COLUMN "desdePuestos" INTEGER;
      UPDATE "DocTipo" t SET "desdePuestos" = COALESCE((SELECT c."umbralPuestos" FROM "DocConfig" c WHERE c."companyId" = t."companyId"), 10)
      WHERE t."codigo" = 'SUCURSAL';
    END IF;
  END $$`,
  // «También cubre a» (2026-12-29): tener vigente este tipo de provincia evita que falte el otro. Igual que arriba, el valor
  // por defecto (la sucursal cubre a la agencia) se pone una sola vez, al crear la columna.
  `DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'DocTipo' AND column_name = 'cubreATipoId') THEN
      ALTER TABLE "DocTipo" ADD COLUMN "cubreATipoId" INTEGER;
      UPDATE "DocTipo" s SET "cubreATipoId" = a."id" FROM "DocTipo" a
      WHERE s."codigo" = 'SUCURSAL' AND a."codigo" = 'AGENCIA' AND a."companyId" = s."companyId";
    END IF;
  END $$`,
];
