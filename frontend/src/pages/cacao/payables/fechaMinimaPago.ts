/**
 * Fecha más temprana en que se puede registrar un pago de una cuenta por pagar: la de su liquidación
 * (o, si no tuviera liquidación, la de la cuenta). Devuelve el día en `AAAA-MM-DD` y de dónde sale.
 * El servidor aplica la misma regla.
 */
export function fechaMinimaPago(cuenta: any): { iso: string; de: string } | null {
  const liq = cuenta?.settlement?.date;
  if (liq) return { iso: String(liq).slice(0, 10), de: 'liquidación' };
  const cta = cuenta?.createdAt;
  if (cta) return { iso: new Date(new Date(cta).getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10), de: 'cuenta por pagar' };
  return null;
}

/** «No puede ser antes del 21/01/2027 (fecha de la liquidación)». */
export function textoFechaMinima(min: { iso: string; de: string }): string {
  return `No puede ser antes del ${min.iso.split('-').reverse().join('/')} (fecha de la ${min.de})`;
}
