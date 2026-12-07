/**
 * Tablas del portal de clientes de Custodias (2026-12-04), creadas al arrancar (el despliegue no corre migraciones).
 *
 * Son TABLAS NUEVAS que solo lee el código del portal: un servidor anterior sigue funcionando sin ellas. No tienen
 * modelo de Prisma (se usan con SQL directo, como las demás Custodia*). El cliente del portal NO es un `User`:
 * vive aquí, con su propia contraseña y sus propias sesiones, y por eso jamás llega a una ruta ni a un permiso
 * internos.
 *
 *  - CustodiaPortalUsuario: un acceso = un correo de un cliente del Directorio (`SalesClient`) de una empresa.
 *    `passwordHash` y `invitacionTokenHash` guardan solo hashes (scrypt y sha256); el enlace en claro nunca se guarda.
 *  - CustodiaPortalSesion: sesión opaca `cp_…`; se guarda el sha256 del token.
 */
export const CUSTODIAS_PORTAL_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "CustodiaPortalUsuario" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "salesClientId" INTEGER NOT NULL,
    "email" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "passwordHash" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "invitacionTokenHash" TEXT,
    "invitacionVence" TIMESTAMPTZ,
    "debeDefinirContrasena" BOOLEAN NOT NULL DEFAULT true,
    "ultimoIngresoEn" TIMESTAMPTZ,
    "creadoPor" INTEGER,
    "creadoEn" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "desactivadoEn" TIMESTAMPTZ,
    "desactivadoPor" INTEGER,
    CONSTRAINT "CustodiaPortalUsuario_pkey" PRIMARY KEY ("id")
  )`,
  // Un correo no se repite dentro de la empresa (se guarda en minúsculas).
  `CREATE UNIQUE INDEX IF NOT EXISTS "CustodiaPortalUsuario_companyId_email_key"
     ON "CustodiaPortalUsuario"("companyId", "email")`,
  `CREATE INDEX IF NOT EXISTS "CustodiaPortalUsuario_salesClientId_idx" ON "CustodiaPortalUsuario"("salesClientId")`,
  `CREATE INDEX IF NOT EXISTS "CustodiaPortalUsuario_email_idx" ON "CustodiaPortalUsuario"("email")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CustodiaPortalUsuario_invitacionTokenHash_key"
     ON "CustodiaPortalUsuario"("invitacionTokenHash") WHERE "invitacionTokenHash" IS NOT NULL`,
  `DO $$ BEGIN
    ALTER TABLE "CustodiaPortalUsuario" ADD CONSTRAINT "CustodiaPortalUsuario_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  // Si el cliente se borra del Directorio, sus accesos se van con él.
  `DO $$ BEGIN
    ALTER TABLE "CustodiaPortalUsuario" ADD CONSTRAINT "CustodiaPortalUsuario_salesClientId_fkey"
      FOREIGN KEY ("salesClientId") REFERENCES "SalesClient"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,

  `CREATE TABLE IF NOT EXISTS "CustodiaPortalSesion" (
    "id" SERIAL NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "usuarioId" INTEGER NOT NULL,
    "companyId" INTEGER NOT NULL,
    "creadaEn" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "vence" TIMESTAMPTZ NOT NULL,
    "ultimoUsoEn" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "revocada" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "CustodiaPortalSesion_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CustodiaPortalSesion_tokenHash_key" ON "CustodiaPortalSesion"("tokenHash")`,
  `CREATE INDEX IF NOT EXISTS "CustodiaPortalSesion_usuarioId_idx" ON "CustodiaPortalSesion"("usuarioId")`,
  `DO $$ BEGIN
    ALTER TABLE "CustodiaPortalSesion" ADD CONSTRAINT "CustodiaPortalSesion_usuarioId_fkey"
      FOREIGN KEY ("usuarioId") REFERENCES "CustodiaPortalUsuario"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
];
