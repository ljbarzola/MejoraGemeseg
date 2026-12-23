// Línea blanca del módulo Cacao: calidades por empresa y ajustes por empresa. El despliegue no
// corre migraciones, así que se aseguran al arrancar, igual que cacao-liquidaciones.schema.ts.
// Todo es idempotente y aditivo: un despliegue anterior sigue funcionando con la columna y la
// tabla creadas (el único cambio que no es aditivo es reemplazar el índice único global del
// nombre de la calidad por uno por empresa, que es más permisivo). Los bloques DO evitan que
// el arranque falle en una base que aún no tenga la tabla CacaoQuality. Mismo SQL que
// prisma/migrations/20261023_cacao_linea_blanca/migration.sql.
export const CACAO_CONFIG_DDL = [
  'ALTER TABLE IF EXISTS "CacaoQuality" ADD COLUMN IF NOT EXISTS "companyId" INTEGER',
  // Las calidades que ya existen pasan a la empresa de los lotes que las usan...
  `DO $$ BEGIN
     IF to_regclass('"CacaoQuality"') IS NOT NULL AND to_regclass('"CacaoLot"') IS NOT NULL THEN
       UPDATE "CacaoQuality" q SET "companyId" = l."companyId"
       FROM (SELECT DISTINCT ON ("qualityId") "qualityId", "companyId" FROM "CacaoLot" ORDER BY "qualityId", "id") l
       WHERE q."id" = l."qualityId" AND q."companyId" IS NULL;
     END IF;
   END $$`,
  // ...y las que nadie usa, a la única empresa que tiene Cacao habilitado (si hay una sola).
  `DO $$ BEGIN
     IF to_regclass('"CacaoQuality"') IS NOT NULL AND to_regclass('"CompanySection"') IS NOT NULL THEN
       UPDATE "CacaoQuality"
       SET "companyId" = (SELECT MIN("companyId") FROM "CompanySection" WHERE "section" = 'CACAO')
       WHERE "companyId" IS NULL
         AND (SELECT COUNT(DISTINCT "companyId") FROM "CompanySection" WHERE "section" = 'CACAO') = 1;
     END IF;
   END $$`,
  'DROP INDEX IF EXISTS "CacaoQuality_name_key"',
  `DO $$ BEGIN
     IF to_regclass('"CacaoQuality"') IS NOT NULL THEN
       CREATE UNIQUE INDEX IF NOT EXISTS "CacaoQuality_companyId_name_key" ON "CacaoQuality" ("companyId", "name");
     END IF;
   END $$`,
  // El código de lote era único en toda la base: dos empresas chocaban en su primer lote del año.
  'DROP INDEX IF EXISTS "CacaoLot_code_key"',
  `DO $$ BEGIN
     IF to_regclass('"CacaoLot"') IS NOT NULL THEN
       CREATE UNIQUE INDEX IF NOT EXISTS "CacaoLot_companyId_code_key" ON "CacaoLot" ("companyId", "code");
     END IF;
   END $$`,
  `CREATE TABLE IF NOT EXISTS "CacaoSetting" (
     "id" SERIAL NOT NULL,
     "companyId" INTEGER NOT NULL,
     "key" TEXT NOT NULL,
     "value" TEXT NOT NULL,
     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     CONSTRAINT "CacaoSetting_pkey" PRIMARY KEY ("id")
   )`,
  'CREATE UNIQUE INDEX IF NOT EXISTS "CacaoSetting_companyId_key_key" ON "CacaoSetting" ("companyId", "key")',
  // Motivos de rechazo y anulación por empresa (2026-10-27). Tabla nueva: solo la lee código nuevo.
  `CREATE TABLE IF NOT EXISTS "CacaoMotivo" (
     "id" SERIAL NOT NULL,
     "companyId" INTEGER NOT NULL,
     "tipo" TEXT NOT NULL,
     "nombre" TEXT NOT NULL,
     "activo" BOOLEAN NOT NULL DEFAULT true,
     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     CONSTRAINT "CacaoMotivo_pkey" PRIMARY KEY ("id")
   )`,
  'CREATE UNIQUE INDEX IF NOT EXISTS "CacaoMotivo_companyId_tipo_nombre_key" ON "CacaoMotivo" ("companyId", "tipo", "nombre")',
  // Datos del ticket de pesaje en la recepción (2026-10-27). Columnas nuevas, opcionales y sin
  // valor por defecto: el despliegue anterior sigue funcionando con ellas creadas.
  'ALTER TABLE IF EXISTS "CacaoReception" ADD COLUMN IF NOT EXISTS "ticketNumber" TEXT',
  'ALTER TABLE IF EXISTS "CacaoReception" ADD COLUMN IF NOT EXISTS "weighingProfile" TEXT',
  'ALTER TABLE IF EXISTS "CacaoReception" ADD COLUMN IF NOT EXISTS "driverName" TEXT',
  'ALTER TABLE IF EXISTS "CacaoReception" ADD COLUMN IF NOT EXISTS "vehiclePlate" TEXT',
  // Cierre de una entrega sin liquidar (2026-10-27): quién, cuándo y por qué.
  'ALTER TABLE IF EXISTS "CacaoReception" ADD COLUMN IF NOT EXISTS "closedAt" TIMESTAMP(3)',
  'ALTER TABLE IF EXISTS "CacaoReception" ADD COLUMN IF NOT EXISTS "closedBy" INTEGER',
  'ALTER TABLE IF EXISTS "CacaoReception" ADD COLUMN IF NOT EXISTS "closeReason" TEXT',
  // Anular una recepción y un embarque (2026-10-27): quién, cuándo y por qué.
  'ALTER TABLE IF EXISTS "CacaoReception" ADD COLUMN IF NOT EXISTS "voidedAt" TIMESTAMP(3)',
  'ALTER TABLE IF EXISTS "CacaoReception" ADD COLUMN IF NOT EXISTS "voidedBy" INTEGER',
  'ALTER TABLE IF EXISTS "CacaoReception" ADD COLUMN IF NOT EXISTS "voidReason" TEXT',
  'ALTER TABLE IF EXISTS "CacaoShipment" ADD COLUMN IF NOT EXISTS "cancelledAt" TIMESTAMP(3)',
  'ALTER TABLE IF EXISTS "CacaoShipment" ADD COLUMN IF NOT EXISTS "cancelledBy" INTEGER',
  'ALTER TABLE IF EXISTS "CacaoShipment" ADD COLUMN IF NOT EXISTS "cancelReason" TEXT',
  // Puntos de acopio (2026-10-28). Tabla nueva y columna opcional en la recepción: el despliegue
  // anterior sigue funcionando con ellas creadas.
  `CREATE TABLE IF NOT EXISTS "CacaoPunto" (
     "id" SERIAL NOT NULL,
     "companyId" INTEGER NOT NULL,
     "nombre" TEXT NOT NULL,
     "direccion" TEXT,
     "activo" BOOLEAN NOT NULL DEFAULT true,
     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     CONSTRAINT "CacaoPunto_pkey" PRIMARY KEY ("id")
   )`,
  'CREATE UNIQUE INDEX IF NOT EXISTS "CacaoPunto_companyId_nombre_key" ON "CacaoPunto" ("companyId", "nombre")',
  'ALTER TABLE IF EXISTS "CacaoReception" ADD COLUMN IF NOT EXISTS "puntoId" INTEGER',
  // Solicitudes de pago con autorización (2026-10-28). Tabla nueva: solo la lee código nuevo.
  `CREATE TABLE IF NOT EXISTS "CacaoPaymentRequest" (
     "id" SERIAL NOT NULL,
     "companyId" INTEGER NOT NULL,
     "payableId" INTEGER NOT NULL,
     "amount" DOUBLE PRECISION NOT NULL,
     "method" TEXT NOT NULL DEFAULT 'TRANSFER',
     "reference" TEXT,
     "status" TEXT NOT NULL DEFAULT 'REQUESTED',
     "requestedBy" INTEGER NOT NULL,
     "decidedBy" INTEGER,
     "decidedAt" TIMESTAMP(3),
     "decisionReason" TEXT,
     "paymentId" INTEGER,
     "paidBy" INTEGER,
     "paidAt" TIMESTAMP(3),
     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     CONSTRAINT "CacaoPaymentRequest_pkey" PRIMARY KEY ("id")
   )`,
  'CREATE INDEX IF NOT EXISTS "CacaoPaymentRequest_companyId_status_idx" ON "CacaoPaymentRequest" ("companyId", "status")',
  'CREATE INDEX IF NOT EXISTS "CacaoPaymentRequest_payableId_idx" ON "CacaoPaymentRequest" ("payableId")',
  // Rango de precio esperado por calidad (2026-11-10): columnas nuevas y opcionales; el
  // despliegue anterior sigue funcionando con ellas creadas.
  'ALTER TABLE IF EXISTS "CacaoQuality" ADD COLUMN IF NOT EXISTS "minPrice" DOUBLE PRECISION',
  'ALTER TABLE IF EXISTS "CacaoQuality" ADD COLUMN IF NOT EXISTS "maxPrice" DOUBLE PRECISION',
  // Ficha completa del proveedor (2026-11-10): columnas nuevas y opcionales; el despliegue
  // anterior sigue funcionando con ellas creadas.
  'ALTER TABLE IF EXISTS "CacaoSupplier" ADD COLUMN IF NOT EXISTS "idType" TEXT',
  'ALTER TABLE IF EXISTS "CacaoSupplier" ADD COLUMN IF NOT EXISTS "idNumber" TEXT',
  'ALTER TABLE IF EXISTS "CacaoSupplier" ADD COLUMN IF NOT EXISTS "email" TEXT',
  'ALTER TABLE IF EXISTS "CacaoSupplier" ADD COLUMN IF NOT EXISTS "address" TEXT',
  'ALTER TABLE IF EXISTS "CacaoSupplier" ADD COLUMN IF NOT EXISTS "bankAccountType" TEXT',
  'ALTER TABLE IF EXISTS "CacaoSupplier" ADD COLUMN IF NOT EXISTS "bankAccountNumber" TEXT',
  'ALTER TABLE IF EXISTS "CacaoSupplier" ADD COLUMN IF NOT EXISTS "bankAccountHolder" TEXT',
  'ALTER TABLE IF EXISTS "CacaoSupplier" ADD COLUMN IF NOT EXISTS "rating" INTEGER',
  // Documentos adjuntos del proveedor. Tabla nueva: solo la lee código nuevo.
  `CREATE TABLE IF NOT EXISTS "CacaoSupplierDocument" (
     "id" SERIAL NOT NULL,
     "companyId" INTEGER NOT NULL,
     "supplierId" INTEGER NOT NULL,
     "name" TEXT NOT NULL,
     "fileKey" TEXT NOT NULL,
     "contentType" TEXT NOT NULL,
     "size" INTEGER NOT NULL,
     "uploadedBy" INTEGER NOT NULL,
     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     CONSTRAINT "CacaoSupplierDocument_pkey" PRIMARY KEY ("id")
   )`,
  'CREATE INDEX IF NOT EXISTS "CacaoSupplierDocument_supplierId_idx" ON "CacaoSupplierDocument" ("supplierId")',
  // Anticipos a proveedores y forma de pago de la liquidación (2026-11-10). Tabla nueva y
  // columnas con valor por defecto: el despliegue anterior sigue funcionando con ellas creadas.
  `CREATE TABLE IF NOT EXISTS "CacaoSupplierAdvance" (
     "id" SERIAL NOT NULL,
     "companyId" INTEGER NOT NULL,
     "supplierId" INTEGER NOT NULL,
     "date" TIMESTAMP(3) NOT NULL,
     "amount" DOUBLE PRECISION NOT NULL,
     "method" TEXT NOT NULL DEFAULT 'TRANSFER',
     "reference" TEXT,
     "note" TEXT,
     "createdBy" INTEGER NOT NULL,
     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     "voidedAt" TIMESTAMP(3),
     "voidedBy" INTEGER,
     "voidReason" TEXT,
     CONSTRAINT "CacaoSupplierAdvance_pkey" PRIMARY KEY ("id")
   )`,
  'CREATE INDEX IF NOT EXISTS "CacaoSupplierAdvance_supplierId_idx" ON "CacaoSupplierAdvance" ("supplierId")',
  'ALTER TABLE IF EXISTS "CacaoSettlement" ADD COLUMN IF NOT EXISTS "advanceApplied" DOUBLE PRECISION NOT NULL DEFAULT 0',
  'ALTER TABLE IF EXISTS "CacaoSettlement" ADD COLUMN IF NOT EXISTS "paymentPlan" JSONB',
  // Consignación y peso seco (2026-11-10): columnas con valor por defecto u opcionales; el
  // despliegue anterior sigue funcionando con ellas creadas.
  'ALTER TABLE IF EXISTS "CacaoReception" ADD COLUMN IF NOT EXISTS "consigned" BOOLEAN NOT NULL DEFAULT false',
  'ALTER TABLE IF EXISTS "CacaoLot" ADD COLUMN IF NOT EXISTS "dryWeight" DOUBLE PRECISION',
  // Pesadas (tandas) de una recepción (2026-11-10). Tabla nueva: solo la lee código nuevo.
  `CREATE TABLE IF NOT EXISTS "CacaoReceptionWeighing" (
     "id" SERIAL NOT NULL,
     "companyId" INTEGER NOT NULL,
     "receptionId" INTEGER NOT NULL,
     "lineNo" INTEGER NOT NULL,
     "grossWeight" DOUBLE PRECISION NOT NULL,
     "tare" DOUBLE PRECISION NOT NULL,
     "netWeight" DOUBLE PRECISION NOT NULL,
     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     CONSTRAINT "CacaoReceptionWeighing_pkey" PRIMARY KEY ("id")
   )`,
  'CREATE INDEX IF NOT EXISTS "CacaoReceptionWeighing_receptionId_idx" ON "CacaoReceptionWeighing" ("receptionId")',
  // Origen del ticket y correcciones de una recepción protegida (2026-12-07). Columna opcional con valor
  // por defecto 'MANUAL' (las recepciones que ya existen quedan manuales) y tabla nueva: el despliegue
  // anterior sigue funcionando con ellas creadas.
  `ALTER TABLE IF EXISTS "CacaoReception" ADD COLUMN IF NOT EXISTS "origin" TEXT DEFAULT 'MANUAL'`,
  `CREATE TABLE IF NOT EXISTS "CacaoReceptionCorrection" (
     "id" SERIAL NOT NULL,
     "companyId" INTEGER NOT NULL,
     "receptionId" INTEGER NOT NULL,
     "reason" TEXT NOT NULL,
     "tareBefore" DOUBLE PRECISION NOT NULL,
     "tareAfter" DOUBLE PRECISION NOT NULL,
     "netBefore" DOUBLE PRECISION NOT NULL,
     "netAfter" DOUBLE PRECISION NOT NULL,
     "humidityBefore" DOUBLE PRECISION NOT NULL,
     "humidityAfter" DOUBLE PRECISION NOT NULL,
     "impuritiesBefore" DOUBLE PRECISION NOT NULL,
     "impuritiesAfter" DOUBLE PRECISION NOT NULL,
     "createdBy" INTEGER NOT NULL,
     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
     CONSTRAINT "CacaoReceptionCorrection_pkey" PRIMARY KEY ("id")
   )`,
  'CREATE INDEX IF NOT EXISTS "CacaoReceptionCorrection_receptionId_idx" ON "CacaoReceptionCorrection" ("receptionId")',
  // Correcciones de peso bruto, calidad y proveedor (2026-12-22): lo que había y lo que quedó va en un JSON de texto
  // (el modelo Prisma no declara esta columna: se escribe y se lee con SQL).
  'ALTER TABLE IF EXISTS "CacaoReceptionCorrection" ADD COLUMN IF NOT EXISTS "extra" TEXT',
  // El número de ticket no se repite dentro de una empresa (Postgres deja varias filas con NULL).
  `DO $$ BEGIN
     IF to_regclass('"CacaoReception"') IS NOT NULL THEN
       CREATE UNIQUE INDEX IF NOT EXISTS "CacaoReception_companyId_ticketNumber_key" ON "CacaoReception" ("companyId", "ticketNumber");
     END IF;
   END $$`,
  // Ordenar para lanzar (2026-12-21). Todo aditivo: columnas opcionales o con valor por defecto, el
  // despliegue anterior sigue funcionando con ellas creadas.
  // - Ticket sin proveedor: cada empresa tiene (cuando lo necesita) un proveedor «Sin proveedor» marcado
  //   como genérico; la recepción queda a su nombre hasta asignarle el proveedor real (quién y cuándo).
  // - Calificación %: un solo porcentaje por ticket que descuenta peso, además de humedad e impurezas.
  // - Cliente: tipo y número de identificación (RUC o cédula).
  'ALTER TABLE IF EXISTS "CacaoSupplier" ADD COLUMN IF NOT EXISTS "esGenerico" BOOLEAN NOT NULL DEFAULT false',
  // Un solo proveedor genérico por empresa (índice parcial: no afecta a los proveedores normales).
  `DO $$ BEGIN
     IF to_regclass('"CacaoSupplier"') IS NOT NULL THEN
       CREATE UNIQUE INDEX IF NOT EXISTS "CacaoSupplier_companyId_generico_key" ON "CacaoSupplier" ("companyId") WHERE "esGenerico" = true;
     END IF;
   END $$`,
  'ALTER TABLE IF EXISTS "CacaoReception" ADD COLUMN IF NOT EXISTS "calificacionPct" DOUBLE PRECISION',
  'ALTER TABLE IF EXISTS "CacaoReception" ADD COLUMN IF NOT EXISTS "proveedorAsignadoAt" TIMESTAMP(3)',
  'ALTER TABLE IF EXISTS "CacaoReception" ADD COLUMN IF NOT EXISTS "proveedorAsignadoBy" INTEGER',
  'ALTER TABLE IF EXISTS "CacaoSettlementLot" ADD COLUMN IF NOT EXISTS "ratingPct" DOUBLE PRECISION',
  'ALTER TABLE IF EXISTS "CacaoClient" ADD COLUMN IF NOT EXISTS "idType" TEXT',
  'ALTER TABLE IF EXISTS "CacaoClient" ADD COLUMN IF NOT EXISTS "idNumber" TEXT',
];
