/**
 * App del guardia (`/guardia`, 2026-12-07): tablas NUEVAS que solo lee este código. Igual que llegadas.schema.ts, el
 * despliegue no corre migraciones: GuardiaModule las crea al arrancar. Todo es aditivo (CREATE TABLE / INDEX IF NOT
 * EXISTS); ninguna tabla existente cambia. Mismo diseño que los celulares de Custodias, en tablas propias (los guardias
 * no son custodios y la oficina los administra aparte).
 *
 * - GuardiaDispositivo / GuardiaDispositivoCodigo: celulares vinculados con un código de un solo uso; `puestoId` = celular
 *   fijo del puesto (solo sirve para ese puesto). Solo se guarda el hash del token.
 * - GuardiaPin: PIN de 4 dígitos por cédula (hash scrypt).
 * - GuardiaSesion: quién entró en qué celular (token con hash). Una sesión abierta por celular.
 * - GuardiaConsentimiento: aviso de ubicación y cámara aceptado por cédula y versión del texto.
 * - GuardiaRegistro: TODO lo que registra el guardia (llegada, salida, novedades, rondas, visitas, vehículos, entrega y
 *   recepción de turno, consignas leídas, pánico). `clientUuid` lo hace idempotente (cola sin señal). `fecha` = día del
 *   turno (un turno de noche que pasa la medianoche queda en el día en que empezó). `refId` = la entrada que cierra
 *   una salida de visita/vehículo, la entrega que se recibe o el punto de ronda.
 * - GuardiaConsigna / GuardiaConsignaLectura: consignas del puesto y quién las leyó y a qué hora.
 * - GuardiaAlerta: pánico con su atención y cierre (trazabilidad).
 * - GuardiaPuntoRonda: puntos con su código de QR. GuardiaPuestoConfig: módulos que el puesto activa.
 */
