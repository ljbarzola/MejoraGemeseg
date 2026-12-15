/**
 * Etapa 2 de Contabilidad (2026-12-07, reemplazo de Isyplus): caja chica.
 *
 * - `ContabCajaChica`: un fondo fijo por responsable (usuario de la empresa). Saldo = fondo − gastos menores pendientes.
 * - `ContabCajaChicaMovimiento`: gasto menor con su comprobante adjunto (StoredFile). Puede ser «con comprobante»
 *   (proveedor + tipo/número/autorización del SRI: al reponer se convierte en un `ContabGasto` de origen CAJA_CHICA,
 *   así entra al reporte de gastos y al ATS) o «sin comprobante» (recibo interno: queda en la reposición, no es gasto
 *   deducible ni va al ATS).
 * - `ContabCajaChicaReposicion`: devuelve al fondo lo gastado; marca los movimientos como REPUESTO y crea los gastos.
 * Tablas nuevas creadas al arrancar, sin modelo Prisma, todo con companyId.
 */
export const CAJA_CHICA_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "ContabCajaChica" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "responsableUserId" INTEGER,
    "responsableNombre" TEXT NOT NULL DEFAULT '',
    "montoFondo" DECIMAL(14,2) NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'ABIERTA',
    "fechaApertura" DATE NOT NULL,
    "cerradaAt" TIMESTAMPTZ,
    "createdBy" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabCajaChica_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ContabCajaChica_monto_check" CHECK ("montoFondo" > 0)
  )`,
  // "ContabCajaChica_nombre_key" (sin emisor) ya no se crea: lo reemplaza ContabCajaChica_emisor_nombre_key (emisores.schema.ts).
  `DO $$ BEGIN
    ALTER TABLE "ContabCajaChica" ADD CONSTRAINT "ContabCajaChica_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  `CREATE TABLE IF NOT EXISTS "ContabCajaChicaReposicion" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "cajaId" INTEGER NOT NULL,
    "numero" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "totalConComprobante" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "totalSinComprobante" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "medio" TEXT NOT NULL DEFAULT 'TRANSFERENCIA',
    "referencia" TEXT NOT NULL DEFAULT '',
    "createdBy" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabCajaChicaReposicion_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabCajaChicaReposicion_numero_key" ON "ContabCajaChicaReposicion"("cajaId", "numero")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabCajaChicaReposicion" ADD CONSTRAINT "ContabCajaChicaReposicion_cajaId_fkey"
      FOREIGN KEY ("cajaId") REFERENCES "ContabCajaChica"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  `CREATE TABLE IF NOT EXISTS "ContabCajaChicaMovimiento" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "cajaId" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "descripcion" TEXT NOT NULL,
    "categoria" TEXT NOT NULL DEFAULT 'OTROS',
    "conComprobante" BOOLEAN NOT NULL DEFAULT TRUE,
    "proveedorId" INTEGER,
    "tipoComprobante" TEXT NOT NULL DEFAULT '',
    "numero" TEXT NOT NULL DEFAULT '',
    "autorizacion" TEXT NOT NULL DEFAULT '',
    "sustento" TEXT NOT NULL DEFAULT '02',
    "subtotal15" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "subtotal0" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "iva" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL,
    "adjuntoKey" TEXT,
    "adjuntoNombre" TEXT,
    "adjuntoTipo" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "reposicionId" INTEGER,
    "gastoId" INTEGER,
    "anuladoMotivo" TEXT,
    "createdBy" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabCajaChicaMovimiento_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ContabCajaChicaMovimiento_total_check" CHECK ("total" > 0)
  )`,
  `CREATE INDEX IF NOT EXISTS "ContabCajaChicaMovimiento_caja_idx" ON "ContabCajaChicaMovimiento"("cajaId", "estado")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabCajaChicaMovimiento" ADD CONSTRAINT "ContabCajaChicaMovimiento_cajaId_fkey"
      FOREIGN KEY ("cajaId") REFERENCES "ContabCajaChica"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  // M-053 (2026-12-15): ingreso a la caja (dinero que entra fuera de la reposición: devolución, aporte, reintegro). Suma al saldo.
  `CREATE TABLE IF NOT EXISTS "ContabCajaChicaIngreso" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "cajaId" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "concepto" TEXT NOT NULL,
    "monto" DECIMAL(14,2) NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'ACTIVO',
    "anuladoMotivo" TEXT,
    "createdBy" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabCajaChicaIngreso_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ContabCajaChicaIngreso_monto_check" CHECK ("monto" > 0)
  )`,
  `CREATE INDEX IF NOT EXISTS "ContabCajaChicaIngreso_caja_idx" ON "ContabCajaChicaIngreso"("cajaId", "estado")`,
  `DO $$ BEGIN
    ALTER TABLE "ContabCajaChicaIngreso" ADD CONSTRAINT "ContabCajaChicaIngreso_cajaId_fkey"
      FOREIGN KEY ("cajaId") REFERENCES "ContabCajaChica"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
];
