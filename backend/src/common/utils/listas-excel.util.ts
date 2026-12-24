/**
 * Señales comunes para leer listas hechas a mano en Excel (bloques por entidad o puesto, totales, notas, firmas).
 * Las usan los importadores de guardias (RRHH), horarios (Operaciones), proveedores y tickets (Cacao) y plan de cuentas.
 * Funciones puras.
 */

/** Minúsculas, sin tildes, solo letras y números separados por un espacio. */
export function textoSimple(t: unknown): string {
  return String(t ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const esFecha = (t: string) => /^\d{4}-\d{1,2}-\d{1,2}$|^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}$/.test(t.trim());

/** Se ve como cédula (9 a 11 dígitos, con o sin guiones, puntos o espacios). */
export function pareceCedula(t: string): boolean {
  if (esFecha(t)) return false;
  return /^\d{9,11}$/.test(t.replace(/[\s.\-]/g, ''));
}

/** Dos a seis palabras de solo letras: puede ser el nombre de una persona. */
export function pareceNombre(t: string): boolean {
  const p = t.trim().split(/\s+/);
  return p.length >= 2 && p.length <= 6 && p.every((x) => /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ'.,-]{1,}$/.test(x));
}

/** Expresiones sobre `textoSimple`. */
export const ES_TOTAL = /^(total|totales|subtotal|sub total|suma|cantidad de|numero de (guardias|personas)|n de (guardias|personas))\b/;
export const ES_CONTEO = /^\d+ (guardias?|personas?|agentes?|custodios?|supervisores?)( en total)?$/;
export const ES_FIRMA = /^(firma|firmas|elaborado|realizado|revisado|aprobado|autorizado|recibido|entregado|preparado|atentamente|f )\b/;
export const ES_OBSERVACION = /^(observacion|observaciones|nota|notas)\b/;

/** ¿La fila (su primer texto) es un total, una observación o una firma, y no un dato? */
export function esFilaDeCierre(primero: unknown): boolean {
  const n = textoSimple(primero);
  return ES_TOTAL.test(n) || ES_CONTEO.test(n) || ES_FIRMA.test(n) || ES_OBSERVACION.test(n);
}

/** ¿El título es la columna de los nombres? «Nombres y apellidos», «Nombres / Apellidos», «Apellidos y nombres completos»… */
export function esTituloDeNombres(t: unknown): boolean {
  return /^(nombres?( y)? apellidos?|apellidos?( y)? nombres?)( completos?)?$/.test(textoSimple(t));
}
