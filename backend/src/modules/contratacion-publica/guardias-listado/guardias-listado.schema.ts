/**
 * Listado base de guardias de Operaciones y Custodias (2026-12-08): tabla NUEVA, propia de Operaciones, separada del
 * padrón de RRHH (EmployeeDriveFolder / Drive). Operaciones no depende de Drive ni de la ficha de RRHH; la cédula es la
 * clave para unir ambos listados en el futuro. El despliegue no corre migraciones: GuardiaModule la crea al arrancar.
 * Todo es aditivo (CREATE TABLE / INDEX IF NOT EXISTS); ninguna tabla existente cambia.
 *
 * - `cedula` es opcional (hay guardias que aún no tienen documento): único por empresa solo cuando existe.
 * - `area`: PUESTOS | CUSTODIAS | AMBOS. YA NO SE USA (2026-12-14: «Trabaja en» salió de pantallas, filtros y Excel; la columna sigue
 *   en la base y nadie la lee). Lo que dice si alguien es custodio es `esCustodio`.
 * - `origen`: MANUAL (alta a mano) | IMPORTADO (Excel) | SEMBRADO («Traer de puestos y viajes»).
 */
export const GUARDIAS_LISTADO_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "OpGuardia" (
    "id" SERIAL PRIMARY KEY,
    "companyId" INTEGER NOT NULL,
    "cedula" TEXT,
    "nombre" TEXT NOT NULL,
    "telefono" TEXT,
    "correo" TEXT,
    "area" TEXT NOT NULL DEFAULT 'AMBOS',
    "fechaIngreso" DATE,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "bajaEn" TIMESTAMPTZ(3),
    "bajaMotivo" TEXT,
    "notas" TEXT,
    "origen" TEXT NOT NULL DEFAULT 'MANUAL',
    "creadoPor" INTEGER,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "OpGuardia_company_cedula_idx" ON "OpGuardia"("companyId", "cedula") WHERE "cedula" IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS "OpGuardia_company_idx" ON "OpGuardia"("companyId")`,
  // ── Padrón único de personal (2026-12-09, dueño RRHH) ─────────────────────────────────────────────────────────
  // «OpGuardia» sigue siendo la tabla física del padrón (igual que CPEntidadPublica es la de las entidades que usan
  // Operaciones y Contratación Pública): se amplía solo con columnas NUEVAS y NULABLES (o con valor por defecto), de modo
  // que una revisión anterior del servidor sigue funcionando sobre ella. Detalle en `.agents/modules/recursos-humanos.md`.
  //  - `cargo`: texto del catálogo RrhhCargo. `areaOrg`: SEGURIDAD (guardias, supervisores…) | ADMINISTRATIVO.
  //  - `fechaSalida` + `motivoSalidaId` (RrhhMotivoSalida): salida real y su motivo. `bajaEn`/`bajaMotivo` se conservan.
  //  - `claveRrhh`: la clave con la que RRHH identificaba a la persona (EmployeeDriveFolder.cedula, a veces «ID-…»):
  //    ficha, documentos, movimientos y asignaciones siguen colgando de ella. `provincia`: solo para quien no tiene puesto.
  //  - `driveCarpetaId` / `driveVinculo`: carpeta que la lectura de Drive (solo lectura) emparejó con la persona.
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "cargo" TEXT`,
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "areaOrg" TEXT NOT NULL DEFAULT 'SEGURIDAD'`,
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "fechaSalida" DATE`,
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "motivoSalidaId" INTEGER`,
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "claveRrhh" TEXT`,
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "provincia" TEXT`,
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "driveCarpetaId" TEXT`,
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "driveVinculo" TEXT`,
  // Capacitación por persona (2026-12-10; aditivas y nulas = «sin dato», nunca se inventa): inducción, Nivel I y II completos y
  // el día en que vence el entrenamiento vigente (con él se sabe si está vencido o por vencer).
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "induccionCompleta" BOOLEAN`,
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "nivelI" BOOLEAN`,
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "nivelII" BOOLEAN`,
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "entrenamientoVence" DATE`,
  // «Es custodio» (2026-12-14): casilla de los datos laborales de la ficha. Nadie queda marcado al crear la columna (sin backfill); el cargo
  // sigue siendo Guardia o Supervisor. Custodias filtra por defecto a los marcados y los selectores de viaje los ponen primero.
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "esCustodio" BOOLEAN NOT NULL DEFAULT false`,
  // Headcount de RRHH (2026-12-14; aditivas y nulas = «sin dato»): datos personales que trae el Excel maestro (sexo, estado civil, lugar de
  // residencia) y el último entrenamiento (el vencimiento `entrenamientoVence` se calcula a 24 meses al guardarlo, o se escribe a mano).
  // Viven en la persona y no en los campos de la ficha porque el listado las filtra y la ficha solo guarda texto libre por cédula.
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "sexo" TEXT`,
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "estadoCivil" TEXT`,
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "lugarResidencia" TEXT`,
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "ultimoEntrenamiento" DATE`,
  // Formación del guardia (2026-12-18; aditivas y nulas = «sin dato»): Bachiller (Sí/No) y la fecha opcional en que hizo Nivel I y Nivel II
  // (esos niveles no vencen). El reentrenamiento reutiliza `ultimoEntrenamiento` / `entrenamientoVence` (+24 meses).
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "bachiller" BOOLEAN`,
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "nivelIFecha" DATE`,
  `ALTER TABLE "OpGuardia" ADD COLUMN IF NOT EXISTS "nivelIIFecha" DATE`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "OpGuardia_company_clave_idx" ON "OpGuardia"("companyId", "claveRrhh") WHERE "claveRrhh" IS NOT NULL`,
];
