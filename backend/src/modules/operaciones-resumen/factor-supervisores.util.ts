/**
 * Puestos por supervisor (M-121, rehecho 2026-12-15). (2026-12-22: ahora sale del supervisor FIJO de cada puesto, el de la pestaña Supervisores, no del cronograma.) La relación supervisor ↔ puesto ya existe en Operaciones → Supervisión: cada
 * cronograma vigente (la fecha de hoy cae entre su inicio y su fin) asigna una persona a cada puesto de un contrato. Aquí solo se lee
 * y se cuenta; no se guarda nada salvo el máximo recomendado (por defecto 2 puestos por supervisor).
 *
 * Un supervisor se identifica por su usuario del sistema o, si solo se escribió su nombre, por ese nombre sin tildes ni mayúsculas, y
 * cuenta UNA sola vez aunque tenga puestos públicos y privados. El semáforo de un supervisor: verde si no pasa del máximo, amarillo si
 * lo pasa hasta en un 25 %, rojo si lo pasa más.
 */
export const UMBRAL_FACTOR_DEFECTO = 2;
export const UMBRAL_FACTOR_MIN = 0.5;
export const UMBRAL_FACTOR_MAX = 20;
export const MARGEN_AMARILLO = 1.25;
export const SIN_PROVINCIA = 'Sin provincia';

export type TipoNegocio = 'PUBLICA' | 'PRIVADA';

export const umbralValido = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= UMBRAL_FACTOR_MIN && n <= UMBRAL_FACTOR_MAX;

/** Clave estable de un supervisor: su usuario si lo tiene; si no, el nombre normalizado. null = el punto no tiene supervisor. */
export function claveSupervisor(userId: number | null | undefined, nombre: string | null | undefined): string | null {
  if (userId) return `u${userId}`;
  const n = (nombre ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  return n ? `n:${n}` : null;
}
