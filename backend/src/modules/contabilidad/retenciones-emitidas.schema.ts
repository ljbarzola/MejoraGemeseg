/**
 * Etapa 2 de Contabilidad (2026-12-07, reemplazo de Isyplus): retenciones EMITIDAS a proveedores.
 *
 * Mismo patrón que gastos.schema.ts: tablas nuevas creadas al arrancar, sin modelo Prisma, todo con companyId.
 * - `ContabRetencionCodigo`: tabla de códigos y porcentajes del SRI por empresa (renta e IVA), editable en Configuración.
 * - `ContabRetencionSerie`: numeración propia del comprobante de retención (EEE-PPP-SSSSSSSSS), una fila por empresa.
 * - `ContabRetencionEmitida` + `…Linea`: el comprobante y sus líneas (código, base, %, valor) con los datos COPIADOS
 *   (si luego cambia la tabla de códigos, el comprobante no cambia).
 * - El valor retenido descuenta lo que se paga al proveedor: se registra como un `ContabPagoGasto` de medio RETENCION
 *   ligado por `retencionId` (así saldo, estado y cuentas por pagar se siguen calculando igual). Anular la retención
 *   borra ese pago. Mismo esquema que las retenciones RECIBIDAS (cobro de forma RETENCION).
 */
export const RETENCIONES_EMITIDAS_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "ContabRetencionCodigo" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "impuesto" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,
    "descripcion" TEXT NOT NULL,
    "porcentaje" DECIMAL(6,2) NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT TRUE,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabRetencionCodigo_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ContabRetencionCodigo_impuesto_check" CHECK ("impuesto" IN ('RENTA', 'IVA')),
    CONSTRAINT "ContabRetencionCodigo_porcentaje_check" CHECK ("porcentaje" >= 0 AND "porcentaje" <= 100)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabRetencionCodigo_codigo_key" ON "ContabRetencionCodigo"("companyId", "impuesto", "codigo")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabRetencionCodigo" ADD CONSTRAINT "ContabRetencionCodigo_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  `CREATE TABLE IF NOT EXISTS "ContabRetencionSerie" (
    "companyId" INTEGER NOT NULL,
    "establecimiento" TEXT NOT NULL DEFAULT '001',
    "puntoEmision" TEXT NOT NULL DEFAULT '900',
    "siguiente" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabRetencionSerie_pkey" PRIMARY KEY ("companyId")
  )`,
  `CREATE TABLE IF NOT EXISTS "ContabRetencionEmitida" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "gastoId" INTEGER NOT NULL,
    "proveedorId" INTEGER NOT NULL,
    "establecimiento" TEXT NOT NULL,
    "puntoEmision" TEXT NOT NULL,
    "secuencial" INTEGER NOT NULL,
    "numero" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "autorizacion" TEXT NOT NULL DEFAULT '',
    "totalRenta" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "totalIva" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "estado" TEXT NOT NULL DEFAULT 'EMITIDA',
    "anuladoMotivo" TEXT,
    "anuladoAt" TIMESTAMPTZ,
    "createdBy" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabRetencionEmitida_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ContabRetencionEmitida_total_check" CHECK ("total" > 0)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabRetencionEmitida_numero_key"
     ON "ContabRetencionEmitida"("companyId", "establecimiento", "puntoEmision", "secuencial")`,
  // Una sola retención vigente por gasto.
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabRetencionEmitida_gasto_key"
     ON "ContabRetencionEmitida"("gastoId") WHERE "estado" = 'EMITIDA'`,
  `CREATE INDEX IF NOT EXISTS "ContabRetencionEmitida_company_fecha_idx" ON "ContabRetencionEmitida"("companyId", "fecha")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabRetencionEmitida" ADD CONSTRAINT "ContabRetencionEmitida_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  `DO $$ BEGIN
    ALTER TABLE "ContabRetencionEmitida" ADD CONSTRAINT "ContabRetencionEmitida_gastoId_fkey"
      FOREIGN KEY ("gastoId") REFERENCES "ContabGasto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  `CREATE TABLE IF NOT EXISTS "ContabRetencionEmitidaLinea" (
    "id" SERIAL NOT NULL,
    "retencionId" INTEGER NOT NULL,
    "impuesto" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,
    "descripcion" TEXT NOT NULL DEFAULT '',
    "base" DECIMAL(14,2) NOT NULL,
    "porcentaje" DECIMAL(6,2) NOT NULL,
    "valor" DECIMAL(14,2) NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "ContabRetencionEmitidaLinea_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "ContabRetencionEmitidaLinea_ret_idx" ON "ContabRetencionEmitidaLinea"("retencionId")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabRetencionEmitidaLinea" ADD CONSTRAINT "ContabRetencionEmitidaLinea_retencionId_fkey"
      FOREIGN KEY ("retencionId") REFERENCES "ContabRetencionEmitida"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  // Columna aditiva y nullable en una tabla del Lote 1: el pago de medio RETENCION apunta a su retención.
  `ALTER TABLE "ContabPagoGasto" ADD COLUMN IF NOT EXISTS "retencionId" INTEGER`,
];
