import { PrismaService } from '../../prisma/prisma.service';

/** Nombres de las empresas emisoras marcadas en el filtro (para títulos de Excel/PDF y avisos): «Gemeseg, Megamont». */
export async function nombresEmisores(prisma: Pick<PrismaService, '$queryRaw'>, companyId: number, ids: number[]): Promise<string[]> {
  if (!ids.length) return [];
  const filas = await prisma.$queryRaw<{ nombre: string }[]>`
    SELECT "nombre" FROM "ContabEmisor" WHERE "companyId" = ${companyId} AND "id" = ANY(${ids}::int[]) ORDER BY "esPrincipal" DESC, "orden", "id"`;
  return filas.map((f) => f.nombre);
}
