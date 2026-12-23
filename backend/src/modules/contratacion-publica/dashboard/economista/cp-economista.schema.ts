/**
 * Tablas nuevas del informe mensual para Gerencia / Economista (2026-12-15). Todas son NUEVAS y las lee solo este
 * código (no se tocan tablas existentes); el módulo las crea al arrancar con `IF NOT EXISTS`, igual que bitacoras.schema.ts.
 * El script `backend/scripts/cargar-cp-economista.ts` usa este mismo SQL.
 *
 *  - CPContratoEconomia: 1 fila por contrato con los datos de la orden de compra que el informe necesita y el contrato no
 *    tenía (lugar y región del servicio, puestos contratados, horas del turno, armamento, duración, CUR devengados).
 *  - CPFotoMensual: serie mensual que crece sola (foto del mes) y cifras históricas que el área ya tenía (FACTURADO_AREA).
 */
export const CP_ECONOMISTA_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "CPContratoEconomia" (
    "contratoId" INTEGER NOT NULL,
    "companyId" INTEGER NOT NULL,
    "lugarServicio" TEXT,
    "provincia" TEXT,
    "region" TEXT,
    "puestosContratados" INTEGER,
    "horasServicio" INTEGER,
    "armamento" TEXT,
    "supervisor" TEXT,
    "duracionMeses" INTEGER,
    "curDevengado" INTEGER,
    "observacion" TEXT,
    "baja" BOOLEAN NOT NULL DEFAULT false,
    "origen" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CPContratoEconomia_pkey" PRIMARY KEY ("contratoId"),
    CONSTRAINT "CPContratoEconomia_contratoId_fkey" FOREIGN KEY ("contratoId") REFERENCES "CPContrato"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  'CREATE INDEX IF NOT EXISTS "CPContratoEconomia_companyId_idx" ON "CPContratoEconomia"("companyId")',
  // Columnas del Excel del área que faltaban (v2, 2026-12-15): aditivas y nullable, para que la carga no deje nada fuera.
  //  armaLetal..decomiso = cuántas armas de cada tipo lleva la orden (columnas «ARMA LETAL», «ARMA MÓVIL», «ARMA FOGUEO»,
  //  «ARMA TRAUMÁTICA», «NO HAY ARMA», «DECOMISO»); facturaMensualArea = «FACTURA MENSUAL»; variacionEmisionCur y
  //  variacionDesembolso = las dos columnas «VARIACIÓN» (se guardan tal cual; su regla está por confirmar con el área);
  //  estadoArea = el texto de «ESTADO» como lo escribió el área (p. ej. «DAR DE BAJA LA ORDEN»).
  'ALTER TABLE "CPContratoEconomia" ADD COLUMN IF NOT EXISTS "armaLetal" INTEGER',
  'ALTER TABLE "CPContratoEconomia" ADD COLUMN IF NOT EXISTS "armaMovil" INTEGER',
  'ALTER TABLE "CPContratoEconomia" ADD COLUMN IF NOT EXISTS "armaFogueo" INTEGER',
  'ALTER TABLE "CPContratoEconomia" ADD COLUMN IF NOT EXISTS "armaTraumatica" INTEGER',
  'ALTER TABLE "CPContratoEconomia" ADD COLUMN IF NOT EXISTS "sinArma" INTEGER',
  'ALTER TABLE "CPContratoEconomia" ADD COLUMN IF NOT EXISTS "decomiso" INTEGER',
  'ALTER TABLE "CPContratoEconomia" ADD COLUMN IF NOT EXISTS "facturaMensualArea" DOUBLE PRECISION',
  'ALTER TABLE "CPContratoEconomia" ADD COLUMN IF NOT EXISTS "variacionEmisionCur" DOUBLE PRECISION',
  'ALTER TABLE "CPContratoEconomia" ADD COLUMN IF NOT EXISTS "variacionDesembolso" DOUBLE PRECISION',
  'ALTER TABLE "CPContratoEconomia" ADD COLUMN IF NOT EXISTS "estadoArea" TEXT',
  `CREATE TABLE IF NOT EXISTS "CPFotoMensual" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "mes" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "datos" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CPFotoMensual_pkey" PRIMARY KEY ("id")
  )`,
  'CREATE UNIQUE INDEX IF NOT EXISTS "CPFotoMensual_companyId_mes_tipo_key" ON "CPFotoMensual"("companyId", "mes", "tipo")',
  // Ajustes del Dashboard (2026-12-17): desde cuántos contratos en una provincia conviene un asesor comercial. Una fila por empresa.
  `CREATE TABLE IF NOT EXISTS "CPConfigDashboard" (
    "companyId" INTEGER NOT NULL,
    "umbralContratosProvincia" INTEGER NOT NULL DEFAULT 10,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CPConfigDashboard_pkey" PRIMARY KEY ("companyId")
  )`,
];

/** Armamento de la orden según el texto de su descripción («… con arma de fuego letal»). */
export function armamentoDeDescripcion(desc: string | null | undefined): string | null {
  const d = (desc ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (!d) return null;
  if (/sin arma|no hay arma/.test(d)) return 'SIN_ARMA';
  if (/fogueo/.test(d)) return 'FOGUEO';
  if (/traumatic/.test(d)) return 'TRAUMATICO';
  if (/arma|fuego/.test(d)) return 'LETAL';
  return null;
}

/** Horas del servicio según la descripción («Punto de servicio institucional de 24 horas…»). */
export function horasDeDescripcion(desc: string | null | undefined): number | null {
  const m = /(\d{1,2})\s*horas/i.exec(desc ?? '');
  return m ? +m[1] : null;
}
