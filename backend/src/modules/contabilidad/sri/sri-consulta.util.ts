/**
 * Consulta de SOLO LECTURA al servicio público de autorización del SRI (`autorizacionComprobante`, por clave de acceso).
 * Sirve para traer el XML autorizado de un comprobante que RECIBIÓ la empresa (factura de un proveedor, retención de un cliente…).
 * No usa certificado ni firma, y NO toca el servicio de recepción: esa dirección ni siquiera está en este archivo.
 * Las direcciones son fijas; la única excepción es una dirección de esta misma computadora (pruebas locales con un servidor de mentira).
 */
export const SRI_CONSULTA_HOST = 'cel.sri.gob.ec';
export const URL_CONSULTA_SRI = `https://${SRI_CONSULTA_HOST}/comprobantes-electronicos-ws/AutorizacionComprobantesOffline`;

export interface ComprobanteAutorizado {
  estado: string;
  numeroAutorizacion: string;
  fechaAutorizacion: string;
  /** XML del comprobante tal como lo autorizó el SRI. */
  xml: string;
}

export type HttpConsulta = (url: string, init: { method: 'POST'; headers: Record<string, string>; body: string }) => Promise<{ status: number; text: () => Promise<string> }>;

/** Fallo de comunicación o respuesta ilegible (se puede reintentar). */
export class ConsultaSriError extends Error {
  constructor(mensaje: string, readonly detalle: string, readonly reintentable = true) {
    super(mensaje);
  }
}

const httpPorDefecto: HttpConsulta = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(25_000) });

/** Dirección que se usa: la del SRI, o una local si la variable SRI_CONSULTA_URL apunta a esta computadora (solo para pruebas). */
export function urlConsulta(env: NodeJS.ProcessEnv = process.env): string {
  const alterna = (env.SRI_CONSULTA_URL ?? '').trim();
  if (alterna) {
    try {
      const u = new URL(alterna);
      if (['localhost', '127.0.0.1'].includes(u.hostname)) return alterna;
    } catch { /* se ignora y se usa la del SRI */ }
  }
  return URL_CONSULTA_SRI;
}

const quitarPrefijo = (nombre: string) => `(?:[\\w.-]+:)?${nombre}`;
function etiquetaSoap(xml: string, nombre: string): string {
  const m = new RegExp(`<${quitarPrefijo(nombre)}(?:\\s[^>]*)?>([\\s\\S]*?)</${quitarPrefijo(nombre)}>`).exec(xml);
  if (!m) return '';
  const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(m[1]);
  return (cdata ? cdata[1] : m[1]).trim();
}
function bloquesSoap(xml: string, nombre: string): string[] {
  return [...xml.matchAll(new RegExp(`<${quitarPrefijo(nombre)}(?:\\s[^>]*)?>([\\s\\S]*?)</${quitarPrefijo(nombre)}>`, 'g'))].map((m) => m[1]);
}
const desescapar = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Pide al SRI el comprobante autorizado de una clave de acceso. Devuelve null si el SRI no tiene esa clave.
 * Reintenta (con espera creciente) si el SRI no contesta o contesta con error de servidor.
 */
export async function consultarComprobanteRecibido(
  clave: string,
  opciones: { http?: HttpConsulta; reintentos?: number; esperaMs?: number; url?: string } = {},
): Promise<ComprobanteAutorizado | null> {
  if (!/^\d{49}$/.test(clave)) throw new ConsultaSriError('La clave de acceso no tiene 49 dígitos.', `Clave inválida: ${clave.slice(0, 60)}`, false);
  const http = opciones.http ?? httpPorDefecto;
  const url = opciones.url ?? urlConsulta();
  const reintentos = opciones.reintentos ?? 2;
  const espera = opciones.esperaMs ?? 700;
  const cuerpo =
    `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ec="http://ec.gob.sri.ws.autorizacion"><soapenv:Header/><soapenv:Body>` +
    `<ec:autorizacionComprobante><claveAccesoComprobante>${clave}</claveAccesoComprobante></ec:autorizacionComprobante></soapenv:Body></soapenv:Envelope>`;
  let ultimo: ConsultaSriError | null = null;
  for (let intento = 0; intento <= reintentos; intento++) {
    if (intento > 0) await esperar(espera * intento);
    try {
      const r = await http(url, { method: 'POST', headers: { 'Content-Type': 'text/xml;charset=UTF-8', SOAPAction: '' }, body: cuerpo });
      const texto = await r.text();
      if (r.status >= 500) throw new ConsultaSriError('El SRI no pudo atender la consulta.', `HTTP ${r.status}: ${texto.slice(0, 200)}`);
      if (r.status >= 400 || !texto.includes('Envelope')) throw new ConsultaSriError('El SRI respondió algo inesperado.', `HTTP ${r.status}: ${texto.slice(0, 200)}`);
      const falla = etiquetaSoap(texto, 'faultstring');
      if (falla) throw new ConsultaSriError('El SRI no pudo atender la consulta.', `SOAP Fault: ${falla}`);
      const autorizaciones = bloquesSoap(texto, 'autorizacion').map((b) => ({
        estado: etiquetaSoap(b, 'estado').toUpperCase(),
        numeroAutorizacion: etiquetaSoap(b, 'numeroAutorizacion'),
        fechaAutorizacion: etiquetaSoap(b, 'fechaAutorizacion'),
        // El XML viaja dentro de <comprobante>: en CDATA o con los signos escapados.
        xml: (() => {
          const bruto = etiquetaSoap(b, 'comprobante');
          return /^&lt;/.test(bruto) ? desescapar(bruto) : bruto;
        })(),
      }));
      const buena = autorizaciones.find((a) => a.estado === 'AUTORIZADO' && a.xml) ?? null;
      if (buena) return buena;
      if (autorizaciones.length) return autorizaciones[0].xml ? autorizaciones[0] : null;
      return null;
    } catch (err) {
      if (err instanceof ConsultaSriError) {
        if (!err.reintentable) throw err;
        ultimo = err;
      } else {
        ultimo = new ConsultaSriError('No se pudo comunicar con el SRI.', `Red: ${(err as Error).message}`);
      }
    }
  }
  throw ultimo ?? new ConsultaSriError('No se pudo comunicar con el SRI.', 'sin detalle');
}
