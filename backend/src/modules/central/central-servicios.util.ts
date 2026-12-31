import type { PrismaService } from '../../prisma/prisma.service';
import { calcularEstadoContrato } from '../ventas/agreement-status.util';

export interface ContratoDeCliente {
  id: number;
  titulo: string | null;
  estado: string;
  hasta: Date | null;
  servicios: string[];
}

/**
 * Servicios contratados de cada cliente del Directorio, leídos de Ventas → Contratos (nunca se copian a la Central).
 * Solo contratos de servicio sin cancelar ni renovar, y sin valores en dinero: los ve el operador.
 */
export async function contratosDeClientes(
  prisma: PrismaService,
  companyId: number,
  clienteIds: number[],
) {
  const porCliente = new Map<number, ContratoDeCliente[]>();
  if (clienteIds.length === 0) return porCliente;
  const filas = await prisma.salesAgreement.findMany({
    where: {
      companyId,
      salesClientId: { in: [...new Set(clienteIds)] },
      status: 'ACTIVO',
      kind: { not: 'PRODUCTO' },
    },
    select: {
      id: true,
      salesClientId: true,
      title: true,
      status: true,
      kind: true,
      startDate: true,
      endDate: true,
      services: { select: { service: { select: { name: true } } } },
    },
    orderBy: { startDate: 'desc' },
  });
  for (const a of filas) {
    const lista = porCliente.get(a.salesClientId) ?? [];
    lista.push({
      id: a.id,
      titulo: a.title,
      estado: calcularEstadoContrato(a),
      hasta: a.endDate,
      servicios: a.services
        .map((s) => s.service.name)
        .sort((x, y) => x.localeCompare(y, 'es')),
    });
    porCliente.set(a.salesClientId, lista);
  }
  return porCliente;
}
