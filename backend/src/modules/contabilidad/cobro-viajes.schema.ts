/**
 * Cobro de custodias («Viajes por cobrar», Fase 2, 2026-12-15). Tablas NUEVAS sin modelo de Prisma, creadas al arrancar.
 * - `ContabCobroViaje`: lo que Contabilidad decide por viaje (valor base, adicionales y su detalle). La columna
 *   `facturaIsyplus` quedó del primer día y ya no se usa: la factura se hace en la app (decisión de Leidy, 2026-12-15).
 * - `ContabCobroViajeLog`: bitácora de cada cambio (quién, cuándo, qué, de cuánto a cuánto y por qué).
 */
export const COBRO_VIAJES_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "ContabCobroViaje" (
    "custodiaId" INTEGER NOT NULL,
    "companyId" INTEGER NOT NULL,
    "precioBase" NUMERIC(12,2),
    "precioExtras" NUMERIC(12,2) NOT NULL DEFAULT 0,
    "extrasDetalle" TEXT NOT NULL DEFAULT '',
    "notaConta" TEXT NOT NULL DEFAULT '',
    "facturaIsyplus" TEXT NOT NULL DEFAULT '',
    "actualizadoPor" INTEGER,
    "actualizadoEn" TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT "ContabCobroViaje_pkey" PRIMARY KEY ("custodiaId")
  )`,
  `CREATE INDEX IF NOT EXISTS "ContabCobroViaje_company_idx" ON "ContabCobroViaje"("companyId")`,
  `CREATE TABLE IF NOT EXISTS "ContabCobroViajeLog" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "custodiaId" INTEGER NOT NULL,
    "userId" INTEGER,
    "userNombre" TEXT NOT NULL DEFAULT '',
    "campo" TEXT NOT NULL,
    "anterior" TEXT NOT NULL DEFAULT '',
    "nuevo" TEXT NOT NULL DEFAULT '',
    "motivo" TEXT NOT NULL DEFAULT '',
    "creadaEn" TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT "ContabCobroViajeLog_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "ContabCobroViajeLog_viaje_idx" ON "ContabCobroViajeLog"("custodiaId", "creadaEn")`,
];
