import { mismoNombre, normalizarTexto } from '../horarios/horarios-importar.util';

/**
 * Antes de crear a alguien por nombre (alta a mano, «Traer de puestos y viajes», importación de un contrato, un viaje)
 * se compara contra el listado único de guardias ("OpGuardia"): si ya hay una persona que parece la misma, se reutiliza
 * o se avisa, no se crea otra (depuración de 2026-12-11: había 86 personas creadas solo por nombre, varias repetidas
 * con las palabras en otro orden o con un nombre/apellido de menos: «JEFFERSON ALVARADO» y «ALVARADO SERNAQUE JEFFERSON
 * BLADIMIR»).
 *
 * Regla: mismas palabras sin importar orden, tildes ni mayúsculas, o todas las palabras de uno están en el otro
 * (mínimo dos palabras: una sola no alcanza para afirmar que es la misma persona; ahí solo cuenta el texto idéntico).
 */
export function esMismaPersonaPorNombre(a: string, b: string): boolean {
  const ta = normalizarTexto(a);
  return mismoNombre(a, b) || (!!ta && ta === normalizarTexto(b));
}

/** Las personas de `existentes` que parecen ser la que se llama `nombre`. */
export function personasParecidas<T extends { nombre: string }>(nombre: string, existentes: readonly T[]): T[] {
  return existentes.filter((e) => esMismaPersonaPorNombre(e.nombre, nombre));
}
