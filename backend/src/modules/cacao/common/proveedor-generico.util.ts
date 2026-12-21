import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';

/** Nombre del proveedor genérico que recibe los tickets que llegan sin proveedor. */
export const NOMBRE_SIN_PROVEEDOR = 'Sin proveedor';

type Db = PrismaService | Prisma.TransactionClient;

/**
 * El proveedor «Sin proveedor» de la empresa (uno por empresa; se crea la primera vez que hace falta).
 * Un camión que llega a la báscula sin proveedor identificado se registra a su nombre y, antes de
 * liquidar, se le asigna el proveedor real. Es un proveedor de verdad en la base (así toda la lista de
 * recepciones, lotes y reportes sigue funcionando), marcado con `esGenerico` para que no se liquide,
 * no reciba anticipos y no aparezca en las listas para elegir.
 */
export async function proveedorSinProveedor(
  db: Db,
  companyId: number,
): Promise<{ id: number; name: string }> {
  const existente = await db.cacaoSupplier.findFirst({
    where: { companyId, esGenerico: true },
    select: { id: true, name: true },
    orderBy: { id: 'asc' },
  });
  if (existente) return existente;
  try {
    return await db.cacaoSupplier.create({
      data: { companyId, name: NOMBRE_SIN_PROVEEDOR, esGenerico: true },
      select: { id: true, name: true },
    });
  } catch (error) {
    // Dos tickets sin proveedor a la vez: el índice único deja crear uno solo; se toma el que ganó.
    if ((error as { code?: string } | null)?.code === 'P2002') {
      const ganador = await db.cacaoSupplier.findFirst({
        where: { companyId, esGenerico: true },
        select: { id: true, name: true },
      });
      if (ganador) return ganador;
    }
    throw error;
  }
}

export const MSG_ASIGNA_PROVEEDOR =
  'Este ticket está «Sin proveedor». Asígnale el proveedor real en Recepciones (menú de la fila → «Asignar proveedor») antes de liquidarlo';
