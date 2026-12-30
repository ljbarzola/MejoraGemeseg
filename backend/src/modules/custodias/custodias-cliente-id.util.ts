import { PrismaService } from '../../prisma/prisma.service';

export const SIN_IDENTIFICACION = 'RUC: no registrado';

/** Cómo se imprime la identificación del cliente en la guía y en el reporte de trazabilidad. */
export function lineaIdentificacion(ruc?: string | null, tipo?: string | null): string {
  const numero = (ruc ?? '').trim();
  if (!numero) return SIN_IDENTIFICACION;
  if (tipo === 'PASAPORTE' || tipo === 'EXTERIOR') return `Identificación: ${numero}`;
  if (tipo === 'CEDULA' || /^\d{10}$/.test(numero)) return `Cédula: ${numero}`;
  return `RUC: ${numero}`;
}

/**
 * RUC o cédula del cliente de un viaje, tomado del Directorio (siempre de la misma empresa). Un viaje antiguo que solo
 * tiene el nombre escrito (sin cliente enlazado) lo toma del cliente con ese nombre exacto, y solo si no hay duda: si
 * hay dos identificaciones distintas con el mismo nombre, se imprime «no registrado» antes que una equivocada.
 */
export async function identificacionDelCliente(
  prisma: PrismaService,
  companyId: number,
  viaje: { clienteId?: number | null; cliente?: string | null },
): Promise<string> {
  const select = { ruc: true, tipoIdentificacion: true } as const;
  if (viaje.clienteId) {
    const c = await prisma.salesClient.findFirst({ where: { id: viaje.clienteId, companyId }, select });
    return lineaIdentificacion(c?.ruc, c?.tipoIdentificacion);
  }
  const nombre = (viaje.cliente ?? '').trim();
  if (!nombre) return SIN_IDENTIFICACION;
  const iguales = await prisma.salesClient.findMany({
    where: { companyId, name: { equals: nombre, mode: 'insensitive' } },
    select,
  });
  const conNumero = iguales.filter((c) => (c.ruc ?? '').trim());
  if (new Set(conNumero.map((c) => c.ruc!.trim())).size !== 1) return SIN_IDENTIFICACION;
  return lineaIdentificacion(conNumero[0].ruc, conNumero[0].tipoIdentificacion);
}
