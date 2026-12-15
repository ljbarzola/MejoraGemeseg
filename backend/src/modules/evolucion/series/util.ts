import type { Prisma } from '@prisma/client';
import type { CtxSerie } from '../evolucion.types';

/** Filas `{mes, valor}` de un SELECT agrupado por mes → mes → valor. */
export function aMapa(filas: { mes: string; valor: number | string | null }[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const f of filas) if (f.valor !== null && f.valor !== undefined && Number.isFinite(Number(f.valor))) m.set(f.mes, Number(f.valor));
  return m;
}

/** Marcas de tiempo (UTC, sin zona) que delimitan el primer día de `desde` y el siguiente al último de `hasta`, a las 00:00 de Ecuador. */
export function limitesTs(ctx: CtxSerie): { ini: string; fin: string } {
  const sig = new Date(`${ctx.hasta}T00:00:00.000Z`);
  sig.setUTCDate(sig.getUTCDate() + 1);
  return { ini: `${ctx.desde} 05:00:00`, fin: `${sig.toISOString().slice(0, 10)} 05:00:00` };
}

/** Colores de la app (los mismos del tablero de Contabilidad y Ventas). */
export const COLOR = {
  azul: '#2b6cb0',
  verde: '#2f855a',
  ambar: '#d97706',
  rojo: '#c53030',
  morado: '#6b46c1',
  gris: '#718096',
  turquesa: '#0f766e',
} as const;

export const clamp0 = (n: number) => (n < 0 ? 0 : n);

/**
 * Ejecuta una consulta con la compilación JIT de Postgres apagada solo para esa transacción. Las consultas con
 * subconsultas por fila (cartera, inventario, personal activo) disparan el JIT y pasan de ~30 ms a más de 1 s.
 */
export function sinJit<T>(prisma: CtxSerie['prisma'], consulta: (db: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL jit = off`;
    return consulta(tx);
  });
}
