/**
 * Inicio de custodia, alerta «sin iniciar» y hechos para el cobro (2026-12-15, Fase 2). Todo aditivo, sin migraciones:
 * columnas nuevas y nulas en `Custodia` (sin tocar schema.prisma: se leen y escriben con SQL) y tablas nuevas.
 */
export const CUSTODIAS_COBRO_DDL: string[] = [
  // La hora PROGRAMADA de salida se conserva aparte de la real (`fechaHoraSalida` se sobrescribe al marcar «Salió»).
  // Instante real (timestamptz). `inicioAutomaticoEn`: el viaje arrancó solo con la primera foto (la salida del celular lo confirma).
  `DO $$ BEGIN
    IF to_regclass('"Custodia"') IS NOT NULL THEN
      ALTER TABLE "Custodia" ADD COLUMN IF NOT EXISTS "horaProgramadaSalida" TIMESTAMPTZ;
      ALTER TABLE "Custodia" ADD COLUMN IF NOT EXISTS "inicioAutomaticoEn" TIMESTAMPTZ;
      -- Relleno: en un viaje que aún no sale, la hora que tiene es la programada. (fechaHoraSalida es timestamp UTC de Prisma.)
      UPDATE "Custodia" SET "horaProgramadaSalida" = "fechaHoraSalida" AT TIME ZONE 'UTC'
        WHERE "horaProgramadaSalida" IS NULL AND "fechaHoraSalida" IS NOT NULL AND "estado"::text = 'LISTO_PARA_CUSTODIAR';
    END IF;
  END $$`,

  // Configuración por empresa del aviso «Custodia sin iniciar» y de la lista «Por salir» de Monitoreo.
  `CREATE TABLE IF NOT EXISTS "CustodiaInicioConfig" (
    "companyId" INTEGER NOT NULL,
    "sinIniciarMin" INTEGER NOT NULL DEFAULT 10,
    "porSalirMin" INTEGER NOT NULL DEFAULT 30,
    "actualizadoEn" TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT "CustodiaInicioConfig_pkey" PRIMARY KEY ("companyId")
  )`,

  // HECHOS del viaje que Operaciones deja anotados para el cobro. Nunca montos: eso lo pone Contabilidad.
  `CREATE TABLE IF NOT EXISTS "CustodiaCobroHechos" (
    "custodiaId" INTEGER NOT NULL,
    "companyId" INTEGER NOT NULL,
    "esperaHoras" NUMERIC(6,2),
    "kmExtra" NUMERIC(8,1),
    "novedades" JSONB NOT NULL DEFAULT '[]',
    "guiaFirmadaManual" BOOLEAN,
    "observacionesConta" TEXT NOT NULL DEFAULT '',
    "actualizadoPor" INTEGER,
    "actualizadoEn" TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT "CustodiaCobroHechos_pkey" PRIMARY KEY ("custodiaId")
  )`,
  `CREATE INDEX IF NOT EXISTS "CustodiaCobroHechos_company_idx" ON "CustodiaCobroHechos"("companyId")`,
  `DO $$ BEGIN
    ALTER TABLE "CustodiaCobroHechos" ADD CONSTRAINT "CustodiaCobroHechos_custodiaId_fkey"
      FOREIGN KEY ("custodiaId") REFERENCES "Custodia"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
];
