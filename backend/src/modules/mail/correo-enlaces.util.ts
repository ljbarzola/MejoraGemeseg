/**
 * Enlaces en los correos (2026-12-28). El envío por Gmail parte las líneas largas del texto plano: una URL como
 * `https://app.gemeseg.com/guia-fotos/…` llegaba en dos líneas y solo el dominio quedaba como vínculo. Por eso todo
 * correo que lleve un enlace sale además en HTML, con la URL completa dentro de `<a href>` (GmailMailService.sendMail).
 */

const PATRON_URL = /https?:\/\/[^\s<>"']+/g;
/** Puntuación que cierra la frase y no forma parte del enlace. */
const PUNTUACION_FINAL = /[.,;:!?)\]}»]+$/;

export const escaparHtml = (t: string): string =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Un solo vínculo clicable: `texto` visible y la URL entera en el `href`. */
export const enlaceCorreo = (url: string, texto: string = url): string =>
  `<a href="${escaparHtml(url)}" style="color:#1a4fd6;word-break:break-all">${escaparHtml(texto)}</a>`;

/** Una dirección partida justo antes de la ruta (`https://app.gemeseg.com` + salto + `/tasks/5`): pasa si `FRONTEND_URL` termina en salto de línea (en producción traía `\r\r\n`). */
const URL_PARTIDA = /(https?:\/\/[^\s<>"']+)[ \t\r]*\n(?=\/[\w-])/g;

export const unirUrlsPartidas = (texto: string): string => texto.replace(URL_PARTIDA, (_t, url: string) => url.replace(/\/+$/, ''));

/** Texto plano del correo convertido a HTML: mismos renglones y cada URL como un vínculo completo que muestra la dirección real (un texto tipo «Ver fotos» parece spam). */
export function textoAHtmlCorreo(textoCrudo: string): string {
  const texto = unirUrlsPartidas(textoCrudo);
  let html = '';
  let desde = 0;
  for (const hallado of texto.matchAll(PATRON_URL)) {
    const url = hallado[0].replace(PUNTUACION_FINAL, '');
    html += escaparHtml(texto.slice(desde, hallado.index)) + enlaceCorreo(url);
    desde = hallado.index + url.length;
  }
  html += escaparHtml(texto.slice(desde));
  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#1b1d2e;font-size:15px;line-height:1.55">${html.replace(/\r?\n/g, '<br>\n')}</div>`;
}

/** Cada URL en su propio renglón, para quien lea la versión de texto plano. */
export const urlEnSuPropiaLinea = (texto: string): string =>
  texto.replace(/[ \t]+(?=https?:\/\/)/g, '\n').replace(/(https?:\/\/[^\s<>"']+)[ \t]+/g, '$1\n');

/** Lo que sale de verdad: sin enlaces, el correo queda como estaba; con enlaces, texto ordenado más HTML. */
export function cuerpoConEnlaces(bodyText: string, bodyHtml?: string): { bodyText: string; bodyHtml?: string } {
  if (!/https?:\/\//.test(bodyText)) return { bodyText, bodyHtml };
  const texto = unirUrlsPartidas(bodyText);
  return { bodyText: urlEnSuPropiaLinea(texto), bodyHtml: bodyHtml || textoAHtmlCorreo(texto) };
}
