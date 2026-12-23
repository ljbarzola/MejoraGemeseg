/**
 * Tablas del Lote 1 «Gastos y proveedores» de Contabilidad (2026-12-07, reemplazo de Isyplus por etapas, sin SRI).
 *
 * Mismo patrón que facturacion.schema.ts: el despliegue no corre migraciones, así que las tablas se aseguran solas
 * al arrancar. Son TABLAS NUEVAS (nadie más las lee) y no tienen modelo de Prisma: se leen y escriben con SQL directo
 * (gastos.service.ts). Todo lleva `companyId`.
 *
 * Proveedores en tabla APARTE (no dentro de `SalesClient`): el Directorio de Ventas tiene etapas, oportunidades,
 * analítica e IA que contarían a los proveedores como clientes. Un maestro propio no toca nada de lo existente.
 */
export const GASTOS_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "ContabProveedor" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "tipoIdentificacion" TEXT NOT NULL DEFAULT 'RUC',
    "identificacion" TEXT NOT NULL,
    "razonSocial" TEXT NOT NULL,
    "nombreComercial" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "telefono" TEXT NOT NULL DEFAULT '',
    "direccion" TEXT NOT NULL DEFAULT '',
    "diasCredito" INTEGER,
    "categoriaDefecto" TEXT NOT NULL DEFAULT '',
    "activo" BOOLEAN NOT NULL DEFAULT TRUE,
    "createdBy" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabProveedor_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabProveedor_identificacion_key" ON "ContabProveedor"("companyId", "identificacion")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabProveedor" ADD CONSTRAINT "ContabProveedor_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  `CREATE TABLE IF NOT EXISTS "ContabGasto" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "proveedorId" INTEGER NOT NULL,
    "tipoComprobante" TEXT NOT NULL DEFAULT '01',
    "numero" TEXT NOT NULL,
    "autorizacion" TEXT NOT NULL DEFAULT '',
    "fechaEmision" DATE NOT NULL,
    "sustento" TEXT NOT NULL DEFAULT '02',
    "categoria" TEXT NOT NULL DEFAULT 'OTROS',
    "centroCosto" TEXT NOT NULL DEFAULT '',
    "descripcion" TEXT NOT NULL DEFAULT '',
    "subtotal15" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "subtotal5" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "subtotal0" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "subtotalNoObjeto" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "subtotalExento" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "iva" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "formaPago" TEXT NOT NULL DEFAULT 'CONTADO',
    "fechaVencimiento" DATE,
    "origen" TEXT NOT NULL DEFAULT 'MANUAL',
    "estado" TEXT NOT NULL DEFAULT 'REGISTRADO',
    "anuladoMotivo" TEXT,
    "anuladoAt" TIMESTAMPTZ,
    "adjuntoKey" TEXT,
    "adjuntoNombre" TEXT,
    "adjuntoTipo" TEXT,
    "createdBy" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabGasto_pkey" PRIMARY KEY ("id")
  )`,
  // Sin duplicados: el mismo proveedor no puede tener dos veces el mismo número (salvo que uno esté anulado).
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabGasto_proveedor_numero_key"
     ON "ContabGasto"("companyId", "proveedorId", "numero") WHERE "estado" <> 'ANULADO'`,
  `CREATE INDEX IF NOT EXISTS "ContabGasto_company_fecha_idx" ON "ContabGasto"("companyId", "fechaEmision")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabGasto" ADD CONSTRAINT "ContabGasto_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  `DO $$ BEGIN
    ALTER TABLE "ContabGasto" ADD CONSTRAINT "ContabGasto_proveedorId_fkey"
      FOREIGN KEY ("proveedorId") REFERENCES "ContabProveedor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  // Pagos (abonos) a un gasto. Un gasto de contado lleva un pago automático por el total (`automatico`).
  // M-054 (2026-12-15): viaje/guía y medio de transporte de viáticos y pasajes (opcionales).
  `ALTER TABLE "ContabGasto" ADD COLUMN IF NOT EXISTS "viajeRef" TEXT`,
  `ALTER TABLE "ContabGasto" ADD COLUMN IF NOT EXISTS "medioTransporte" TEXT`,
  `CREATE TABLE IF NOT EXISTS "ContabPagoGasto" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "gastoId" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "monto" DECIMAL(14,2) NOT NULL,
    "medio" TEXT NOT NULL DEFAULT 'TRANSFERENCIA',
    "referencia" TEXT NOT NULL DEFAULT '',
    "banco" TEXT NOT NULL DEFAULT '',
    "observaciones" TEXT NOT NULL DEFAULT '',
    "automatico" BOOLEAN NOT NULL DEFAULT FALSE,
    "createdBy" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabPagoGasto_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ContabPagoGasto_monto_check" CHECK ("monto" > 0)
  )`,
  `CREATE INDEX IF NOT EXISTS "ContabPagoGasto_gasto_idx" ON "ContabPagoGasto"("gastoId")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabPagoGasto" ADD CONSTRAINT "ContabPagoGasto_gastoId_fkey"
      FOREIGN KEY ("gastoId") REFERENCES "ContabGasto"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  // 2026-12-22: comprobantes recibidos que no son una factura de compra (retenciones que nos hacen los clientes y notas de crédito de proveedores),
  // cargados en lote desde el SRI. Una clave de acceso se guarda una sola vez por empresa.
  `CREATE TABLE IF NOT EXISTS "ContabComprobanteRecibido" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "emisorId" INTEGER,
    "claveAcceso" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "numero" TEXT NOT NULL DEFAULT '',
    "fechaEmision" DATE,
    "contraparteIdentificacion" TEXT NOT NULL DEFAULT '',
    "contraparteNombre" TEXT NOT NULL DEFAULT '',
    "documentoRelacionado" TEXT NOT NULL DEFAULT '',
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "iva" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "motivo" TEXT NOT NULL DEFAULT '',
    "facturaId" INTEGER,
    "gastoId" INTEGER,
    "xml" TEXT,
    "createdBy" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabComprobanteRecibido_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabComprobanteRecibido_clave_key" ON "ContabComprobanteRecibido"("companyId", "claveAcceso")`,
  `CREATE INDEX IF NOT EXISTS "ContabComprobanteRecibido_estado_idx" ON "ContabComprobanteRecibido"("companyId", "estado", "tipo")`,
];
