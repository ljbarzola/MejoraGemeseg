/**
 * Dirección pública de la app para armar enlaces y permitir el origen en CORS. Se limpia siempre: el secreto
 * `FRONTEND_URL` puede traer un salto de línea al final y eso partía los enlaces de los correos (2026-12-29).
 */
export const limpiarUrlBase = (url: string | null | undefined): string =>
  (url || '').trim().replace(/\/+$/, '');

export const urlFrontend = (): string => limpiarUrlBase(process.env.FRONTEND_URL);
