/**
 * Tabla de los clientes de Custodias, creada al arrancar (el despliegue no corre migraciones).
 *
 * (Antes se llamó «OperacionesCliente», solo en bases locales: esa tabla ya no se usa y no se borra.)
 *
 * Es una TABLA NUEVA que solo lee este módulo, así que un servidor anterior sigue funcionando sin ella. No tiene
 * modelo de Prisma: se lee y escribe con SQL directo (igual que las tablas Custodia*).
 *
 * Solo guarda lo que Custodias decide o lo que Ventas le avisa: los clientes que se agregaron a mano, los que
 * llegaron de Ventas y los que Custodias quitó de su lista. Los clientes que ya tienen viajes, o que ya ganaron
 * una custodia en Ventas, aparecen SIN fila aquí (se calculan al listar), por eso no hace falta migrar datos viejos.
 */
export const CUSTODIA_CLIENTE_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "CustodiaCliente" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "salesClientId" INTEGER NOT NULL,
    "origen" TEXT NOT NULL DEFAULT 'MANUAL',
    "quitado" BOOLEAN NOT NULL DEFAULT false,
    "agregadoPor" INTEGER,
    "agregadoEn" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "quitadoPor" INTEGER,
    "quitadoEn" TIMESTAMPTZ,
    CONSTRAINT "CustodiaCliente_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CustodiaCliente_companyId_salesClientId_key"
     ON "CustodiaCliente"("companyId", "salesClientId")`,
  `DO $$ BEGIN
    ALTER TABLE "CustodiaCliente" ADD CONSTRAINT "CustodiaCliente_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  // Si el cliente se borra del Directorio, su fila se va con él.
  `DO $$ BEGIN
    ALTER TABLE "CustodiaCliente" ADD CONSTRAINT "CustodiaCliente_salesClientId_fkey"
      FOREIGN KEY ("salesClientId") REFERENCES "SalesClient"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
];
