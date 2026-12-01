/**
 * Clave de acceso del SRI: 49 dígitos que identifican de forma única un comprobante electrónico.
 *
 *   fecha ddmmaaaa (8) · tipo de comprobante (2) · RUC (13) · ambiente (1) · serie estab+punto (6)
 *   · secuencial (9) · código numérico (8) · tipo de emisión (1) · dígito verificador módulo 11 (1)
 */

export const TIPO_COMPROBANTE_FACTURA = '01';
export const TIPO_EMISION_NORMAL = '1';

/** Dígito verificador módulo 11 con pesos 2..7 de derecha a izquierda (11 → 0, 10 → 1). */
export function digitoModulo11(digitos: string): number {
  let suma = 0;
  let peso = 2;
  for (let i = digitos.length - 1; i >= 0; i--) {
    suma += Number(digitos[i]) * peso;
    peso = peso === 7 ? 2 : peso + 1;
  }
  const dv = 11 - (suma % 11);
  if (dv === 11) return 0;
  if (dv === 10) return 1;
  return dv;
}

export interface DatosClaveAcceso {
  /** Día de emisión 'YYYY-MM-DD'. */
  fechaEmision: string;
  tipoComprobante?: string;
  ruc: string;
  /** 1 = pruebas, 2 = producción. */
  ambiente: 1 | 2;
  establecimiento: string;
  puntoEmision: string;
  secuencial: number;
  /** 8 dígitos; si no se pasa se genera uno al azar (queda fijo al guardarse la clave). */
  codigoNumerico?: string;
  tipoEmision?: string;
}

export function generarClaveAcceso(d: DatosClaveAcceso): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fechaEmision)) throw new Error('Fecha de emisión inválida.');
  if (!/^\d{13}$/.test(d.ruc)) throw new Error('El RUC debe tener 13 dígitos.');
  if (!/^\d{3}$/.test(d.establecimiento) || !/^\d{3}$/.test(d.puntoEmision)) throw new Error('Serie inválida.');
  if (!Number.isInteger(d.secuencial) || d.secuencial < 1 || d.secuencial > 999999999) throw new Error('Secuencial inválido.');
  const [a, m, dia] = d.fechaEmision.split('-');
  const codigo = d.codigoNumerico ?? String(Math.floor(Math.random() * 1e8)).padStart(8, '0');
  if (!/^\d{8}$/.test(codigo)) throw new Error('El código numérico debe tener 8 dígitos.');
  const base =
    `${dia}${m}${a}` +
    (d.tipoComprobante ?? TIPO_COMPROBANTE_FACTURA) +
    d.ruc +
    String(d.ambiente) +
    d.establecimiento +
    d.puntoEmision +
    String(d.secuencial).padStart(9, '0') +
    codigo +
    (d.tipoEmision ?? TIPO_EMISION_NORMAL);
  return `${base}${digitoModulo11(base)}`;
}

/** ¿Es una clave de 49 dígitos con el verificador correcto? */
export function claveAccesoValida(clave: string): boolean {
  return /^\d{49}$/.test(clave) && digitoModulo11(clave.slice(0, 48)) === Number(clave[48]);
}
