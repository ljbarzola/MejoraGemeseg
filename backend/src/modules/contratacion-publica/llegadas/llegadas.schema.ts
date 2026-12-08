/**
 * «Llegué al puesto» (2026-12-07): tablas NUEVAS que solo lee este código. Mismo mecanismo que
 * ausencias.schema.ts: el despliegue no corre migraciones, así que CPLlegadasModule lo ejecuta al
 * arrancar. Todo es aditivo (CREATE TABLE / INDEX IF NOT EXISTS); ninguna tabla existente cambia.
 *
 * - CPLlegada: una marca por guardia, puesto y día (hora del servidor, ubicación opcional).
 * - CPLlegadaAviso: qué turnos ya se avisaron a supervisión, para no repetir el aviso.
 * - CPLlegadaConfig: tolerancia en minutos por empresa (15 por defecto).
 * - CPPuestoUbicacion: coordenadas y radio de un puesto (sin tocar CPPuestoServicio).
 * - CPLlegadaConsentimiento: quién vio y aceptó el aviso de ubicación y con qué versión del texto.
 * - CPLlegadaPuesto: puestos con el control de llegada encendido (piloto) y desde qué día (= el puesto usa la app del guardia).
 */
export const CP_LLEGADAS_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "CPLlegada" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "puestoId" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "cedula" TEXT NOT NULL,
    "guardiaNombre" TEXT NOT NULL,
    "codigoTurno" TEXT,
    "horaInicio" TEXT,
    "horaFin" TEXT,
    "marcadaEn" TIMESTAMPTZ(3) NOT NULL,
    "latitud" DOUBLE PRECISION,
    "longitud" DOUBLE PRECISION,
    "precisionM" DOUBLE PRECISION,
    "distanciaM" DOUBLE PRECISION,
    "sinUbicacion" BOOLEAN NOT NULL DEFAULT false,
    "motivoSinUbicacion" TEXT,
    "registradaPorId" INTEGER NOT NULL,
    "registradaPorNombre" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CPLlegada_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CPLlegada_unica_idx" ON "CPLlegada"("companyId", "puestoId", "cedula", "fecha")`,
  `CREATE INDEX IF NOT EXISTS "CPLlegada_companyId_fecha_idx" ON "CPLlegada"("companyId", "fecha")`,
  `CREATE TABLE IF NOT EXISTS "CPLlegadaAviso" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "puestoId" INTEGER NOT NULL,
    "cedula" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CPLlegadaAviso_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CPLlegadaAviso_unico_idx" ON "CPLlegadaAviso"("companyId", "puestoId", "cedula", "fecha")`,
  `CREATE TABLE IF NOT EXISTS "CPLlegadaConfig" (
    "companyId" INTEGER NOT NULL,
    "toleranciaMin" INTEGER NOT NULL DEFAULT 15,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CPLlegadaConfig_pkey" PRIMARY KEY ("companyId")
  )`,
  `CREATE TABLE IF NOT EXISTS "CPPuestoUbicacion" (
    "puestoId" INTEGER NOT NULL,
    "companyId" INTEGER NOT NULL,
    "latitud" DOUBLE PRECISION NOT NULL,
    "longitud" DOUBLE PRECISION NOT NULL,
    "radioM" INTEGER NOT NULL DEFAULT 150,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CPPuestoUbicacion_pkey" PRIMARY KEY ("puestoId")
  )`,
  `CREATE TABLE IF NOT EXISTS "CPLlegadaConsentimiento" (
    "userId" INTEGER NOT NULL,
    "companyId" INTEGER NOT NULL,
    "version" TEXT NOT NULL,
    "aceptadoAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CPLlegadaConsentimiento_pkey" PRIMARY KEY ("userId", "version")
  )`,
  `CREATE TABLE IF NOT EXISTS "CPLlegadaPuesto" (
    "puestoId" INTEGER NOT NULL,
    "companyId" INTEGER NOT NULL,
    "activoDesde" DATE NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CPLlegadaPuesto_pkey" PRIMARY KEY ("puestoId")
  )`,
  // App del guardia (2026-12-07): la marca ahora llega del celular del guardia (también sin señal) y cierra con la salida.
  // Columnas aditivas y nulas en una tabla que solo lee este código.
  `ALTER TABLE "CPLlegada" ADD COLUMN IF NOT EXISTS "origen" TEXT`,
  `ALTER TABLE "CPLlegada" ADD COLUMN IF NOT EXISTS "recibidaEn" TIMESTAMPTZ(3)`,
  `ALTER TABLE "CPLlegada" ADD COLUMN IF NOT EXISTS "salidaEn" TIMESTAMPTZ(3)`,
  `ALTER TABLE "CPLlegada" ADD COLUMN IF NOT EXISTS "salidaLatitud" DOUBLE PRECISION`,
  `ALTER TABLE "CPLlegada" ADD COLUMN IF NOT EXISTS "salidaLongitud" DOUBLE PRECISION`,
  `ALTER TABLE "CPLlegada" ADD COLUMN IF NOT EXISTS "salidaPrecisionM" DOUBLE PRECISION`,
  `ALTER TABLE "CPLlegada" ADD COLUMN IF NOT EXISTS "salidaDistanciaM" DOUBLE PRECISION`,
];
