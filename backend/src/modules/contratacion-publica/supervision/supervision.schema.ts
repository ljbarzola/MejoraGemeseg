/**
 * Tablas del cronograma de supervisión (2026-11-10). El despliegue no corre migraciones: SupervisionModule
 * ejecuta este SQL al arrancar (mismo mecanismo que ausencias.schema.ts). Son tablas nuevas que solo lee
 * este código. Mismo SQL que prisma/migrations/20261110_cp_supervision/migration.sql (solo referencia).
 *
 * - Cronograma: un rango de fechas de un contrato (como un horario) con sus puntos de servicio.
 * - Punto: un puesto del contrato con su supervisor asignado, su jornada y los días en que se planea visitar.
 * - Visita: lo que el supervisor registró (independiente del cronograma: se cruza por puesto y día).
 */
export const CP_SUPERVISION_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "CPSupervisionCronograma" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "contratoId" INTEGER NOT NULL,
    "fechaInicio" DATE NOT NULL,
    "fechaFin" DATE NOT NULL,
    "creadoPorId" INTEGER NOT NULL,
    "creadoPorNombre" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CPSupervisionCronograma_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "CPSupervisionCronograma_companyId_contratoId_idx" ON "CPSupervisionCronograma"("companyId", "contratoId")`,
  `CREATE TABLE IF NOT EXISTS "CPSupervisionPunto" (
    "id" SERIAL NOT NULL,
    "cronogramaId" INTEGER NOT NULL,
    "puestoId" INTEGER NOT NULL,
    "puestoNombre" TEXT NOT NULL,
    "supervisorUserId" INTEGER,
    "supervisorNombre" TEXT,
    "jornada" TEXT NOT NULL DEFAULT 'DIURNA/NOCTURNA',
    "orden" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "CPSupervisionPunto_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CPSupervisionPunto_cronogramaId_fkey" FOREIGN KEY ("cronogramaId")
      REFERENCES "CPSupervisionCronograma"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CPSupervisionPunto_cronogramaId_puestoId_key" ON "CPSupervisionPunto"("cronogramaId", "puestoId")`,
  `CREATE INDEX IF NOT EXISTS "CPSupervisionPunto_supervisorUserId_idx" ON "CPSupervisionPunto"("supervisorUserId")`,
  `CREATE TABLE IF NOT EXISTS "CPSupervisionPlanDia" (
    "puntoId" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    CONSTRAINT "CPSupervisionPlanDia_pkey" PRIMARY KEY ("puntoId", "fecha"),
    CONSTRAINT "CPSupervisionPlanDia_puntoId_fkey" FOREIGN KEY ("puntoId")
      REFERENCES "CPSupervisionPunto"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS "CPSupervisionVisita" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "contratoId" INTEGER NOT NULL,
    "puestoId" INTEGER NOT NULL,
    "puestoNombre" TEXT NOT NULL,
    "fecha" DATE NOT NULL,
    "hora" TEXT NOT NULL,
    "supervisorUserId" INTEGER NOT NULL,
    "supervisorNombre" TEXT NOT NULL,
    "guardiaPresente" TEXT NOT NULL,
    "observacion" TEXT,
    "fotoKey" TEXT,
    "fotoNombre" TEXT,
    "fotoTipo" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CPSupervisionVisita_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "CPSupervisionVisita_companyId_puestoId_fecha_idx" ON "CPSupervisionVisita"("companyId", "puestoId", "fecha")`,
  `CREATE INDEX IF NOT EXISTS "CPSupervisionVisita_supervisorUserId_fecha_idx" ON "CPSupervisionVisita"("supervisorUserId", "fecha")`,
  // ── Supervisores del padrón, puestos fijos, ubicación y camioneta (2026-12-15). Todo nuevo y aditivo; sin modelo Prisma. ──
  // Quién supervisa: personas del padrón (OpGuardia) con cargo «Supervisor». Aquí solo se guarda lo que la ficha no tiene:
  // zona y enlace opcional a su usuario de la app (necesario para registrar visitas).
  `CREATE TABLE IF NOT EXISTS "CPSupervisorPerfil" (
    "opGuardiaId" INTEGER NOT NULL,
    "companyId" INTEGER NOT NULL,
    "provincia" TEXT,
    "ciudad" TEXT,
    "userId" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CPSupervisorPerfil_pkey" PRIMARY KEY ("opGuardiaId")
  )`,
  `CREATE INDEX IF NOT EXISTS "CPSupervisorPerfil_company_idx" ON "CPSupervisorPerfil"("companyId")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CPSupervisorPerfil_company_user_key" ON "CPSupervisorPerfil"("companyId", "userId") WHERE "userId" IS NOT NULL`,
  // Asignación fija: qué puestos atiende cada supervisor. Un puesto tiene 1 o 2, iguales (`rol` quedó sin uso desde 2026-12-28).
  `CREATE TABLE IF NOT EXISTS "CPSupervisorPuesto" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "puestoId" INTEGER NOT NULL,
    "opGuardiaId" INTEGER NOT NULL,
    "rol" TEXT NOT NULL DEFAULT 'TITULAR',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CPSupervisorPuesto_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CPSupervisorPuesto_puesto_guardia_key" ON "CPSupervisorPuesto"("puestoId", "opGuardiaId")`,
  // Nombre que trae el Excel de CP y que no corresponde a nadie conocido: se guarda tal cual hasta que alguien elija a la persona.
  `CREATE TABLE IF NOT EXISTS "CPSupervisorPuestoTexto" (
    "companyId" INTEGER NOT NULL,
    "puestoId" INTEGER NOT NULL,
    "nombre" TEXT NOT NULL,
    CONSTRAINT "CPSupervisorPuestoTexto_pkey" PRIMARY KEY ("puestoId", "nombre")
  )`,
  // Se quita la regla vieja de «un solo titular»: con ella no se podían guardar dos supervisores.
  `DROP INDEX IF EXISTS "CPSupervisorPuesto_un_titular_key"`,
  `CREATE INDEX IF NOT EXISTS "CPSupervisorPuesto_company_idx" ON "CPSupervisorPuesto"("companyId", "opGuardiaId")`,
  // Del punto de un cronograma: qué persona del padrón lo supervisa (el usuario y el nombre siguen guardándose aparte).
  `ALTER TABLE "CPSupervisionPunto" ADD COLUMN IF NOT EXISTS "supervisorGuardiaId" INTEGER`,
  // Ajustes por empresa: radio para decir «dentro del puesto», días sin visita que avisan y si se avisa.
  `CREATE TABLE IF NOT EXISTS "CPSupervisionConfig" (
    "companyId" INTEGER NOT NULL,
    "radioM" INTEGER NOT NULL DEFAULT 150,
    "diasSinVisita" INTEGER NOT NULL DEFAULT 3,
    "avisosActivos" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CPSupervisionConfig_pkey" PRIMARY KEY ("companyId")
  )`,
  // Dónde queda cada puesto (para comparar con el GPS de la visita). Opcional.
  `CREATE TABLE IF NOT EXISTS "CPSupervisionPuestoUbicacion" (
    "puestoId" INTEGER NOT NULL,
    "companyId" INTEGER NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CPSupervisionPuestoUbicacion_pkey" PRIMARY KEY ("puestoId")
  )`,
  // GPS de una visita, tomado solo al tocar «Registrar visita» (sin rastreo). estado: DENTRO | FUERA | SIN_REFERENCIA | SIN_UBICACION.
  `CREATE TABLE IF NOT EXISTS "CPSupervisionVisitaGeo" (
    "visitaId" INTEGER NOT NULL,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "precisionM" DOUBLE PRECISION,
    "estado" TEXT NOT NULL,
    "distanciaM" INTEGER,
    "radioM" INTEGER,
    CONSTRAINT "CPSupervisionVisitaGeo_pkey" PRIMARY KEY ("visitaId")
  )`,
  // Camioneta del supervisor: salida y llegada con kilometraje, foto, hora y GPS de ese momento. Operaciones puede marcar «uso indebido».
  `CREATE TABLE IF NOT EXISTS "CPSupervisionRecorrido" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "supervisorUserId" INTEGER NOT NULL,
    "supervisorNombre" TEXT NOT NULL,
    "vehiculo" TEXT,
    "fecha" DATE NOT NULL,
    "salidaHora" TEXT NOT NULL,
    "salidaKm" INTEGER NOT NULL,
    "salidaLat" DOUBLE PRECISION,
    "salidaLng" DOUBLE PRECISION,
    "salidaFotoKey" TEXT,
    "salidaFotoTipo" TEXT,
    "llegadaFecha" DATE,
    "llegadaHora" TEXT,
    "llegadaKm" INTEGER,
    "llegadaLat" DOUBLE PRECISION,
    "llegadaLng" DOUBLE PRECISION,
    "llegadaFotoKey" TEXT,
    "llegadaFotoTipo" TEXT,
    "usoIndebido" BOOLEAN NOT NULL DEFAULT false,
    "usoIndebidoNota" TEXT,
    "usoIndebidoPor" TEXT,
    "usoIndebidoEn" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CPSupervisionRecorrido_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "CPSupervisionRecorrido_company_fecha_idx" ON "CPSupervisionRecorrido"("companyId", "fecha")`,
  `CREATE INDEX IF NOT EXISTS "CPSupervisionRecorrido_user_idx" ON "CPSupervisionRecorrido"("supervisorUserId", "fecha")`,
];
