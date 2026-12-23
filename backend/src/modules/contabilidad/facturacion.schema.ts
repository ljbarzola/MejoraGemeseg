/**
 * Tablas de la Facturación propia de Contabilidad (2026-11-27, Fase 1: facturas INTERNAS, sin SRI).
 *
 * Mismo patrón que contabilidad.schema.ts: el despliegue no corre migraciones, así que las tablas
 * se aseguran solas al arrancar. Son TABLAS NUEVAS (nadie más las lee) y no tienen modelo de
 * Prisma: se leen y escriben con SQL directo (facturacion.service.ts).
 *
 * El número de factura sigue el formato del SRI (`EEE-PPP-SSSSSSSSS`) desde ya, para que cuando
 * llegue la facturación electrónica no haya que renumerar nada.
 */
export const FACTURACION_DDL: string[] = [
  // Una fila por empresa: serie y contador. Se crea al primer uso.
  `CREATE TABLE IF NOT EXISTS "ContabFacturaConfig" (
    "companyId" INTEGER NOT NULL,
    "establecimiento" TEXT NOT NULL DEFAULT '001',
    "puntoEmision" TEXT NOT NULL DEFAULT '900',
    "siguienteSecuencial" INTEGER NOT NULL DEFAULT 1,
    "diasCredito" INTEGER NOT NULL DEFAULT 30,
    CONSTRAINT "ContabFacturaConfig_pkey" PRIMARY KEY ("companyId")
  )`,
  `CREATE TABLE IF NOT EXISTS "ContabFactura" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "establecimiento" TEXT NOT NULL DEFAULT '001',
    "puntoEmision" TEXT NOT NULL DEFAULT '900',
    "secuencial" INTEGER,
    "numero" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'BORRADOR',
    "origen" TEXT NOT NULL DEFAULT 'MANUAL',
    "fechaEmision" DATE,
    "fechaVencimiento" DATE,
    "salesClientId" INTEGER,
    "opportunityId" INTEGER,
    "quoteId" INTEGER,
    "clienteTipoId" TEXT NOT NULL DEFAULT 'CEDULA',
    "clienteIdentificacion" TEXT NOT NULL DEFAULT '',
    "clienteNombre" TEXT NOT NULL DEFAULT '',
    "clienteDireccion" TEXT NOT NULL DEFAULT '',
    "clienteEmail" TEXT NOT NULL DEFAULT '',
    "clienteTelefono" TEXT NOT NULL DEFAULT '',
    "observaciones" TEXT NOT NULL DEFAULT '',
    "descuentoTipo" TEXT NOT NULL DEFAULT 'none',
    "descuentoValor" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "subtotalBruto" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "descuento" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "baseImponible" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "iva" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "createdBy" INTEGER,
    "emitidaBy" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "emitidaAt" TIMESTAMPTZ,
    "anuladaAt" TIMESTAMPTZ,
    "anuladaMotivo" TEXT,
    CONSTRAINT "ContabFactura_pkey" PRIMARY KEY ("id")
  )`,
  // "ContabFactura_numero_key" (sin emisor) ya no se crea: lo reemplaza el índice por emisor de emisores.schema.ts (INDICES_POR_EMISOR).
  // Una oportunidad no puede tener dos facturas vivas (evita duplicar borradores).
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabFactura_oportunidad_key"
     ON "ContabFactura"("companyId", "opportunityId")
     WHERE "opportunityId" IS NOT NULL AND "estado" <> 'ANULADA'`,
  `CREATE INDEX IF NOT EXISTS "ContabFactura_company_fecha_idx" ON "ContabFactura"("companyId", "fechaEmision")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabFactura" ADD CONSTRAINT "ContabFactura_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  `DO $$ BEGIN
    ALTER TABLE "ContabFacturaConfig" ADD CONSTRAINT "ContabFacturaConfig_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  `CREATE TABLE IF NOT EXISTS "ContabFacturaLinea" (
    "id" SERIAL NOT NULL,
    "facturaId" INTEGER NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "codigo" TEXT NOT NULL DEFAULT '',
    "descripcion" TEXT NOT NULL DEFAULT '',
    "cantidad" DECIMAL(14,4) NOT NULL DEFAULT 1,
    "precioUnitario" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "ivaPct" DECIMAL(5,2) NOT NULL DEFAULT 15,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    CONSTRAINT "ContabFacturaLinea_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "ContabFacturaLinea_factura_idx" ON "ContabFacturaLinea"("facturaId")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabFacturaLinea" ADD CONSTRAINT "ContabFacturaLinea_facturaId_fkey"
      FOREIGN KEY ("facturaId") REFERENCES "ContabFactura"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  `CREATE TABLE IF NOT EXISTS "ContabCobro" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "facturaId" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "monto" DECIMAL(14,2) NOT NULL,
    "forma" TEXT NOT NULL DEFAULT 'TRANSFERENCIA',
    "referencia" TEXT NOT NULL DEFAULT '',
    "banco" TEXT NOT NULL DEFAULT '',
    "observaciones" TEXT NOT NULL DEFAULT '',
    "createdBy" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabCobro_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ContabCobro_monto_check" CHECK ("monto" > 0)
  )`,
  `CREATE INDEX IF NOT EXISTS "ContabCobro_factura_idx" ON "ContabCobro"("facturaId")`,
  `CREATE INDEX IF NOT EXISTS "ContabCobro_company_fecha_idx" ON "ContabCobro"("companyId", "fecha")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabCobro" ADD CONSTRAINT "ContabCobro_facturaId_fkey"
      FOREIGN KEY ("facturaId") REFERENCES "ContabFactura"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  // Fase 2 (2026-11-27): factura de un contrato en un mes, y registro de cada envío por correo.
  `ALTER TABLE "ContabFactura" ADD COLUMN IF NOT EXISTS "agreementId" INTEGER`,
  `ALTER TABLE "ContabFactura" ADD COLUMN IF NOT EXISTS "periodo" TEXT`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabFactura_contrato_periodo_key"
     ON "ContabFactura"("companyId", "agreementId", "periodo")
     WHERE "agreementId" IS NOT NULL AND "estado" <> 'ANULADA'`,
  `CREATE TABLE IF NOT EXISTS "ContabFacturaEnvio" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "facturaId" INTEGER NOT NULL,
    "destinatario" TEXT NOT NULL,
    "estado" TEXT NOT NULL,
    "error" TEXT NOT NULL DEFAULT '',
    "enviadoPor" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabFacturaEnvio_pkey" PRIMARY KEY ("id")
  )`,
  // Viajes de custodia ya incluidos en una factura (un viaje no se factura dos veces; al anular o borrar la factura se liberan).
  `CREATE TABLE IF NOT EXISTS "ContabFacturaViaje" (
    "facturaId" INTEGER NOT NULL,
    "custodiaId" INTEGER NOT NULL,
    "companyId" INTEGER NOT NULL,
    CONSTRAINT "ContabFacturaViaje_pkey" PRIMARY KEY ("custodiaId")
  )`,
  `CREATE INDEX IF NOT EXISTS "ContabFacturaViaje_factura_idx" ON "ContabFacturaViaje"("facturaId")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabFacturaViaje" ADD CONSTRAINT "ContabFacturaViaje_facturaId_fkey"
      FOREIGN KEY ("facturaId") REFERENCES "ContabFactura"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  // Fase 3 (2026-12-01): notas de crédito (corrigen una factura emitida) y retenciones recibidas (el cliente retiene
  // parte del IVA y de la renta y paga menos; el comprobante de retención salda esa parte de la factura).
  `ALTER TABLE "ContabFacturaConfig" ADD COLUMN IF NOT EXISTS "siguienteNotaCredito" INTEGER NOT NULL DEFAULT 1`,
  `CREATE TABLE IF NOT EXISTS "ContabNotaCredito" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "facturaId" INTEGER NOT NULL,
    "establecimiento" TEXT NOT NULL DEFAULT '001',
    "puntoEmision" TEXT NOT NULL DEFAULT '900',
    "secuencial" INTEGER NOT NULL,
    "numero" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "motivo" TEXT NOT NULL DEFAULT '',
    "descuentoTipo" TEXT NOT NULL DEFAULT 'none',
    "descuentoValor" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "subtotalBruto" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "descuento" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "baseImponible" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "iva" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "createdBy" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabNotaCredito_pkey" PRIMARY KEY ("id")
  )`,
  // "ContabNotaCredito_numero_key" (sin emisor) ya no se crea: lo reemplaza el índice por emisor de emisores.schema.ts (INDICES_POR_EMISOR).
  `CREATE INDEX IF NOT EXISTS "ContabNotaCredito_factura_idx" ON "ContabNotaCredito"("facturaId")`,
  `CREATE INDEX IF NOT EXISTS "ContabNotaCredito_company_fecha_idx" ON "ContabNotaCredito"("companyId", "fecha")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabNotaCredito" ADD CONSTRAINT "ContabNotaCredito_facturaId_fkey"
      FOREIGN KEY ("facturaId") REFERENCES "ContabFactura"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  `CREATE TABLE IF NOT EXISTS "ContabNotaCreditoLinea" (
    "id" SERIAL NOT NULL,
    "notaCreditoId" INTEGER NOT NULL,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "codigo" TEXT NOT NULL DEFAULT '',
    "descripcion" TEXT NOT NULL DEFAULT '',
    "cantidad" DECIMAL(14,4) NOT NULL DEFAULT 1,
    "precioUnitario" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "ivaPct" DECIMAL(5,2) NOT NULL DEFAULT 15,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    CONSTRAINT "ContabNotaCreditoLinea_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "ContabNotaCreditoLinea_nc_idx" ON "ContabNotaCreditoLinea"("notaCreditoId")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabNotaCreditoLinea" ADD CONSTRAINT "ContabNotaCreditoLinea_nc_fkey"
      FOREIGN KEY ("notaCreditoId") REFERENCES "ContabNotaCredito"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  // Una retención es un cobro de forma RETENCION (así el saldo de la factura sigue calculándose igual) con su detalle aquí.
  `CREATE TABLE IF NOT EXISTS "ContabRetencion" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "facturaId" INTEGER NOT NULL,
    "cobroId" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "numeroComprobante" TEXT NOT NULL DEFAULT '',
    "autorizacion" TEXT NOT NULL DEFAULT '',
    "ivaPct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "ivaBase" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "ivaValor" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "rentaPct" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "rentaBase" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "rentaValor" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "createdBy" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabRetencion_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabRetencion_cobro_key" ON "ContabRetencion"("cobroId")`,
  `CREATE INDEX IF NOT EXISTS "ContabRetencion_factura_idx" ON "ContabRetencion"("facturaId")`,
  `CREATE INDEX IF NOT EXISTS "ContabRetencion_company_fecha_idx" ON "ContabRetencion"("companyId", "fecha")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabRetencion" ADD CONSTRAINT "ContabRetencion_cobroId_fkey"
      FOREIGN KEY ("cobroId") REFERENCES "ContabCobro"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  // Fase 4 (2026-12-01): clave de acceso del SRI de la factura (se fija al generar el XML y no cambia).
  `ALTER TABLE "ContabFactura" ADD COLUMN IF NOT EXISTS "claveAcceso" TEXT`,
  // Fase 4b (2026-12-08): estado del comprobante ante el SRI (pruebas). sriEstado: RECIBIDA | DEVUELTA | EN_PROCESO | AUTORIZADO | NO_AUTORIZADO.
  `ALTER TABLE "ContabFactura" ADD COLUMN IF NOT EXISTS "sriEstado" TEXT`,
  `ALTER TABLE "ContabFactura" ADD COLUMN IF NOT EXISTS "sriMensaje" TEXT`,
  `ALTER TABLE "ContabFactura" ADD COLUMN IF NOT EXISTS "sriNumeroAutorizacion" TEXT`,
  `ALTER TABLE "ContabFactura" ADD COLUMN IF NOT EXISTS "sriFechaAutorizacion" TIMESTAMPTZ`,
  `ALTER TABLE "ContabFactura" ADD COLUMN IF NOT EXISTS "sriXmlAutorizado" TEXT`,
  `ALTER TABLE "ContabFactura" ADD COLUMN IF NOT EXISTS "sriEnviadoEl" TIMESTAMPTZ`,
  `ALTER TABLE "ContabFactura" ADD COLUMN IF NOT EXISTS "sriIntentos" INTEGER NOT NULL DEFAULT 0`,
  // Bitácora técnica de cada envío o consulta al SRI (el detalle que no se muestra en pantalla).
  `CREATE TABLE IF NOT EXISTS "ContabSriEvento" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "facturaId" INTEGER NOT NULL,
    "etapa" TEXT NOT NULL,
    "estado" TEXT NOT NULL,
    "detalle" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabSriEvento_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "ContabSriEvento_factura_idx" ON "ContabSriEvento"("facturaId")`,
  `CREATE INDEX IF NOT EXISTS "ContabFacturaEnvio_factura_idx" ON "ContabFacturaEnvio"("facturaId")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabFacturaEnvio" ADD CONSTRAINT "ContabFacturaEnvio_facturaId_fkey"
      FOREIGN KEY ("facturaId") REFERENCES "ContabFactura"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
];

// 2026-12-09: tablas de «Facturar el mes» y de los recordatorios de cobro. Van al final porque tienen FK a ContabFactura.
import { FACTURACION_MES_DDL } from './facturacion-mes.schema';
import { RECORDATORIOS_DDL } from './cobro-recordatorios.schema';
// 2026-12-15: hoja de cobro de custodias (precio por viaje con bitácora).
import { COBRO_VIAJES_DDL } from './cobro-viajes.schema';
FACTURACION_DDL.push(...FACTURACION_MES_DDL, ...RECORDATORIOS_DDL, ...COBRO_VIAJES_DDL);

// 2026-12-17: la factura dice qué orden de Contratación Pública y qué mes cubre (por ids). Aditivo y opcional; el seguimiento
// de cobro mes a mes lo lee de aquí (ver `contratacion-publica/cobros/`).
FACTURACION_DDL.push(
  `ALTER TABLE "ContabFactura" ADD COLUMN IF NOT EXISTS "cpContratoId" INTEGER`,
  `ALTER TABLE "ContabFactura" ADD COLUMN IF NOT EXISTS "cpMes" TEXT`,
  `CREATE INDEX IF NOT EXISTS "ContabFactura_cp_idx" ON "ContabFactura"("companyId", "cpContratoId", "cpMes")`,
);
