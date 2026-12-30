/**
 * Un viaje facturado (factura no anulada) o con pagos al personal ya registrados no se deshace ni cambia en lo que mueve
 * dinero (2026-12-29): volver al inicio, anular, eliminar, tipo, cliente, personal y fechas de salida y llegada. Lo demás
 * (observaciones, guía, placa, direcciones) se sigue corrigiendo. El mismo texto se ve en la pantalla.
 */
export interface FacturaDeViaje {
  numero: string | null;
}

export function motivoBloqueo(factura: FacturaDeViaje | null | undefined, pagado: boolean): string | null {
  const nombre = factura?.numero ? `está facturado (Factura ${factura.numero})` : 'está en una factura en borrador';
  if (factura && pagado) {
    return `Este viaje ya ${nombre} y tiene pagos registrados. Para cambiarlo, primero deshaz esos pagos en «Pagos» y anula la factura en Contabilidad.`;
  }
  if (factura) {
    return factura.numero
      ? `Este viaje ya ${nombre}. Para cambiarlo, primero anula la factura en Contabilidad.`
      : `Este viaje ya ${nombre}. Para cambiarlo, primero quítalo de ese borrador en Contabilidad.`;
  }
  if (pagado) return 'Este viaje ya tiene pagos registrados en Contabilidad. Para cambiarlo, primero deshaz esos pagos en «Pagos».';
  return null;
}

/** Mismo minuto (o ambos vacíos): el formulario no manda segundos, así que no cuenta como cambio de fecha. */
export function mismoMinuto(a: Date | string | null | undefined, b: Date | string | null | undefined): boolean {
  const min = (d: Date | string | null | undefined) => (d ? Math.floor(new Date(d).getTime() / 60000) : null);
  return min(a) === min(b);
}
