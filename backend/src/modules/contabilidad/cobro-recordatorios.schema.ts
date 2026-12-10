/**
 * Tablas de los recordatorios de cobro de Contabilidad (2026-12-09). Tablas NUEVAS sin modelo de Prisma (el despliegue
 * no corre migraciones): se aseguran al arrancar y se leen/escriben con SQL directo.
 *
 * - `ContabRecordatorioConfig`: una fila por empresa. Apagado por defecto: nada sale solo hasta que alguien lo enciende.
 * - `ContabRecordatorio`: cada intento de recordatorio (manual o automático) con su resultado, para saber cuándo se envió.
 */
export const RECORDATORIOS_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "ContabRecordatorioConfig" (
    "companyId" INTEGER NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT FALSE,
    "diasAntes" INTEGER NOT NULL DEFAULT 3,
    "diasDespues" TEXT NOT NULL DEFAULT '3,10,20',
    "asuntoPorVencer" TEXT NOT NULL DEFAULT '',
    "cuerpoPorVencer" TEXT NOT NULL DEFAULT '',
    "asuntoVencida" TEXT NOT NULL DEFAULT '',
    "cuerpoVencida" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabRecordatorioConfig_pkey" PRIMARY KEY ("companyId")
  )`,
  `CREATE TABLE IF NOT EXISTS "ContabRecordatorio" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "facturaId" INTEGER NOT NULL,
    "destinatario" TEXT NOT NULL DEFAULT '',
    "tipo" TEXT NOT NULL DEFAULT 'MANUAL',
    "hito" TEXT NOT NULL DEFAULT 'MANUAL',
    "diasAtraso" INTEGER NOT NULL DEFAULT 0,
    "estado" TEXT NOT NULL DEFAULT 'ENVIADO',
    "error" TEXT NOT NULL DEFAULT '',
    "enviadoPor" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabRecordatorio_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "ContabRecordatorio_factura_idx" ON "ContabRecordatorio"("facturaId")`,
  `CREATE INDEX IF NOT EXISTS "ContabRecordatorio_company_idx" ON "ContabRecordatorio"("companyId", "createdAt")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabRecordatorio" ADD CONSTRAINT "ContabRecordatorio_facturaId_fkey"
      FOREIGN KEY ("facturaId") REFERENCES "ContabFactura"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
];
