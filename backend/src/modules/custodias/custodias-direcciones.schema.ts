/**
 * Direcciones de salida por cliente (2026-12-30): el cliente puede tener varias, con una por defecto. Todo aditivo y sin
 * modelo de Prisma (se lee y escribe con SQL, como el resto de tablas Custodia*). La dirección escrita del viaje sigue en
 * `Custodia.direccionSalida`; aquí se guardan el catálogo del cliente y, en el viaje, el punto del mapa (columnas nulas).
 */
export const CUSTODIAS_DIRECCIONES_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "CustodiaClienteDireccion" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "clienteId" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "direccion" TEXT NOT NULL,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "porDefecto" BOOLEAN NOT NULL DEFAULT false,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "quitadaEn" TIMESTAMPTZ,
    "actualizadoPor" INTEGER,
    "actualizadoEn" TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT "CustodiaClienteDireccion_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "CustodiaClienteDireccion_cliente_idx"
     ON "CustodiaClienteDireccion"("companyId", "clienteId")`,
  `DO $$ BEGIN
    ALTER TABLE "CustodiaClienteDireccion" ADD CONSTRAINT "CustodiaClienteDireccion_clienteId_fkey"
      FOREIGN KEY ("clienteId") REFERENCES "SalesClient"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  `DO $$ BEGIN
    IF to_regclass('"Custodia"') IS NOT NULL THEN
      ALTER TABLE "Custodia" ADD COLUMN IF NOT EXISTS "salidaDireccionId" INTEGER;
      ALTER TABLE "Custodia" ADD COLUMN IF NOT EXISTS "salidaLat" DOUBLE PRECISION;
      ALTER TABLE "Custodia" ADD COLUMN IF NOT EXISTS "salidaLng" DOUBLE PRECISION;
    END IF;
  END $$`,
];
