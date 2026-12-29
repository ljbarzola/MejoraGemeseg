/**
 * Tablas NUEVAS del padrón único de personal (2026-12-09). Todo aditivo: CREATE TABLE / INDEX IF NOT EXISTS al arrancar
 * (los deploys no corren migraciones). Las columnas nuevas del padrón (tabla física «OpGuardia») viven en
 * `contratacion-publica/guardias-listado/guardias-listado.schema.ts` para que las asegure cualquiera de los dos servicios.
 *
 *  - RrhhCargo: catálogo cargo → área (SEGURIDAD | ADMINISTRATIVO), editable en Configuración de RRHH.
 *  - RrhhMotivoSalida: motivos de salida editables; `cuentaRotacion` dice si cuenta para la rotación neta.
 *  - RrhhPersonaConflicto: lo que la unión de listados (OpGuardia + carpetas de RRHH) no quiso pisar. Se revisa a mano.
 *  - RrhhDriveCarpeta: índice de las carpetas de Drive leídas (solo nombres y metadatos, nunca contenido).
 *  - RrhhDriveLectura: cada corrida de la lectura de Drive (progreso, resultado, llamadas hechas).
 *  - RrhhMarcaFecha: desde qué día se guarda un dato nuevo (para avisar que lo anterior está incompleto).
 *  - PersonaPeriodoLaboral: cada paso de una persona por la empresa (ingreso → salida), para los reingresos (2026-12-14).
 */
