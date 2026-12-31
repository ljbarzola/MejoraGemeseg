/**
 * Tablas de la Central de monitoreo de alarmas (etapa 1). Se crean al arrancar (el despliegue no corre migraciones),
 * son todas NUEVAS y sin modelo de Prisma: se leen y escriben con SQL. Todo se aísla por `companyId`.
 * El historial de un evento no se edita ni se borra: lo impide además un disparador de la base.
 */
export const CENTRAL_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "CentralConfig" (
    "companyId" INTEGER NOT NULL,
    "minutosDemorado" INTEGER NOT NULL DEFAULT 10,
    "minutosAvisoSupervisor" INTEGER NOT NULL DEFAULT 5,
    CONSTRAINT "CentralConfig_pkey" PRIMARY KEY ("companyId")
  )`,
  `CREATE TABLE IF NOT EXISTS "CentralSupervisor" (
    "companyId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    CONSTRAINT "CentralSupervisor_pkey" PRIMARY KEY ("companyId", "userId")
  )`,
  // prioridad: 1 urgente, 2 alta, 3 media, 4 baja. funcion: NORMAL | APERTURA | CIERRE | PRUEBA.
  `CREATE TABLE IF NOT EXISTS "CentralCodigo" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "funcion" TEXT NOT NULL DEFAULT 'NORMAL',
    "prioridad" INTEGER NOT NULL DEFAULT 3,
    "suena" BOOLEAN NOT NULL DEFAULT false,
    "requiereAtencion" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "CentralCodigo_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CentralCodigo_company_codigo_key" ON "CentralCodigo"("companyId", upper("codigo"))`,
  // tipo: RESOLUCION | CATEGORIA | RESULTADO_LLAMADA.
  `CREATE TABLE IF NOT EXISTS "CentralCatalogo" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "CentralCatalogo_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CentralCatalogo_company_tipo_nombre_key" ON "CentralCatalogo"("companyId", "tipo", lower("nombre"))`,
  // zonas, contactos (el orden del arreglo es el orden de llamada) y usuarios del panel van como JSON.
  `CREATE TABLE IF NOT EXISTS "CentralCuenta" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "numero" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "direccion" TEXT,
    "lat" DOUBLE PRECISION,
    "lng" DOUBLE PRECISION,
    "palabraClave" TEXT,
    "notas" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'ACTIVA',
    "horaApertura" TEXT,
    "horaCierre" TEXT,
    "dias" JSONB NOT NULL DEFAULT '[1,2,3,4,5]',
    "toleranciaMin" INTEGER NOT NULL DEFAULT 15,
    "pruebaCadaHoras" INTEGER,
    "zonas" JSONB NOT NULL DEFAULT '[]',
    "contactos" JSONB NOT NULL DEFAULT '[]',
    "usuariosPanel" JSONB NOT NULL DEFAULT '[]',
    "salesClientId" INTEGER,
    "creadoEn" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "actualizadoEn" TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT "CentralCuenta_pkey" PRIMARY KEY ("id")
  )`,
  // Paneles, cámaras, GPS… de la cuenta (sin usuarios ni contraseñas de los equipos).
  `ALTER TABLE "CentralCuenta" ADD COLUMN IF NOT EXISTS "equipos" JSONB NOT NULL DEFAULT '[]'`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CentralCuenta_company_numero_key" ON "CentralCuenta"("companyId", upper("numero"))`,
  // Señal en crudo. (companyId, origen, idExterno) es la clave de idempotencia.
  `CREATE TABLE IF NOT EXISTS "CentralSenal" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "origen" TEXT NOT NULL,
    "idExterno" TEXT NOT NULL,
    "cuentaNumero" TEXT NOT NULL,
    "cuentaId" INTEGER,
    "codigo" TEXT NOT NULL,
    "zona" TEXT,
    "ocurridaEn" TIMESTAMPTZ NOT NULL,
    "recibidaEn" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "eventoId" INTEGER,
    CONSTRAINT "CentralSenal_pkey" PRIMARY KEY ("id")
  )`,
  // Si la cuenta estaba de baja CUANDO llegó la señal (el estado de la cuenta puede cambiar después).
  `ALTER TABLE "CentralSenal" ADD COLUMN IF NOT EXISTS "cuentaDeBaja" BOOLEAN NOT NULL DEFAULT false`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CentralSenal_idempotencia_key" ON "CentralSenal"("companyId", "origen", "idExterno")`,
  `CREATE INDEX IF NOT EXISTS "CentralSenal_cuenta_idx" ON "CentralSenal"("companyId", "cuentaId", "ocurridaEn")`,
  // estado: PENDIENTE | EN_ATENCION | EN_ESPERA | CERRADO. motivo: CODIGO | CODIGO_DESCONOCIDO | CUENTA_DESCONOCIDA | HORARIO | PRUEBA.
  `CREATE TABLE IF NOT EXISTS "CentralEvento" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "senalId" INTEGER,
    "cuentaId" INTEGER,
    "cuentaNumero" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "zona" TEXT,
    "zonaNombre" TEXT,
    "prioridad" INTEGER NOT NULL,
    "suena" BOOLEAN NOT NULL DEFAULT false,
    "motivo" TEXT NOT NULL,
    "cuentaEnPrueba" BOOLEAN NOT NULL DEFAULT false,
    "claveAutomatica" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'PENDIENTE',
    "operadorId" INTEGER,
    "operadorNombre" TEXT,
    "ocurridoEn" TIMESTAMPTZ NOT NULL,
    "creadoEn" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "pendienteDesde" TIMESTAMPTZ NOT NULL DEFAULT now(),
    "tomadoEn" TIMESTAMPTZ,
    "cerradoEn" TIMESTAMPTZ,
    "cerradoPorId" INTEGER,
    "cerradoPorNombre" TEXT,
    "resolucion" TEXT,
    "categorizacion" TEXT,
    "observacion" TEXT,
    "avisoSupervisorEn" TIMESTAMPTZ,
    CONSTRAINT "CentralEvento_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CentralEvento_clave_key" ON "CentralEvento"("companyId", "claveAutomatica") WHERE "claveAutomatica" IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS "CentralEvento_abiertos_idx" ON "CentralEvento"("companyId") WHERE "estado" <> 'CERRADO'`,
  `CREATE INDEX IF NOT EXISTS "CentralEvento_company_creado_idx" ON "CentralEvento"("companyId", "creadoEn")`,
  `CREATE TABLE IF NOT EXISTS "CentralHistorial" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "eventoId" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "usuarioId" INTEGER,
    "usuarioNombre" TEXT NOT NULL,
    "detalle" TEXT NOT NULL,
    "creadoEn" TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT "CentralHistorial_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "CentralHistorial_evento_idx" ON "CentralHistorial"("eventoId", "id")`,
  // Solo el script de datos de ejemplo (para borrar SUS registros) activa `central.permitir_borrado`.
  `CREATE OR REPLACE FUNCTION central_historial_inmutable() RETURNS trigger AS $$
    BEGIN
      IF TG_OP = 'DELETE' AND current_setting('central.permitir_borrado', true) = 'on' THEN
        RETURN OLD;
      END IF;
      RAISE EXCEPTION 'El historial de la Central no se edita ni se borra';
    END;
  $$ LANGUAGE plpgsql`,
  `DO $$ BEGIN
    CREATE TRIGGER "CentralHistorial_inmutable" BEFORE UPDATE OR DELETE ON "CentralHistorial"
      FOR EACH ROW EXECUTE FUNCTION central_historial_inmutable();
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
  // Hasta cuándo queda «En prueba» (sin sirena). NULL = sin fecha de fin (las que ya estaban en prueba).
  `ALTER TABLE "CentralCuenta" ADD COLUMN IF NOT EXISTS "pruebaHasta" TIMESTAMPTZ`,
  // Bitácora de la cuenta: quién cambió qué. usuarioId NULL = lo hizo el sistema. No se edita ni se borra.
  `CREATE TABLE IF NOT EXISTS "CentralCuentaBitacora" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "cuentaId" INTEGER NOT NULL,
    "usuarioId" INTEGER,
    "usuarioNombre" TEXT NOT NULL,
    "detalle" TEXT NOT NULL,
    "creadoEn" TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT "CentralCuentaBitacora_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "CentralCuentaBitacora_cuenta_idx" ON "CentralCuentaBitacora"("companyId", "cuentaId", "id")`,
  `DO $$ BEGIN
    CREATE TRIGGER "CentralCuentaBitacora_inmutable" BEFORE UPDATE OR DELETE ON "CentralCuentaBitacora"
      FOR EACH ROW EXECUTE FUNCTION central_historial_inmutable();
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
];
