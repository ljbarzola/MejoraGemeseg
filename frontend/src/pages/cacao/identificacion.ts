/**
 * RUC y cédula del Ecuador: solo números, 10 (cédula) o 13 (RUC). Pasaporte y «Otro» no se revisan, ni los
 * clientes del exterior. El servidor revisa lo mismo (backend `cacao/common/identificacion.util.ts`).
 */
export const MENSAJE_IDENTIFICACION = 'Debe tener 10 o 13 dígitos, solo números (sin espacios ni guiones).';

/** ¿El país escrito es del exterior? Vacío cuenta como Ecuador. */
export function esPaisExterior(pais: string): boolean {
  const p = pais.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return p !== '' && p !== 'ecuador';
}

/** Texto del error de un número de identificación, o '' si está bien (o vacío: es opcional). */
export function errorIdentificacion(tipo: string, numero: string, exterior = false): string {
  const n = numero.trim();
  if (!n || exterior) return '';
  if (tipo !== 'CEDULA' && tipo !== 'RUC') return '';
  return /^(\d{10}|\d{13})$/.test(n) ? '' : MENSAJE_IDENTIFICACION;
}

/**
 * ¿Otro registro de la lista ya tiene este número de identificación? Compara sin importar mayúsculas (como el servidor)
 * y sin contar el que se está editando. Devuelve ese registro, o null.
 */
export function registroConIdentificacion<T extends { id: number; idNumber?: string | null }>(lista: T[], numero: string, idPropio?: number | null): T | null {
  const n = numero.trim().toUpperCase();
  if (!n) return null;
  return lista.find((x) => x.id !== idPropio && (x.idNumber ?? '').trim().toUpperCase() === n) ?? null;
}
