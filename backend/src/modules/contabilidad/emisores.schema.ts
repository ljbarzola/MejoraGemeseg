/**
 * Empresas emisoras de Contabilidad (2026-12-14).
 *
 * Gemeseg, Megamont y Adasmeg tienen cada una su RUC, su certificado y su numeración ante el SRI, pero viven dentro
 * de la MISMA cuenta (el inquilino GEMESEG): NO es multitenencia, `companyId` sigue siendo el único límite de
 * seguridad. `ContabEmisor` es la lista de emisores de una cuenta y reemplaza al «emisor único» que antes colgaba de
 * `ContabFacturaConfig` + `ContabSriConfig` + `ContabRetencionSerie` (esas tablas quedan intactas, solo sirven para
 * sembrar el primer emisor).
 *
 * Todo es aditivo: tabla nueva y columnas `emisorId` nullables en las tablas existentes (el despliegue no corre
 * migraciones). Al arrancar se siembra el primer emisor con la configuración que ya existía y TODO registro sin
 * emisor se asigna a él; solo entonces se cambian los índices únicos de numeración para que incluyan al emisor.
 *
 * Las tablas que se separan por empresa emisora: facturas, notas de crédito, retenciones (recibidas y emitidas),
 * cobros, gastos y sus pagos, caja chica, extractos bancarios y sus movimientos, pagos y ajustes de custodia.
 * Proveedores, tarifas de custodia y la configuración de recordatorios son de toda la cuenta.
 */
import { Logger } from '@nestjs/common';
import { CONTABILIDAD_DDL } from './contabilidad.schema';
import { FACTURACION_DDL } from './facturacion.schema';
import { SRI_DDL } from './sri/sri.schema';
import { GASTOS_DDL } from './gastos.schema';
import { RETENCIONES_EMITIDAS_DDL } from './retenciones-emitidas.schema';
import { CAJA_CHICA_DDL } from './caja-chica.schema';
import { CONCILIACION_DDL } from './conciliacion.schema';
import { PLAN_CUENTAS_DDL } from './plan-cuentas.schema';

/** Tablas que llevan `emisorId` (todas tienen `companyId`). */
export const TABLAS_CON_EMISOR = [
  'ContabFactura', 'ContabNotaCredito', 'ContabCobro', 'ContabRetencion', 'ContabRetencionEmitida',
  'ContabGasto', 'ContabPagoGasto', 'ContabCajaChica', 'ContabCajaChicaReposicion', 'ContabCajaChicaMovimiento',
  'ContabExtracto', 'ContabExtractoMov', 'ContabPagoCustodia', 'ContabAjusteCustodia',
] as const;

export const EMISORES_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "ContabEmisor" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "pilar" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT TRUE,
    "esPrincipal" BOOLEAN NOT NULL DEFAULT FALSE,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "ambiente" INTEGER NOT NULL DEFAULT 1,
    "razonSocial" TEXT NOT NULL DEFAULT '',
    "nombreComercial" TEXT NOT NULL DEFAULT '',
    "ruc" TEXT NOT NULL DEFAULT '',
    "dirMatriz" TEXT NOT NULL DEFAULT '',
    "dirEstablecimiento" TEXT NOT NULL DEFAULT '',
    "obligadoContabilidad" BOOLEAN NOT NULL DEFAULT FALSE,
    "contribuyenteEspecial" TEXT NOT NULL DEFAULT '',
    "contribuyenteRimpe" TEXT NOT NULL DEFAULT '',
    "agenteRetencion" TEXT NOT NULL DEFAULT '',
    "establecimiento" TEXT NOT NULL DEFAULT '001',
    "puntoEmision" TEXT NOT NULL DEFAULT '900',
    "siguienteSecuencial" INTEGER NOT NULL DEFAULT 1,
    "siguienteNotaCredito" INTEGER NOT NULL DEFAULT 1,
    "retEstablecimiento" TEXT NOT NULL DEFAULT '001',
    "retPuntoEmision" TEXT NOT NULL DEFAULT '900',
    "siguienteRetencion" INTEGER NOT NULL DEFAULT 1,
    "diasCredito" INTEGER NOT NULL DEFAULT 30,
    "certP12Enc" TEXT,
    "certClaveEnc" TEXT,
    "certNombreArchivo" TEXT,
    "certTitular" TEXT,
    "certVenceEl" TIMESTAMPTZ,
    "certSubidoEl" TIMESTAMPTZ,
    "logoKey" TEXT,
    "createdBy" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabEmisor_pkey" PRIMARY KEY ("id")
  )`,
  // Nombre corto para las columnas «Empresa» de las tablas (vacío = se usa el nombre completo). Aditiva (2026-12-14).
  `ALTER TABLE "ContabEmisor" ADD COLUMN IF NOT EXISTS "nombreCorto" TEXT NOT NULL DEFAULT ''`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabEmisor_nombre_key" ON "ContabEmisor"("companyId", lower("nombre"))`,
  // Un RUC solo puede ser de un emisor de la cuenta (los emisores sin RUC todavía no chocan entre sí).
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabEmisor_ruc_key" ON "ContabEmisor"("companyId", "ruc") WHERE "ruc" <> ''`,
  `DO $$ BEGIN
    ALTER TABLE "ContabEmisor" ADD CONSTRAINT "ContabEmisor_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  ...TABLAS_CON_EMISOR.flatMap((t) => [
    `ALTER TABLE "${t}" ADD COLUMN IF NOT EXISTS "emisorId" INTEGER`,
    `CREATE INDEX IF NOT EXISTS "${t}_emisor_idx" ON "${t}"("emisorId")`,
    // RESTRICT: un emisor con documentos no se borra nunca (solo se desactiva).
    `DO $$ BEGIN
      ALTER TABLE "${t}" ADD CONSTRAINT "${t}_emisorId_fkey"
        FOREIGN KEY ("emisorId") REFERENCES "ContabEmisor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$`,
  ]),
];

