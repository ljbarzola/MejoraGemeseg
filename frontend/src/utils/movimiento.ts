/**
 * Movimiento sin IA: compara dos miniaturas en grises. Ajustado el 2026-12-30 con videos de prueba: de noche casi
 * nada cambia «mucho», así que en escenas oscuras se cuenta un cambio más chico y se exige un poco menos.
 */
export type Sensibilidad = 'baja' | 'media' | 'alta';

/** Parte de la imagen que debe cambiar para que sea movimiento. */
const PARTE_MINIMA: Record<Sensibilidad, number> = { baja: 0.05, media: 0.02, alta: 0.008 };
/** Brillo medio (0 a 255) bajo el cual la escena se trata como oscura. */
const LUZ_OSCURA = 70;

export function medirMovimiento(antes: Uint8ClampedArray, ahora: Uint8ClampedArray, sensibilidad: Sensibilidad) {
  let luz = 0;
  for (let i = 0; i < ahora.length; i++) luz += ahora[i];
  const oscura = luz / ahora.length < LUZ_OSCURA;
  const salto = oscura ? 14 : 25;
  let cambiados = 0;
  for (let i = 0; i < ahora.length; i++) if (Math.abs(ahora[i] - antes[i]) > salto) cambiados++;
  const parte = cambiados / ahora.length;
  return { parte, hay: parte > PARTE_MINIMA[sensibilidad] * (oscura ? 0.75 : 1) };
}
