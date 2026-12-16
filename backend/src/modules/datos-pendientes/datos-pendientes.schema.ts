// Avisos de «datos pendientes» (2026-12-16): tabla genérica y ADITIVA (sin modelo Prisma, se crea al arrancar; los deploys no
// corren migraciones). Cada fila es algo que SOLO un área puede completar (Operaciones: el puesto de una persona; RRHH: si una
// persona está activa o cuándo salió; Contratación Pública: datos de una orden). Se escribe a mano o con un script de carga; se cierra sola cuando el dato aparece en la
// plataforma o la marca como resuelta quien la ve. Nunca se borra nada. `datos` guarda lo que decía el Excel de origen.
export const DATOS_PENDIENTES_DDL = [
  `CREATE TABLE IF NOT EXISTS "DatoPendiente" (
    "id" SERIAL PRIMARY KEY,
    "companyId" INTEGER NOT NULL,
    "area" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "clave" TEXT NOT NULL,
    "cedula" TEXT,
    "nombre" TEXT NOT NULL DEFAULT '',
    "detalle" TEXT NOT NULL DEFAULT '',
    "datos" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resuelto" BOOLEAN NOT NULL DEFAULT false,
    "resueltoPor" INTEGER,
    "resueltoEn" TIMESTAMPTZ(3),
    "destino" TEXT
  )`,
  // Ruta de la pantalla donde se corrige (acceso rápido del aviso); null = se resuelve desde la ficha de la persona.
  `ALTER TABLE "DatoPendiente" ADD COLUMN IF NOT EXISTS "destino" TEXT`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "DatoPendiente_clave_idx" ON "DatoPendiente"("companyId", "tipo", "clave")`,
  `CREATE INDEX IF NOT EXISTS "DatoPendiente_area_idx" ON "DatoPendiente"("companyId", "area", "resuelto")`,
];
