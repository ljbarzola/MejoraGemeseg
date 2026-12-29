import type { PrismaService } from '../../prisma/prisma.service';

/** «Estancada» = abierta y con este número de días o más en la misma etapa. */
export const DIAS_ESTANCADO = 7;

// Ecuador no cambia de hora en el año: su día es el instante menos 5 horas.
const diaDe = (d: Date) => new Date(d.getTime() - 5 * 3_600_000).toISOString().slice(0, 10);

/**
 * Días que cada oportunidad ABIERTA lleva en su etapa actual (las cerradas no salen en el mapa). Cuenta desde su último
 * cambio de etapa; sin historial (se guarda desde el 30/09/2026), desde que llegó. La usan la lista de Oportunidades y la
 * tarjeta «Estancados» del Dashboard, para que ambas cuenten igual.
 */
export async function diasEnEtapa(
  prisma: PrismaService,
  companyId: number,
  oportunidades: { id: number; receivedAt: Date; closedAt: Date | null }[],
  hoy: string,
): Promise<Map<number, number>> {
  const abiertas = oportunidades.filter((o) => o.closedAt === null);
  if (abiertas.length === 0) return new Map();
  const cambios = await prisma.salesOpportunityStageChange.findMany({
    where: { companyId, opportunityId: { in: abiertas.map((o) => o.id) } },
    orderBy: { createdAt: 'desc' },
    distinct: ['opportunityId'],
    select: { opportunityId: true, createdAt: true },
  });
  const desde = new Map(cambios.map((c) => [c.opportunityId, c.createdAt]));
  return new Map(
    abiertas.map((o) => [
      o.id,
      Math.max(0, Math.round((Date.parse(hoy) - Date.parse(diaDe(desde.get(o.id) ?? o.receivedAt))) / 86_400_000)),
    ]),
  );
}
