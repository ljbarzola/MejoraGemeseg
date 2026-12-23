/**
 * Umbrales de «valores fuera de lo normal» de Cacao (2026-12-22, ronda 11).
 *
 * DEBEN COINCIDIR con `backend/src/modules/cacao/common/limites.ts` (la pantalla avisa con los mismos números que el
 * servidor). Si cambia uno, se cambia en los dos.
 *
 * - Peso habitual máximo y precio mínimo habitual: NO bloquean. Pasarse pide confirmar («¿Seguro? Es mucho más (o
 *   menos) de lo habitual»); el servidor lo exige con `confirmUnusual: true`.
 * - Tope duro de peso: por encima se rechaza siempre.
 */
export const KG_POR_QUINTAL_LIMITES = 45.359237;
/** Un peso de una entrega por encima de esto (kg) es poco habitual y se pide confirmar. */
export const PESO_HABITUAL_MAX_KG = 50_000;
/** Por encima de este peso (kg) la entrega se rechaza. */
export const PESO_TOPE_KG = 1_000_000;
/** Un precio por debajo de esto ($/qq) es poco habitual y se pide confirmar. */
export const PRECIO_HABITUAL_MIN_QQ = 50;
/** Lo mismo en $/kg (50 / 45.359237). */
export const PRECIO_HABITUAL_MIN_KG = PRECIO_HABITUAL_MIN_QQ / KG_POR_QUINTAL_LIMITES;

const miles = (n: number) => Math.round(n).toLocaleString('en-US');
const usd = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Mensaje del tope duro de peso (el mismo del servidor). */
export const MSG_PESO_TOPE = `El peso no puede pasar de ${miles(PESO_TOPE_KG)} kg: revisa que esté bien escrito`;

/** Error bajo el campo de peso si el peso en kg pasa el tope duro; '' si no. */
export function errorPesoTope(pesoKg: number | null | undefined): string {
  return pesoKg != null && Number.isFinite(pesoKg) && pesoKg > PESO_TOPE_KG ? MSG_PESO_TOPE : '';
}

/**
 * Lo que sale de lo habitual en una entrega, en una frase para el aviso. null si todo está dentro de lo normal.
 * `pesoKg`: peso neto en kg; `precioKg`: precio en $/kg (solo si se escribió uno).
 * El texto es el mismo del servidor (`avisoValorInusual`).
 */
export function avisoValorInusual(pesoKg?: number | null, precioKg?: number | null): string | null {
  const partes: string[] = [];
  if (pesoKg != null && pesoKg > PESO_HABITUAL_MAX_KG) {
    partes.push(`un peso de ${miles(pesoKg)} kg, mucho más de lo habitual (hasta ${miles(PESO_HABITUAL_MAX_KG)} kg por entrega)`);
  }
  if (precioKg != null && precioKg > 0 && precioKg < PRECIO_HABITUAL_MIN_KG) {
    const qq = precioKg * KG_POR_QUINTAL_LIMITES;
    partes.push(`un precio de ${usd(qq)} por quintal, mucho menos de lo habitual (desde ${usd(PRECIO_HABITUAL_MIN_QQ)} por quintal)`);
  }
  if (partes.length === 0) return null;
  return `¿Seguro? Escribiste ${partes.join(' y ')}. Si está bien, confírmalo; si no, revísalo.`;
}

/** ¿El error del servidor es el aviso de «valor inusual» (409 con código VALOR_INUSUAL)? Devuelve su texto; si no, null. */
export function avisoInusualDelServidor(err: any): string | null {
  if (err?.response?.status !== 409 || err?.response?.data?.code !== 'VALOR_INUSUAL') return null;
  const m = err?.response?.data?.message;
  return typeof m === 'string' && m.trim() ? m : null;
}