export const PADRON_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "RrhhCargo" (
    "id" SERIAL PRIMARY KEY,
    "companyId" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "area" TEXT NOT NULL DEFAULT 'SEGURIDAD',
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "RrhhCargo_company_nombre_idx" ON "RrhhCargo"("companyId", lower("nombre"))`,
  // 2026-12-24: «Cuenta para entrenamiento» por cargo (las cifras de inducción, niveles y reentrenamiento son de guardias).
  // El valor inicial se fija UNA vez: solo se rellenan los vacíos, así no se pisa lo que RRHH cambie después.
  `ALTER TABLE "RrhhCargo" ADD COLUMN IF NOT EXISTS "cuentaEntrenamiento" BOOLEAN`,
  `UPDATE "RrhhCargo" SET "cuentaEntrenamiento" = CASE
     WHEN lower("nombre") IN ('guardia', 'supervisor', 'custodio', 'jefe de operaciones') THEN true
     WHEN lower("nombre") IN ('administrativo', 'gerencia', 'coordinador') THEN false
     ELSE "area" = 'SEGURIDAD' END
   WHERE "cuentaEntrenamiento" IS NULL`,
  `CREATE TABLE IF NOT EXISTS "RrhhMotivoSalida" (
    "id" SERIAL PRIMARY KEY,
    "companyId" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    "cuentaRotacion" BOOLEAN NOT NULL DEFAULT true,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "orden" INTEGER NOT NULL DEFAULT 0,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "RrhhMotivoSalida_company_nombre_idx" ON "RrhhMotivoSalida"("companyId", lower("nombre"))`,
  `CREATE TABLE IF NOT EXISTS "RrhhPersonaConflicto" (
    "id" SERIAL PRIMARY KEY,
    "companyId" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "clave" TEXT NOT NULL,
    "personaId" INTEGER,
    "otraPersonaId" INTEGER,
    "detalle" TEXT NOT NULL,
    "resuelto" BOOLEAN NOT NULL DEFAULT false,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "RrhhPersonaConflicto_clave_idx" ON "RrhhPersonaConflicto"("companyId", "tipo", "clave")`,
  `CREATE TABLE IF NOT EXISTS "RrhhDriveCarpeta" (
    "id" SERIAL PRIMARY KEY,
    "companyId" INTEGER NOT NULL,
    "folderId" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "origen" TEXT NOT NULL DEFAULT 'SIN_ASIGNAR',
    "entidadNombre" TEXT,
    "entidadFolderId" TEXT,
    "modificadoEn" TIMESTAMPTZ(3),
    "leidaEn" TIMESTAMPTZ(3),
    "visto" BOOLEAN NOT NULL DEFAULT true,
    "cedulaNombre" TEXT,
    "documentos" JSONB NOT NULL DEFAULT '[]'::jsonb,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "RrhhDriveCarpeta_company_folder_idx" ON "RrhhDriveCarpeta"("companyId", "folderId")`,
  `CREATE TABLE IF NOT EXISTS "RrhhDriveLectura" (
    "id" SERIAL PRIMARY KEY,
    "companyId" INTEGER NOT NULL,
    "estado" TEXT NOT NULL DEFAULT 'EN_CURSO',
    "completa" BOOLEAN NOT NULL DEFAULT false,
    "iniciadaEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "terminadaEn" TIMESTAMPTZ(3),
    "iniciadaPor" INTEGER,
    "actualizadaEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fase" TEXT,
    "carpetasTotal" INTEGER NOT NULL DEFAULT 0,
    "carpetasLeidas" INTEGER NOT NULL DEFAULT 0,
    "carpetasSinCambios" INTEGER NOT NULL DEFAULT 0,
    "llamadasDrive" INTEGER NOT NULL DEFAULT 0,
    "personasTotal" INTEGER NOT NULL DEFAULT 0,
    "conCarpeta" INTEGER NOT NULL DEFAULT 0,
    "sinCarpeta" INTEGER NOT NULL DEFAULT 0,
    "resumen" JSONB,
    "error" TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS "RrhhDriveLectura_company_idx" ON "RrhhDriveLectura"("companyId", "id" DESC)`,
  // 2026-12-10: lectura recursiva, incremental real y robusta (todo aditivo).
  `ALTER TABLE "RrhhDriveCarpeta" ADD COLUMN IF NOT EXISTS "subcarpetas" JSONB NOT NULL DEFAULT '[]'::jsonb`,
  `ALTER TABLE "RrhhDriveCarpeta" ADD COLUMN IF NOT EXISTS "archivosTotal" INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE "RrhhDriveCarpeta" ADD COLUMN IF NOT EXISTS "truncada" BOOLEAN NOT NULL DEFAULT false`,
  `ALTER TABLE "RrhhDriveCarpeta" ADD COLUMN IF NOT EXISTS "error" TEXT`,
  `ALTER TABLE "RrhhDriveLectura" ADD COLUMN IF NOT EXISTS "trabajador" TEXT`,
  `ALTER TABLE "RrhhDriveLectura" ADD COLUMN IF NOT EXISTS "reintentos" INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE "RrhhDriveLectura" ADD COLUMN IF NOT EXISTS "esperaMs" INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE "RrhhDriveLectura" ADD COLUMN IF NOT EXISTS "carpetasConError" INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE "RrhhDriveLectura" ADD COLUMN IF NOT EXISTS "tramos" INTEGER NOT NULL DEFAULT 0`,
  // 2026-12-14: periodos laborales (reingresos). Un reingreso abre un periodo nuevo y NO borra la salida anterior; «OpGuardia» guarda el
  // periodo ACTUAL (fechaIngreso/fechaSalida). Se siembra al arrancar (PadronService). `fechaSalida` nula = periodo abierto.
  `CREATE TABLE IF NOT EXISTS "PersonaPeriodoLaboral" (
    "id" SERIAL PRIMARY KEY,
    "companyId" INTEGER NOT NULL,
    "personaId" INTEGER NOT NULL REFERENCES "OpGuardia"("id") ON DELETE CASCADE,
    "fechaIngreso" DATE,
    "fechaSalida" DATE,
    "motivoSalidaId" INTEGER,
    "cargo" TEXT,
    "notas" TEXT,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "PersonaPeriodoLaboral_persona_idx" ON "PersonaPeriodoLaboral"("personaId", "fechaIngreso")`,
  `CREATE INDEX IF NOT EXISTS "PersonaPeriodoLaboral_company_idx" ON "PersonaPeriodoLaboral"("companyId")`,
  // 2026-12-29: entidad y puesto que tenía la persona AL SALIR (lista de {entidad, contrato, puesto}), para la rotación por entidad:
  // al salir se le puede quitar el puesto y el dato se perdía. Las salidas anteriores quedan en nulo.
  `ALTER TABLE "PersonaPeriodoLaboral" ADD COLUMN IF NOT EXISTS "puestosSalida" JSONB`,
  `CREATE TABLE IF NOT EXISTS "RrhhMarcaFecha" ("clave" TEXT PRIMARY KEY, "fecha" DATE NOT NULL)`,
  `INSERT INTO "RrhhMarcaFecha" ("clave", "fecha") VALUES ('ENTIDAD_AL_SALIR', (now() AT TIME ZONE 'America/Guayaquil')::date) ON CONFLICT DO NOTHING`,
];
