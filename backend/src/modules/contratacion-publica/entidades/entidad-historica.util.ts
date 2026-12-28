import { PrismaService } from '../../../prisma/prisma.service';

/**
 * Entidades «solo históricas» (2026-12-28, Leidy): tienen órdenes y TODAS están finalizadas (p. ej. las cargadas para que cuadren las
 * cifras de meses pasados). Salen como «Inactiva» y no deben estorbar: selectores, contadores, RRHH y avisos las dejan fuera por defecto.
 * Una entidad sin ninguna orden (recién creada) NO es histórica: hay que poder elegirla para su primer contrato. Con una orden nueva
 * deja de serlo sola. No tiene que ver con «archivada», que además la saca de las cifras.
 */
export async function idsSoloHistoricas(prisma: PrismaService, companyId: number): Promise<Set<number>> {
  const contratos = await prisma.cPContrato.findMany({ where: { companyId }, select: { entidadId: true, estado: true } });
  const abiertas = new Set(contratos.filter((c) => c.estado !== 'FINALIZADO').map((c) => c.entidadId));
  return new Set(contratos.filter((c) => !abiertas.has(c.entidadId)).map((c) => c.entidadId));
}