/** Empresas que ya usan Contabilidad (tienen configuración o algún registro): a ellas se les siembra el primer emisor al arrancar. */
const EMPRESAS_CON_DATOS = `(
  SELECT "companyId" FROM "ContabFacturaConfig" UNION SELECT "companyId" FROM "ContabSriConfig"
  UNION SELECT "companyId" FROM "ContabRetencionSerie" UNION SELECT "companyId" FROM "ContabFactura"
  UNION SELECT "companyId" FROM "ContabNotaCredito" UNION SELECT "companyId" FROM "ContabRetencionEmitida"
  UNION SELECT "companyId" FROM "ContabGasto" UNION SELECT "companyId" FROM "ContabCajaChica"
  UNION SELECT "companyId" FROM "ContabExtracto" UNION SELECT "companyId" FROM "ContabPagoCustodia"
  UNION SELECT "companyId" FROM "ContabAjusteCustodia"
)`;

/**
 * Crea el primer emisor (el principal) con lo que ya hubiera en la configuración única. `soloEmpresa` = una empresa en
 * concreto (al primer uso); sin él, todas las que ya usaban Contabilidad. No hace nada si la empresa ya tiene emisores.
 */
export function sqlSembrarPrimerEmisor(soloEmpresa: boolean): string {
  return `INSERT INTO "ContabEmisor" ("companyId", "nombre", "pilar", "esPrincipal", "orden", "ambiente", "razonSocial", "nombreComercial",
      "ruc", "dirMatriz", "dirEstablecimiento", "obligadoContabilidad", "contribuyenteEspecial", "contribuyenteRimpe", "agenteRetencion",
      "establecimiento", "puntoEmision", "siguienteSecuencial", "siguienteNotaCredito", "retEstablecimiento", "retPuntoEmision",
      "siguienteRetencion", "diasCredito", "certP12Enc", "certClaveEnc", "certNombreArchivo", "certTitular", "certVenceEl", "certSubidoEl")
    SELECT c."id", initcap(c."name"), CASE WHEN lower(c."name") LIKE 'gemeseg%' THEN 'GEMESEG' ELSE NULL END, TRUE, 0,
      COALESCE(s."ambiente", 1), COALESCE(s."razonSocial", ''), COALESCE(s."nombreComercial", ''), COALESCE(s."ruc", ''),
      COALESCE(s."dirMatriz", ''), COALESCE(s."dirEstablecimiento", ''), COALESCE(s."obligadoContabilidad", FALSE),
      COALESCE(s."contribuyenteEspecial", ''), COALESCE(s."contribuyenteRimpe", ''), COALESCE(s."agenteRetencion", ''),
      COALESCE(f."establecimiento", '001'), COALESCE(f."puntoEmision", '900'), COALESCE(f."siguienteSecuencial", 1),
      COALESCE(f."siguienteNotaCredito", 1), COALESCE(r."establecimiento", '001'), COALESCE(r."puntoEmision", '900'),
      COALESCE(r."siguiente", 1), COALESCE(f."diasCredito", 30), s."certP12Enc", s."certClaveEnc", s."certNombreArchivo",
      s."certTitular", s."certVenceEl", s."certSubidoEl"
    FROM "Company" c
      LEFT JOIN "ContabSriConfig" s ON s."companyId" = c."id"
      LEFT JOIN "ContabFacturaConfig" f ON f."companyId" = c."id"
      LEFT JOIN "ContabRetencionSerie" r ON r."companyId" = c."id"
    WHERE ${soloEmpresa ? 'c."id" = $1' : `c."id" IN ${EMPRESAS_CON_DATOS}`}
      AND NOT EXISTS (SELECT 1 FROM "ContabEmisor" e WHERE e."companyId" = c."id")
    ON CONFLICT DO NOTHING`;
}

