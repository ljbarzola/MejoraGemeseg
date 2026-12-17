import { Prisma } from '@prisma/client';

/** Etapa de Ventas en la que un cliente ya es cliente (no un posible cliente). */
export const ETAPA_CLIENTE_ACEPTADO = 'ACEPTADO';

/**
 * Qué clientes del Directorio se pueden elegir al facturar o cobrar (decisión de la dueña, 2026-12-17). No salen los posibles
 * clientes (Recibido, Rechazado, etc.). Sí salen:
 *  - los de etapa ACEPTADO;
 *  - los creados «solo datos», sin etapa (status null), que son los que crean Operaciones y Custodias en el Directorio;
 *  - los que ya tienen un contrato (SalesContract.salesClientId), aunque estén en otra etapa;
 *  - los de \`conHistorial\`: ids con custodias o con facturas ya emitidas (no se pierde a quien ya se le facturó).
 */
export function clientesFacturablesWhere(conHistorial: number[]): Prisma.SalesClientWhereInput {
  return {
    OR: [
      { status: ETAPA_CLIENTE_ACEPTADO },
      { status: null },
      { contracts: { some: {} } },
      ...(conHistorial.length ? [{ id: { in: conHistorial } }] : []),
    ],
  };
}
