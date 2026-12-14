// Historial de puestos por persona (2026-12-14): cada vez que alguien entra a un puesto o sale de él (desde la ficha de RRHH,
// la ficha de Operaciones, «Editar / asignar guardias» o la importación de contratos) queda una fila con entidad, contrato, puesto,
// desde y hasta (hasta = null mientras siga). Es aparte de la fecha de ingreso a la empresa. Tabla NUEVA, solo SQL (sin modelo
// Prisma); guarda también el nombre de la entidad, del contrato y del puesto de ese momento, para que el historial se lea
// aunque después se renombren o se eliminen. El despliegue no corre migraciones: se crea al arrancar (ver user-phone.schema.ts).
// La carga inicial de las asignaciones que ya existían está en `PERSONA_PUESTO_HISTORIAL_CARGA_INICIAL` (idempotente).
export const PERSONA_PUESTO_HISTORIAL_DDL = [
  `CREATE TABLE IF NOT EXISTS "PersonaPuestoHistorial" (
    "id" SERIAL PRIMARY KEY,
    "companyId" INTEGER NOT NULL,
    "clave" TEXT NOT NULL,
    "opGuardiaId" INTEGER,
    "puestoId" INTEGER,
    "contratoId" INTEGER,
    "entidadId" INTEGER,
    "entidad" TEXT NOT NULL DEFAULT '',
    "contrato" TEXT NOT NULL DEFAULT '',
    "puesto" TEXT NOT NULL DEFAULT '',
    "desde" DATE NOT NULL,
    "hasta" DATE,
    "desdeAproximado" BOOLEAN NOT NULL DEFAULT false,
    "origen" TEXT NOT NULL,
    "creadoPor" INTEGER,
    "origenCierre" TEXT,
    "cerradoPor" INTEGER,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  // Los puestos pasados que ya no existen en el sistema se anotan a mano (origen MANUAL): sin id de puesto, con el texto libre.
  `ALTER TABLE "PersonaPuestoHistorial" ALTER COLUMN "puestoId" DROP NOT NULL`,
  `CREATE INDEX IF NOT EXISTS "PersonaPuestoHistorial_company_clave_idx" ON "PersonaPuestoHistorial"("companyId", "clave")`,
  `CREATE INDEX IF NOT EXISTS "PersonaPuestoHistorial_puesto_idx" ON "PersonaPuestoHistorial"("puestoId")`,
  `CREATE INDEX IF NOT EXISTS "PersonaPuestoHistorial_opGuardia_idx" ON "PersonaPuestoHistorial"("opGuardiaId")`,
];

/**
 * Una fila abierta por cada asignación que ya existe (CPPuestoGuardia) y todavía no tiene su fila abierta en el historial.
 * «Desde» = el día más antiguo de CPHorarioCelda de esa clave en ese puesto; sin celdas, el día en que se creó la asignación.
 * Siempre queda marcada como aproximada. Idempotente: no repite lo que ya está. Se ejecuta al arrancar, después de que exista
 * el listado de personas (OpGuardia), de ahí el id de la persona.
 */
export const PERSONA_PUESTO_HISTORIAL_CARGA_INICIAL = `
  INSERT INTO "PersonaPuestoHistorial"
    ("companyId", "clave", "opGuardiaId", "puestoId", "contratoId", "entidadId", "entidad", "contrato", "puesto", "desde", "desdeAproximado", "origen")
  SELECT ps."companyId", pg."cedula",
         (SELECT g."id" FROM "OpGuardia" g WHERE g."companyId" = ps."companyId" AND (g."claveRrhh" = pg."cedula" OR g."cedula" = pg."cedula") ORDER BY g."id" LIMIT 1),
         ps."id", ps."contratoId", c."entidadId", e."nombre", c."numero", ps."nombre",
         COALESCE((SELECT min(cel."fecha")::date FROM "CPHorarioCelda" cel WHERE cel."puestoId" = pg."puestoId" AND cel."cedula" = pg."cedula"), pg."createdAt"::date),
         true, 'CARGA_INICIAL'
    FROM "CPPuestoGuardia" pg
    JOIN "CPPuestoServicio" ps ON ps."id" = pg."puestoId"
    JOIN "CPContrato" c ON c."id" = ps."contratoId"
    JOIN "CPEntidadPublica" e ON e."id" = c."entidadId"
   WHERE NOT EXISTS (
     SELECT 1 FROM "PersonaPuestoHistorial" h
      WHERE h."companyId" = ps."companyId" AND h."clave" = pg."cedula" AND h."puestoId" = pg."puestoId" AND h."hasta" IS NULL)
`;
