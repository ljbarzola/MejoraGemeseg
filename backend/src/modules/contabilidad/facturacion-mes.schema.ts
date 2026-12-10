/**
 * «Facturar el mes» (2026-12-09): una factura por cliente puede cubrir VARIOS contratos del mismo mes. Esta tabla nueva
 * guarda qué contratos cubre cada factura, para no volver a facturarlos (se ignoran las facturas ANULADAS al leer).
 * `ContabFactura.agreementId` sigue guardando el primer contrato, como antes. Se asegura al arrancar, junto con las
 * tablas de Facturación (ver `facturacion.schema.ts`).
 */
export const FACTURACION_MES_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "ContabFacturaContrato" (
    "facturaId" INTEGER NOT NULL,
    "agreementId" INTEGER NOT NULL,
    "companyId" INTEGER NOT NULL,
    "periodo" TEXT NOT NULL,
    "valor" DECIMAL(14,2) NOT NULL DEFAULT 0,
    CONSTRAINT "ContabFacturaContrato_pkey" PRIMARY KEY ("facturaId", "agreementId")
  )`,
  `CREATE INDEX IF NOT EXISTS "ContabFacturaContrato_periodo_idx" ON "ContabFacturaContrato"("companyId", "periodo", "agreementId")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabFacturaContrato" ADD CONSTRAINT "ContabFacturaContrato_facturaId_fkey"
      FOREIGN KEY ("facturaId") REFERENCES "ContabFactura"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
];
