/**
 * Marcaciones, alarmas y monitoreo de las custodias (2026-12-03, Fase C). Se crea al arrancar, sin migraciones, y todo
 * es aditivo: tablas nuevas (nadie más las lee) y columnas nuevas con valor por defecto o nulas en tablas que ya
 * existen. Un deploy anterior sigue funcionando con ellas. Estas tablas no tienen modelo de Prisma: se usan con SQL.
 * La columna nueva de `Custodia` (modelo de Prisma) va aparte, en src/prisma/custodia-campo.schema.ts.
 */

/** Motivos de parada que se ofrecen mientras la empresa no configure los suyos. */
export const MOTIVOS_PARADA_DEFECTO = [
  'Gasolinera',
  'Comida',
  'Control',
  'Descanso',
  'Falla mecánica',
];

const FK = (tabla: string, columna: string, destino: string) =>
  `DO $$ BEGIN
    ALTER TABLE "${tabla}" ADD CONSTRAINT "${tabla}_${columna}_fkey"
      FOREIGN KEY ("${columna}") REFERENCES "${destino}"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`;

export const CUSTODIAS_SEGUIMIENTO_DDL: string[] = [
  // Configuración por empresa (valores por defecto de cada viaje; se copian al seguimiento al salir).
  `ALTER TABLE "CustodiaConfig" ADD COLUMN IF NOT EXISTS "intervaloMarcacionMin" INTEGER NOT NULL DEFAULT 30`,
  `ALTER TABLE "CustodiaConfig" ADD COLUMN IF NOT EXISTS "ubicacionAutoMin" INTEGER NOT NULL DEFAULT 5`,
  `ALTER TABLE "CustodiaConfig" ADD COLUMN IF NOT EXISTS "toleranciaMarcacionMin" INTEGER NOT NULL DEFAULT 5`,
  `ALTER TABLE "CustodiaConfig" ADD COLUMN IF NOT EXISTS "paradaMinutos" INTEGER NOT NULL DEFAULT 10`,
  `ALTER TABLE "CustodiaConfig" ADD COLUMN IF NOT EXISTS "paradaRadioM" INTEGER NOT NULL DEFAULT 150`,
  `ALTER TABLE "CustodiaConfig" ADD COLUMN IF NOT EXISTS "puntoRutaRadioM" INTEGER NOT NULL DEFAULT 300`,
  // Nulo = los motivos de por defecto (MOTIVOS_PARADA_DEFECTO).
  `ALTER TABLE "CustodiaConfig" ADD COLUMN IF NOT EXISTS "paradaMotivos" JSONB`,

  // M-087 (2026-12-15): desde cuántas horas antes de salir el celular del custodio ve ruta, contenedor y hora (0 = siempre).
  `ALTER TABLE "CustodiaConfig" ADD COLUMN IF NOT EXISTS "horasDetalleCampo" INTEGER NOT NULL DEFAULT 2`,

  // M-086 (2026-12-15): personas marcadas con el perfil «Consola» (seguimiento, alertas y salida; sin editar viajes).
  `CREATE TABLE IF NOT EXISTS "CustodiaConsola" (
    "companyId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "porUserId" INTEGER,
    "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT "CustodiaConsola_pkey" PRIMARY KEY ("companyId", "userId")
  )`,

  // Datos extra de un evento: {intacta} en MARCACION, {motivo, autorizada} en las paradas.
  `ALTER TABLE "CustodiaEvento" ADD COLUMN IF NOT EXISTS "datos" JSONB`,
  // Coordenadas opcionales de un punto de la ruta («Ubicar en el mapa»).
  `ALTER TABLE "CustodiaRutaPunto" ADD COLUMN IF NOT EXISTS "lat" DOUBLE PRECISION`,
  `ALTER TABLE "CustodiaRutaPunto" ADD COLUMN IF NOT EXISTS "lng" DOUBLE PRECISION`,

  // Estado vivo del seguimiento de un viaje (una fila por viaje; se reinicia si el viaje vuelve a salir).
  `CREATE TABLE IF NOT EXISTS "CustodiaSeguimiento" (
    "custodiaId" INTEGER NOT NULL,
    "companyId" INTEGER NOT NULL,
    "intervaloMin" INTEGER NOT NULL,
    "toleranciaMin" INTEGER NOT NULL,
    "ubicacionAutoMin" INTEGER NOT NULL,
    "iniciadoEn" TIMESTAMPTZ NOT NULL,
    "proximaMarcacionEn" TIMESTAMPTZ NOT NULL,
    "ultimaMarcacionEn" TIMESTAMPTZ,
    "ultimaLat" DOUBLE PRECISION,
    "ultimaLng" DOUBLE PRECISION,
    "ultimaPrecisionM" DOUBLE PRECISION,
    "ultimaUbicacionEn" TIMESTAMPTZ,
    "ultimaSenalEn" TIMESTAMPTZ,
    "permisoUbicacion" TEXT,
    "bateria" INTEGER,
    "paradaDesde" TIMESTAMPTZ,
    "paradaLat" DOUBLE PRECISION,
    "paradaLng" DOUBLE PRECISION,
    "cerradoEn" TIMESTAMPTZ,
    CONSTRAINT "CustodiaSeguimiento_pkey" PRIMARY KEY ("custodiaId")
  )`,
  `CREATE INDEX IF NOT EXISTS "CustodiaSeguimiento_abiertos_idx" ON "CustodiaSeguimiento"("companyId") WHERE "cerradoEn" IS NULL`,
  FK('CustodiaSeguimiento', 'custodiaId', 'Custodia'),

  // Puntos de ubicación. AUTO se borran a los 400 días; los de marcaciones y eventos se conservan con el viaje.
  `CREATE TABLE IF NOT EXISTS "CustodiaUbicacion" (
    "id" BIGSERIAL NOT NULL,
    "custodiaId" INTEGER NOT NULL,
    "companyId" INTEGER NOT NULL,
    "clientUuid" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "precisionM" DOUBLE PRECISION,
    "tomadaEn" TIMESTAMPTZ NOT NULL,
    "recibidaEn" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "origen" TEXT NOT NULL DEFAULT 'AUTO',
    CONSTRAINT "CustodiaUbicacion_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CustodiaUbicacion_clientUuid_key" ON "CustodiaUbicacion"("clientUuid")`,
  `CREATE INDEX IF NOT EXISTS "CustodiaUbicacion_custodiaId_tomadaEn_idx" ON "CustodiaUbicacion"("custodiaId", "tomadaEn")`,
  `CREATE INDEX IF NOT EXISTS "CustodiaUbicacion_auto_tomadaEn_idx" ON "CustodiaUbicacion"("tomadaEn") WHERE "origen" = 'AUTO'`,
  FK('CustodiaUbicacion', 'custodiaId', 'Custodia'),

  // Alertas: una por (viaje, tipo, clave); la clave identifica el hecho, así detectar() nunca repite una alerta.
  `CREATE TABLE IF NOT EXISTS "CustodiaAlerta" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "custodiaId" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "severidad" TEXT NOT NULL,
    "clave" TEXT NOT NULL,
    "venceEn" TIMESTAMPTZ,
    "creadaEn" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "eventoUuid" TEXT,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "atendidaEn" TIMESTAMPTZ,
    "atendidaPorUserId" INTEGER,
    "atendidaNombre" TEXT,
    "nota" TEXT,
    "resueltaAuto" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "CustodiaAlerta_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CustodiaAlerta_custodiaId_tipo_clave_key" ON "CustodiaAlerta"("custodiaId", "tipo", "clave")`,
  `CREATE INDEX IF NOT EXISTS "CustodiaAlerta_abiertas_idx" ON "CustodiaAlerta"("companyId") WHERE "atendidaEn" IS NULL`,
  `CREATE INDEX IF NOT EXISTS "CustodiaAlerta_custodiaId_idx" ON "CustodiaAlerta"("custodiaId")`,
  FK('CustodiaAlerta', 'custodiaId', 'Custodia'),
];
