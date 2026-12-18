/**
 * Tablas del módulo Permisos (permisos y habilitantes de la empresa: operación, armas, uniformes, convenio marco…).
 *
 * Mismo mecanismo que inventario.schema.ts: el despliegue no corre migraciones, así que OperacionesPermisosModule
 * lo ejecuta al arrancar. Cada sentencia es idempotente y va en su propia llamada. Todas las tablas son nuevas:
 * nada previo las lee. Sin modelo Prisma (se usa SQL directo).
 */
export const PERMISOS_DDL: string[] = [
  // Catálogo de tipos de permiso (editable por empresa; se precarga la primera vez que se abre la pantalla).
  `CREATE TABLE IF NOT EXISTS "OpPermisoTipo" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "ambito" TEXT NOT NULL DEFAULT 'EMPRESA',
    "vence" BOOLEAN NOT NULL DEFAULT true,
    "vigenciaMeses" INTEGER,
    "diasAviso" TEXT NOT NULL DEFAULT '90,60,30',
    "checklist" JSONB NOT NULL DEFAULT '[]',
    "informaSercop" BOOLEAN NOT NULL DEFAULT false,
    "dependeDeCodigo" TEXT,
    "descripcion" TEXT,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OpPermisoTipo_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "OpPermisoTipo_companyId_codigo_key" ON "OpPermisoTipo"("companyId", "codigo")`,

  `CREATE TABLE IF NOT EXISTS "OpPermiso" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "tipoId" INTEGER NOT NULL,
    "titulo" TEXT,
    "provincia" TEXT,
    "ubicacion" TEXT,
    "emisor" TEXT,
    "numero" TEXT,
    "emitidoEl" DATE,
    "venceEl" DATE,
    "responsableId" INTEGER,
    "enTramite" BOOLEAN NOT NULL DEFAULT false,
    "decision" TEXT NOT NULL DEFAULT 'POR_DECIDIR',
    "decisionMotivo" TEXT,
    "notas" TEXT,
    "archivoKey" TEXT,
    "archivoNombre" TEXT,
    "archivoMime" TEXT,
    "hitosAvisados" TEXT[] NOT NULL DEFAULT '{}',
    "archivado" BOOLEAN NOT NULL DEFAULT false,
    "creadoPorNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OpPermiso_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OpPermiso_tipoId_fkey" FOREIGN KEY ("tipoId") REFERENCES "OpPermisoTipo"("id") ON DELETE RESTRICT ON UPDATE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS "OpPermiso_companyId_idx" ON "OpPermiso"("companyId", "archivado")`,
  `CREATE INDEX IF NOT EXISTS "OpPermiso_tipoId_idx" ON "OpPermiso"("tipoId")`,

  // Qué se entregó y qué no, con comentario (un requisito por fila).
  `CREATE TABLE IF NOT EXISTS "OpPermisoRequisito" (
    "id" SERIAL NOT NULL,
    "permisoId" INTEGER NOT NULL,
    "companyId" INTEGER NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "requisito" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "fecha" DATE,
    "porNombre" TEXT,
    "comentario" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OpPermisoRequisito_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OpPermisoRequisito_permisoId_fkey" FOREIGN KEY ("permisoId") REFERENCES "OpPermiso"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS "OpPermisoRequisito_permisoId_idx" ON "OpPermisoRequisito"("permisoId")`,

  // Hilo de comentarios del permiso, en orden de fecha.
  `CREATE TABLE IF NOT EXISTS "OpPermisoComentario" (
    "id" SERIAL NOT NULL,
    "permisoId" INTEGER NOT NULL,
    "companyId" INTEGER NOT NULL,
    "texto" TEXT NOT NULL,
    "porId" INTEGER,
    "porNombre" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OpPermisoComentario_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OpPermisoComentario_permisoId_fkey" FOREIGN KEY ("permisoId") REFERENCES "OpPermiso"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS "OpPermisoComentario_permisoId_idx" ON "OpPermisoComentario"("permisoId")`,

  // Historial: cada renovación guarda la versión anterior (fechas, número y archivo) y los cambios importantes.
  `CREATE TABLE IF NOT EXISTS "OpPermisoHistorial" (
    "id" SERIAL NOT NULL,
    "permisoId" INTEGER NOT NULL,
    "companyId" INTEGER NOT NULL,
    "evento" TEXT NOT NULL,
    "detalle" TEXT,
    "numero" TEXT,
    "emitidoEl" DATE,
    "venceEl" DATE,
    "archivoKey" TEXT,
    "archivoNombre" TEXT,
    "archivoMime" TEXT,
    "porNombre" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OpPermisoHistorial_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "OpPermisoHistorial_permisoId_fkey" FOREIGN KEY ("permisoId") REFERENCES "OpPermiso"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS "OpPermisoHistorial_permisoId_idx" ON "OpPermisoHistorial"("permisoId")`,
  // Umbral de puestos por empresa para la pestaña «Por provincia» (2026-12-17; por defecto 10).
  `CREATE TABLE IF NOT EXISTS "OpPermisoConfig" (
    "companyId" INTEGER NOT NULL,
    "umbralPuestos" INTEGER NOT NULL DEFAULT 10,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OpPermisoConfig_pkey" PRIMARY KEY ("companyId")
  )`,
];