/** Todo registro sin emisor queda asignado al emisor principal de su empresa. */
export function sqlAsignarSinEmisor(tabla: string, soloEmpresa: boolean): string {
  return `UPDATE "${tabla}" t SET "emisorId" = e."id"
    FROM "ContabEmisor" e
    WHERE t."emisorId" IS NULL AND e."companyId" = t."companyId" AND e."esPrincipal" = TRUE${soloEmpresa ? ' AND t."companyId" = $1' : ''}`;
}

/**
 * Los índices únicos de numeración pasan a incluir al emisor (dos RUC distintos pueden tener ambos 001-900-000000001).
 * Se crean DESPUÉS de asignar el emisor a lo existente y ANTES de quitar los viejos.
 */
export const INDICES_POR_EMISOR: string[] = [
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabFactura_emisor_numero_key"
     ON "ContabFactura"("emisorId", "establecimiento", "puntoEmision", "secuencial") WHERE "secuencial" IS NOT NULL`,
  `DROP INDEX IF EXISTS "ContabFactura_numero_key"`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabNotaCredito_emisor_numero_key"
     ON "ContabNotaCredito"("emisorId", "establecimiento", "puntoEmision", "secuencial")`,
  `DROP INDEX IF EXISTS "ContabNotaCredito_numero_key"`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabRetencionEmitida_emisor_numero_key"
     ON "ContabRetencionEmitida"("emisorId", "establecimiento", "puntoEmision", "secuencial")`,
  `DROP INDEX IF EXISTS "ContabRetencionEmitida_numero_key"`,
  // Dos cajas de empresas distintas pueden llamarse igual.
  `CREATE UNIQUE INDEX IF NOT EXISTS "ContabCajaChica_emisor_nombre_key" ON "ContabCajaChica"("companyId", "emisorId", "nombre")`,
  `DROP INDEX IF EXISTS "ContabCajaChica_nombre_key"`,
];

interface PrismaCrudo {
  $executeRawUnsafe(sql: string, ...valores: unknown[]): Promise<number>;
}

const logger = new Logger('ContabilidadEsquema');
const hechos = new WeakMap<object, Promise<void>>();

/**
 * Asegura TODAS las tablas de Contabilidad, en orden, una sola vez por arranque. Los servicios del módulo arrancan a la
 * vez y cada uno creaba sus tablas por su lado; como las columnas de emisor dependen de que todas existan, ahora todos
 * esperan a esta misma promesa. Si algo falla se avisa en el log y el arranque sigue (igual que antes).
 */
export function asegurarEsquemaContabilidad(prisma: PrismaCrudo): Promise<void> {
  let p = hechos.get(prisma);
  if (!p) {
    p = (async () => {
      try {
        for (const lista of [CONTABILIDAD_DDL, FACTURACION_DDL, SRI_DDL, GASTOS_DDL, RETENCIONES_EMITIDAS_DDL, CAJA_CHICA_DDL, CONCILIACION_DDL, EMISORES_DDL, PLAN_CUENTAS_DDL]) {
          for (const sql of lista) await prisma.$executeRawUnsafe(sql);
        }
        const sembrados = await prisma.$executeRawUnsafe(sqlSembrarPrimerEmisor(false));
        if (sembrados > 0) logger.log(`Primer emisor creado en ${sembrados} ${sembrados === 1 ? 'empresa' : 'empresas'} con la configuración que ya tenían.`);
        for (const t of TABLAS_CON_EMISOR) await prisma.$executeRawUnsafe(sqlAsignarSinEmisor(t, false));
        for (const sql of INDICES_POR_EMISOR) await prisma.$executeRawUnsafe(sql);
      } catch (err) {
        logger.error(`No se pudieron asegurar las tablas de Contabilidad: ${(err as Error).message}`);
      }
    })();
    hechos.set(prisma, p);
  }
  return p;
}
