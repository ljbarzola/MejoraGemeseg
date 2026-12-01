/**
 * Propuestas del Agente Planificador de Visitas (2026-11-27). Tabla NUEVA: la crea el servidor al arrancar,
 * así que el despliegue no necesita migración y solo el código nuevo la lee. Sin FK a propósito (igual que
 * ClientVisit.opportunityId): el servidor valida cliente, oportunidad y visita.
 *
 * Una fila = una idea de visita para un vendedor en una semana. Estados: PENDIENTE (espera a la persona),
 * ACEPTADA (se creó la visita `visitId`), RECHAZADA (con `motivoRechazo`), VENCIDA (se generó otra semana
 * propuesta encima o pasó la semana sin decidir) y ELIMINADA (la persona deshizo una visita agendada).
 */
export const VENTAS_PLANIFICADOR_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "VentasPlanPropuesta" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "semanaInicio" DATE NOT NULL,
    "visitaDia" DATE NOT NULL,
    "salesClientId" INTEGER NOT NULL,
    "opportunityId" INTEGER,
    "clienteNombre" TEXT NOT NULL,
    "motivo" TEXT NOT NULL,
    "ofrecer" TEXT,
    "preguntar" TEXT,
    "locationName" TEXT,
    "locationAddress" TEXT,
    "locationLat" DOUBLE PRECISION,
    "locationLng" DOUBLE PRECISION,
    "locationCity" TEXT,
    "locationProvince" TEXT,
    "locationOsmId" TEXT,
    "origen" TEXT NOT NULL DEFAULT 'IA',
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "motivoRechazo" TEXT,
    "decididoPorId" INTEGER,
    "decididoAt" TIMESTAMP(3),
    "visitId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VentasPlanPropuesta_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "VentasPlanPropuesta_user_semana_idx" ON "VentasPlanPropuesta"("companyId", "userId", "semanaInicio")`,
  `CREATE INDEX IF NOT EXISTS "VentasPlanPropuesta_visitId_idx" ON "VentasPlanPropuesta"("visitId")`,
  // Prospección nueva (2026-11-30): una idea puede no tener cliente en el Directorio todavía. El nombre
  // verificado se guarda en `clienteNombre` y el lugar en las columnas de ubicación que ya existían.
  `ALTER TABLE "VentasPlanPropuesta" ALTER COLUMN "salesClientId" DROP NOT NULL`,
  `ALTER TABLE "VentasPlanPropuesta" ADD COLUMN IF NOT EXISTS "tipo" TEXT NOT NULL DEFAULT 'CLIENTE'`,
  `ALTER TABLE "VentasPlanPropuesta" ADD COLUMN IF NOT EXISTS "perfil" TEXT`,
  // Lo que la IA investigó en internet de un negocio nuevo (JSON: dirección, teléfono, web, detalle, fuente).
  `ALTER TABLE "VentasPlanPropuesta" ADD COLUMN IF NOT EXISTS "datosWeb" TEXT`,
];
