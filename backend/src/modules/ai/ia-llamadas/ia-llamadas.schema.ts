/**
 * Tablas de la «Oficina de agentes» (Sistemas / Gerencia).
 *
 * - "IaLlamada": una fila por cada llamada a la IA (Vertex), con quién la hizo, qué estaba haciendo,
 *   cuántos tokens gastó y si salió bien. Se borra lo de más de 30 días. El costo en dólares NO se
 *   guarda: se calcula al leer con los precios de ese momento.
 * - "IaPrecioModelo": precio por millón de tokens (y por imagen o video) de cada modelo. Empieza VACÍA
 *   a propósito: los precios los escribe Sistemas, la app no inventa ninguno.
 *
 * Mismo mecanismo que auth-throttle.schema.ts: el despliegue no corre migraciones, así que
 * IaLlamadasService las crea al arrancar. Sin claves foráneas y sin modelo en schema.prisma (se consultan
 * con SQL parametrizado), para no tocar el cliente de Prisma mientras hay otras ramas en curso.
 * Cada sentencia es idempotente y se manda una por llamada.
 */
export const IA_LLAMADAS_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "IaLlamada" (
    "id" SERIAL NOT NULL,
    "agenteClave" TEXT NOT NULL,
    "agenteNombre" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "accion" TEXT NOT NULL,
    "companyId" INTEGER,
    "userId" INTEGER,
    "userNombre" TEXT,
    "modelo" TEXT,
    "tokensEntrada" INTEGER,
    "tokensSalida" INTEGER,
    "unidades" INTEGER,
    "estado" TEXT NOT NULL DEFAULT 'EN_CURSO',
    "error" TEXT,
    "duracionMs" INTEGER,
    "inicio" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fin" TIMESTAMP(3),
    CONSTRAINT "IaLlamada_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "IaLlamada_companyId_inicio_idx" ON "IaLlamada"("companyId", "inicio")`,
  `CREATE INDEX IF NOT EXISTS "IaLlamada_agenteClave_inicio_idx" ON "IaLlamada"("agenteClave", "inicio")`,
  `CREATE INDEX IF NOT EXISTS "IaLlamada_estado_idx" ON "IaLlamada"("estado")`,
  `CREATE TABLE IF NOT EXISTS "IaPrecioModelo" (
    "modelo" TEXT NOT NULL,
    "entradaPorMillon" NUMERIC(12,6),
    "salidaPorMillon" NUMERIC(12,6),
    "porUnidad" NUMERIC(12,6),
    "actualizadoPor" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "IaPrecioModelo_pkey" PRIMARY KEY ("modelo")
  )`,
];
