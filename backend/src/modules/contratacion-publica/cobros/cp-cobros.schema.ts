/**
 * Seguimiento de cobro mes a mes de cada orden de Contratación Pública (2026-12-17). Todo es ADITIVO y se asegura al
 * arrancar con `IF NOT EXISTS` (el despliegue no corre migraciones); nada se borra ni se renombra.
 *
 *  - `ContabFactura.cpContratoId` y `cpMes` (se agregan en `contabilidad/facturacion.schema.ts`, donde nace esa tabla): la factura dice qué orden y qué mes cubre (por ids, no por texto).
 *    La factura es del módulo Contabilidad; aquí solo se agregan estas dos columnas.
 *  - `CPCobroMes`: el CUR de un mes de una orden (lo registra Contratación Pública). Una fila = «CUR emitido».
 *    `porConfirmar` marca los que vienen de convertir el antiguo número «CUR registrados» de la orden: se sabe que existen,
 *    pero no su número ni su fecha.
 *  - `CPCobroConfig`: plazos de los avisos y desde qué mes se cuentan (una fila por empresa).
 *  - `CPCobroAviso`: qué mes ya se avisó en cada paso, para no repetir el aviso.
 * El «pago» no se guarda aquí: sale de los cobros de Contabilidad sobre la factura.
 */
export const CP_COBROS_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "CPCobroMes" (
    "contratoId" INTEGER NOT NULL,
    "mes" TEXT NOT NULL,
    "companyId" INTEGER NOT NULL,
    "curNumero" TEXT,
    "curFecha" DATE,
    "porConfirmar" BOOLEAN NOT NULL DEFAULT FALSE,
    "updatedBy" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CPCobroMes_pkey" PRIMARY KEY ("contratoId", "mes"),
    CONSTRAINT "CPCobroMes_contratoId_fkey" FOREIGN KEY ("contratoId") REFERENCES "CPContrato"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS "CPCobroMes_company_idx" ON "CPCobroMes"("companyId", "mes")`,
  `CREATE TABLE IF NOT EXISTS "CPCobroConfig" (
    "companyId" INTEGER NOT NULL,
    "diasSinFactura" INTEGER NOT NULL DEFAULT 10,
    "diasSinCur" INTEGER NOT NULL DEFAULT 15,
    "diasSinPago" INTEGER NOT NULL DEFAULT 30,
    "contarDesde" TEXT,
    "ultimaRevision" DATE,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CPCobroConfig_pkey" PRIMARY KEY ("companyId")
  )`,
  `CREATE TABLE IF NOT EXISTS "CPCobroAviso" (
    "contratoId" INTEGER NOT NULL,
    "mes" TEXT NOT NULL,
    "paso" TEXT NOT NULL,
    "companyId" INTEGER NOT NULL,
    "avisadoAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CPCobroAviso_pkey" PRIMARY KEY ("contratoId", "mes", "paso"),
    CONSTRAINT "CPCobroAviso_contratoId_fkey" FOREIGN KEY ("contratoId") REFERENCES "CPContrato"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
];

/** Clave de la conversión de una sola vez del antiguo «CUR registrados» (número por orden) a meses con CUR emitido. */
export const MIGRACION_CUR_MESES = 'cp-cobros-cur-meses-2026-12';
