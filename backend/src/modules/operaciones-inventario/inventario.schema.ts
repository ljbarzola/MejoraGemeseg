/**
 * Tablas del inventario de Operaciones (uniformes, implementos, municiones y armas).
 *
 * Mismo mecanismo que bitacoras.schema.ts: el despliegue no corre migraciones, así que
 * OperacionesInventarioModule lo ejecuta al arrancar. Es el MISMO SQL de
 * prisma/migrations/20261106_operaciones_inventario/migration.sql. Cada sentencia es
 * idempotente y va en su propia llamada. Todas las tablas son nuevas: nada previo las lee.
 */
export const INVENTARIO_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "InvArticulo" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "variante" TEXT NOT NULL DEFAULT '',
    "unidad" TEXT NOT NULL DEFAULT 'unidad',
    "stockMinimo" INTEGER NOT NULL DEFAULT 0,
    "stockMaximo" INTEGER,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InvArticulo_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "InvArticulo_companyId_tipo_nombre_variante_key" ON "InvArticulo"("companyId", "tipo", "nombre", "variante")`,
  `CREATE INDEX IF NOT EXISTS "InvArticulo_companyId_tipo_idx" ON "InvArticulo"("companyId", "tipo")`,

  `CREATE TABLE IF NOT EXISTS "InvMovimiento" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "articuloId" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "cantidad" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "puestoId" INTEGER,
    "puestoNombre" TEXT,
    "guardiaCedula" TEXT,
    "guardiaNombre" TEXT,
    "estadoDevuelto" TEXT,
    "motivo" TEXT,
    "documento" TEXT,
    "porId" INTEGER NOT NULL,
    "porNombre" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InvMovimiento_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "InvMovimiento_articuloId_fkey" FOREIGN KEY ("articuloId") REFERENCES "InvArticulo"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS "InvMovimiento_companyId_fecha_idx" ON "InvMovimiento"("companyId", "fecha")`,
  `CREATE INDEX IF NOT EXISTS "InvMovimiento_articuloId_idx" ON "InvMovimiento"("articuloId")`,

  `CREATE TABLE IF NOT EXISTS "InvArma" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "serie" TEXT NOT NULL,
    "clase" TEXT NOT NULL DEFAULT 'PISTOLA',
    "marca" TEXT,
    "modelo" TEXT,
    "calibre" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'DISPONIBLE',
    "puestoId" INTEGER,
    "puestoNombre" TEXT,
    "guardiaCedula" TEXT,
    "guardiaNombre" TEXT,
    "asignadaAt" TIMESTAMP(3),
    "permisoNumero" TEXT,
    "permisoVence" DATE,
    "notas" TEXT,
    "categoria" TEXT,
    "municiones" INTEGER,
    "ciudad" TEXT,
    "uso" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InvArma_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "InvArma_companyId_serie_key" ON "InvArma"("companyId", "serie")`,
  `CREATE INDEX IF NOT EXISTS "InvArma_companyId_estado_idx" ON "InvArma"("companyId", "estado")`,

  `CREATE TABLE IF NOT EXISTS "InvArmaEvento" (
    "id" SERIAL NOT NULL,
    "armaId" INTEGER NOT NULL,
    "tipo" TEXT NOT NULL,
    "detalle" TEXT,
    "puestoNombre" TEXT,
    "guardiaNombre" TEXT,
    "porNombre" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InvArmaEvento_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "InvArmaEvento_armaId_fkey" FOREIGN KEY ("armaId") REFERENCES "InvArma"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS "InvArmaEvento_armaId_idx" ON "InvArmaEvento"("armaId")`,

  // Mantenimientos de armas (2026-12-14): la revisión a fondo de cada arma. Sin modelo Prisma: se lee y
  // escribe con SQL. No cambia el estado del arma ni la vigencia del permiso.
  `CREATE TABLE IF NOT EXISTS "InvArmaMantenimiento" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "armaId" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "realizadoPor" TEXT NOT NULL,
    "observaciones" TEXT,
    "registradoPorId" INTEGER NOT NULL,
    "registradoPorNombre" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tipo" TEXT,
    "trabajos" TEXT[] NOT NULL DEFAULT '{}',
    "piezas" TEXT[] NOT NULL DEFAULT '{}',
    "resultado" TEXT,
    "costo" NUMERIC(12,2),
    CONSTRAINT "InvArmaMantenimiento_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "InvArmaMantenimiento_armaId_fkey" FOREIGN KEY ("armaId") REFERENCES "InvArma"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  // Qué se le hizo (tipo, trabajos, piezas cambiadas, resultado y costo): aditivas, por si la tabla ya existía.
  `ALTER TABLE "InvArmaMantenimiento" ADD COLUMN IF NOT EXISTS "tipo" TEXT`,
  `ALTER TABLE "InvArmaMantenimiento" ADD COLUMN IF NOT EXISTS "trabajos" TEXT[] NOT NULL DEFAULT '{}'`,
  `ALTER TABLE "InvArmaMantenimiento" ADD COLUMN IF NOT EXISTS "piezas" TEXT[] NOT NULL DEFAULT '{}'`,
  `ALTER TABLE "InvArmaMantenimiento" ADD COLUMN IF NOT EXISTS "resultado" TEXT`,
  `ALTER TABLE "InvArmaMantenimiento" ADD COLUMN IF NOT EXISTS "costo" NUMERIC(12,2)`,
  `CREATE INDEX IF NOT EXISTS "InvArmaMantenimiento_armaId_fecha_idx" ON "InvArmaMantenimiento"("armaId", "fecha")`,
  `CREATE INDEX IF NOT EXISTS "InvArmaMantenimiento_companyId_idx" ON "InvArmaMantenimiento"("companyId")`,

  // Fase 1 (2026-12-15) · Inspección del arma al recibirla de matriz y al asignarla (M-111). Tabla nueva, sin modelo Prisma:
  // `items` guarda cada punto revisado ([{clave, ok}]), `resultado` es APTA, APTA_OBSERVACIONES o NO_APTA. No cambia el estado del arma.
  `CREATE TABLE IF NOT EXISTS "InvArmaInspeccion" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "armaId" INTEGER NOT NULL,
    "momento" TEXT NOT NULL,
    "items" JSONB NOT NULL DEFAULT '[]',
    "resultado" TEXT NOT NULL,
    "observaciones" TEXT,
    "porId" INTEGER NOT NULL,
    "porNombre" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InvArmaInspeccion_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "InvArmaInspeccion_armaId_fkey" FOREIGN KEY ("armaId") REFERENCES "InvArma"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS "InvArmaInspeccion_armaId_idx" ON "InvArmaInspeccion"("armaId", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "InvArmaInspeccion_companyId_idx" ON "InvArmaInspeccion"("companyId")`,

  // Fase 1 · Caducidad de lo que vence, p. ej. los chalecos (M-112). Columnas NUEVAS y NULAS en tablas que ya existen: Prisma no las
  // conoce (no están en schema.prisma a propósito) y se leen/escriben con SQL. `vidaUtilMeses` (artículo): si lo tiene, el artículo
  // «caduca» y cada entrada vence a esos meses de su fecha, salvo que traiga su propia fecha. `vence` (movimiento de ENTRADA): caducidad
  // del lote que entra.
  `ALTER TABLE "InvArticulo" ADD COLUMN IF NOT EXISTS "vidaUtilMeses" INTEGER`,
  `ALTER TABLE "InvMovimiento" ADD COLUMN IF NOT EXISTS "vence" DATE`,

  // Ajustes del inventario por empresa: cada cuántos meses toca el mantenimiento de un arma (6 por defecto).
  `CREATE TABLE IF NOT EXISTS "InvConfig" (
    "companyId" INTEGER NOT NULL,
    "mantenimientoMeses" INTEGER NOT NULL DEFAULT 6,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InvConfig_pkey" PRIMARY KEY ("companyId")
  )`,

  // Inventario v2 (2026-12-15) · Columnas NUEVAS y NULAS (Prisma no las conoce; se leen y escriben con SQL):
  // `inspeccionMeses` = cada cuántos meses toca inspeccionar un arma (6 si no se cambió); en InvArma, el permiso de PORTE
  // (el de TENENCIA sigue en `permisoNumero`/`permisoVence`) y el origen del arma (compra, regreso de un puesto, reparación…).
  `ALTER TABLE "InvConfig" ADD COLUMN IF NOT EXISTS "inspeccionMeses" INTEGER`,
  `ALTER TABLE "InvArma" ADD COLUMN IF NOT EXISTS "permisoPorteNumero" TEXT`,
  `ALTER TABLE "InvArma" ADD COLUMN IF NOT EXISTS "permisoPorteVence" DATE`,
  `ALTER TABLE "InvArma" ADD COLUMN IF NOT EXISTS "origen" TEXT`,

  // «Dotación del contrato»: un solo listado, una fila por artículo que exige el contrato (arma, chaleco o municiones). La completan
  // Contratación Pública u Operaciones. `armaId` = el arma entregada en esa fila (única: una serie nunca está en dos filas).
  // `origen`: REQUISITO (la agregó una persona) o ENTREGA (nació de algo ya entregado y se quita si vuelve al rastrillo).
  `CREATE TABLE IF NOT EXISTS "InvDotacion" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "contratoId" INTEGER NOT NULL,
    "puestoId" INTEGER,
    "articulo" TEXT NOT NULL,
    "categoria" TEXT,
    "clase" TEXT,
    "armaId" INTEGER,
    "cantidad" INTEGER NOT NULL DEFAULT 1,
    "serie" TEXT,
    "marca" TEXT,
    "vence" DATE,
    "origen" TEXT NOT NULL DEFAULT 'REQUISITO',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InvDotacion_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "InvDotacion_armaId_fkey" FOREIGN KEY ("armaId") REFERENCES "InvArma"("id") ON DELETE SET NULL ON UPDATE CASCADE
  )`,
  `CREATE INDEX IF NOT EXISTS "InvDotacion_companyId_contratoId_idx" ON "InvDotacion"("companyId", "contratoId")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "InvDotacion_armaId_key" ON "InvDotacion"("armaId")`,
  // Lo anotado en la primera versión («requerido», solo llegó a bases locales) pasa al listado: N armas o chalecos = N filas sin serie;
  // municiones = una fila con su cantidad. Un solo bloque (todo o nada) que vacía la tabla vieja, así que repetirlo no duplica.
  `DO $$ BEGIN
    IF to_regclass('"InvRequerido"') IS NOT NULL THEN
      INSERT INTO "InvDotacion" ("companyId", "contratoId", "puestoId", "articulo", "categoria", "clase", "cantidad")
        SELECT r."companyId", r."contratoId", r."puestoId", r."tipo", r."categoria", r."clase", CASE WHEN r."tipo" = 'MUNICION' THEN r."cantidad" ELSE 1 END
          FROM "InvRequerido" r, generate_series(1, CASE WHEN r."tipo" = 'MUNICION' THEN 1 ELSE r."cantidad" END);
      DELETE FROM "InvRequerido";
    END IF;
  END $$`,
  // 2026-12-28 · Modelo del chaleco (se completa en la fila) e historial de lo que se anota o corrige en el listado.
  `ALTER TABLE "InvDotacion" ADD COLUMN IF NOT EXISTS "modelo" TEXT`,
  `CREATE TABLE IF NOT EXISTS "InvDotacionEvento" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "contratoId" INTEGER NOT NULL,
    "filaId" INTEGER,
    "tipo" TEXT NOT NULL,
    "puestoNombre" TEXT,
    "detalle" TEXT NOT NULL,
    "porNombre" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "InvDotacionEvento_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "InvDotacionEvento_companyId_contratoId_idx" ON "InvDotacionEvento"("companyId", "contratoId")`,
];