export const GUARDIA_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "GuardiaDispositivo" (
    "id" SERIAL PRIMARY KEY,
    "companyId" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "puestoId" INTEGER,
    "tokenHash" TEXT NOT NULL,
    "creadoPor" INTEGER,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ultimoUso" TIMESTAMPTZ(3),
    "revocadoEn" TIMESTAMPTZ(3),
    "intentosFallidos" INTEGER NOT NULL DEFAULT 0,
    "bloqueadoHasta" TIMESTAMPTZ(3)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "GuardiaDispositivo_token_idx" ON "GuardiaDispositivo"("tokenHash")`,
  `CREATE INDEX IF NOT EXISTS "GuardiaDispositivo_company_idx" ON "GuardiaDispositivo"("companyId")`,
  `CREATE TABLE IF NOT EXISTS "GuardiaDispositivoCodigo" (
    "id" SERIAL PRIMARY KEY,
    "companyId" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "puestoId" INTEGER,
    "codigoHash" TEXT NOT NULL,
    "expiraEn" TIMESTAMPTZ(3) NOT NULL,
    "creadoPor" INTEGER,
    "dispositivoId" INTEGER
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "GuardiaDispositivoCodigo_hash_idx" ON "GuardiaDispositivoCodigo"("codigoHash")`,
  `CREATE TABLE IF NOT EXISTS "GuardiaPin" (
    "companyId" INTEGER NOT NULL,
    "cedula" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "pinHash" TEXT NOT NULL,
    "creadoPor" INTEGER,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GuardiaPin_pkey" PRIMARY KEY ("companyId", "cedula")
  )`,
  `CREATE TABLE IF NOT EXISTS "GuardiaSesion" (
    "id" SERIAL PRIMARY KEY,
    "companyId" INTEGER NOT NULL,
    "dispositivoId" INTEGER NOT NULL,
    "cedula" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "creadaEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cerradaEn" TIMESTAMPTZ(3)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "GuardiaSesion_token_idx" ON "GuardiaSesion"("tokenHash")`,
  `CREATE INDEX IF NOT EXISTS "GuardiaSesion_dispositivo_idx" ON "GuardiaSesion"("dispositivoId")`,
  `CREATE TABLE IF NOT EXISTS "GuardiaConsentimiento" (
    "companyId" INTEGER NOT NULL,
    "cedula" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "dispositivoId" INTEGER,
    "aceptadoAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GuardiaConsentimiento_pkey" PRIMARY KEY ("companyId", "cedula", "version")
  )`,
  `CREATE TABLE IF NOT EXISTS "GuardiaRegistro" (
    "id" SERIAL PRIMARY KEY,
    "companyId" INTEGER NOT NULL,
    "puestoId" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "cedula" TEXT NOT NULL,
    "guardiaNombre" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "categoria" TEXT,
    "texto" TEXT,
    "datos" JSONB,
    "refId" INTEGER,
    "urgente" BOOLEAN NOT NULL DEFAULT false,
    "fotoKey" TEXT,
    "origenFoto" TEXT,
    "latitud" DOUBLE PRECISION,
    "longitud" DOUBLE PRECISION,
    "precisionM" DOUBLE PRECISION,
    "distanciaM" DOUBLE PRECISION,
    "motivoSinUbicacion" TEXT,
    "horaCelular" TIMESTAMPTZ(3) NOT NULL,
    "recibidoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clientUuid" TEXT NOT NULL,
    "dispositivoId" INTEGER,
    "sesionId" INTEGER
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "GuardiaRegistro_uuid_idx" ON "GuardiaRegistro"("companyId", "clientUuid")`,
  `CREATE INDEX IF NOT EXISTS "GuardiaRegistro_puesto_fecha_idx" ON "GuardiaRegistro"("companyId", "puestoId", "fecha")`,
  `CREATE INDEX IF NOT EXISTS "GuardiaRegistro_puesto_hora_idx" ON "GuardiaRegistro"("companyId", "puestoId", "horaCelular")`,
  `CREATE INDEX IF NOT EXISTS "GuardiaRegistro_ref_idx" ON "GuardiaRegistro"("refId")`,
  `CREATE TABLE IF NOT EXISTS "GuardiaConsigna" (
    "id" SERIAL PRIMARY KEY,
    "companyId" INTEGER NOT NULL,
    "puestoId" INTEGER NOT NULL,
    "titulo" TEXT NOT NULL,
    "texto" TEXT NOT NULL,
    "tipo" TEXT NOT NULL DEFAULT 'FIJA',
    "desde" TIMESTAMPTZ(3),
    "hasta" TIMESTAMPTZ(3),
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "creadoPorId" INTEGER,
    "creadoPorNombre" TEXT NOT NULL DEFAULT '',
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "GuardiaConsigna_puesto_idx" ON "GuardiaConsigna"("companyId", "puestoId")`,
  `CREATE TABLE IF NOT EXISTS "GuardiaConsignaLectura" (
    "consignaId" INTEGER NOT NULL,
    "companyId" INTEGER NOT NULL,
    "cedula" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "leidaEn" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "GuardiaConsignaLectura_pkey" PRIMARY KEY ("consignaId", "cedula")
  )`,
  `CREATE TABLE IF NOT EXISTS "GuardiaAlerta" (
    "id" SERIAL PRIMARY KEY,
    "companyId" INTEGER NOT NULL,
    "puestoId" INTEGER NOT NULL,
    "registroId" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'ABIERTA',
    "cedula" TEXT NOT NULL,
    "guardiaNombre" TEXT NOT NULL,
    "texto" TEXT,
    "latitud" DOUBLE PRECISION,
    "longitud" DOUBLE PRECISION,
    "creadaEn" TIMESTAMPTZ(3) NOT NULL,
    "recibidaEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atendidaPorId" INTEGER,
    "atendidaPorNombre" TEXT,
    "atendidaEn" TIMESTAMPTZ(3),
    "cerradaPorId" INTEGER,
    "cerradaPorNombre" TEXT,
    "cerradaEn" TIMESTAMPTZ(3),
    "notaCierre" TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS "GuardiaAlerta_estado_idx" ON "GuardiaAlerta"("companyId", "estado")`,
  `CREATE TABLE IF NOT EXISTS "GuardiaPuntoRonda" (
    "id" SERIAL PRIMARY KEY,
    "companyId" INTEGER NOT NULL,
    "puestoId" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,
    "latitud" DOUBLE PRECISION,
    "longitud" DOUBLE PRECISION,
    "radioM" INTEGER NOT NULL DEFAULT 50,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "GuardiaPuntoRonda_codigo_idx" ON "GuardiaPuntoRonda"("companyId", "codigo")`,
  `CREATE TABLE IF NOT EXISTS "GuardiaPuestoConfig" (
    "puestoId" INTEGER PRIMARY KEY,
    "companyId" INTEGER NOT NULL,
    "visitas" BOOLEAN NOT NULL DEFAULT false,
    "vehiculos" BOOLEAN NOT NULL DEFAULT false,
    "rondasCadaMin" INTEGER,
    "actualizadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  // 2026-12-08: «Eliminar» un celular lo saca de la lista sin borrar la fila (sus registros siguen mostrando su nombre).
  `ALTER TABLE "GuardiaDispositivo" ADD COLUMN IF NOT EXISTS "archivadoEn" TIMESTAMPTZ(3)`,
  // 2026-12-08: ítems que un guardia agrega a la lista de relevo desde la app. La oficina los acepta (pasan a la
  // Dotación del puesto, CPPuestoDotacion) o los descarta; mientras están PENDIENTE salen «por confirmar» en los relevos.
  `CREATE TABLE IF NOT EXISTS "GuardiaItemPropuesto" (
    "id" SERIAL PRIMARY KEY,
    "companyId" INTEGER NOT NULL,
    "puestoId" INTEGER NOT NULL,
    "item" TEXT NOT NULL,
    "cantidad" INTEGER,
    "ambito" TEXT NOT NULL DEFAULT 'GEMESEG',
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "registroId" INTEGER,
    "propuestoPorCedula" TEXT NOT NULL,
    "propuestoPorNombre" TEXT NOT NULL,
    "propuestoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resueltoPorId" INTEGER,
    "resueltoPorNombre" TEXT,
    "resueltoEn" TIMESTAMPTZ(3)
  )`,
  `CREATE INDEX IF NOT EXISTS "GuardiaItemPropuesto_puesto_idx" ON "GuardiaItemPropuesto"("companyId", "puestoId", "estado")`,
];
