/**
 * Cliente SOAP del SRI, SOLO ambiente de PRUEBAS (`celcer.sri.gob.ec`), según la ficha técnica de comprobantes electrónicos:
 * Recepción (`validarComprobante`: manda el XML firmado en base64) y Autorización (`autorizacionComprobante`: consulta por clave de acceso).
 * No hay forma de apuntar a producción: las direcciones son fijas y se comprueba el servidor antes de cada llamada.
 */
export const SRI_PRUEBAS_HOST = 'celcer.sri.gob.ec';
export const URL_RECEPCION = `https://${SRI_PRUEBAS_HOST}/comprobantes-electronicos-ws/RecepcionComprobantesOffline`;
export const URL_AUTORIZACION = `https://${SRI_PRUEBAS_HOST}/comprobantes-electronicos-ws/AutorizacionComprobantesOffline`;

export interface MensajeSri {
  identificador: string;
  mensaje: string;
  informacionAdicional: string;
  tipo: string;
}

export interface RespuestaRecepcion {
  /** RECIBIDA o DEVUELTA (lo que dice el SRI). */
  estado: string;
  mensajes: MensajeSri[];
}

export interface AutorizacionSri {
  /** AUTORIZADO, NO AUTORIZADO, EN PROCESO, RECHAZADA… */
  estado: string;
  numeroAutorizacion: string;
  fechaAutorizacion: string;
  comprobante: string;
  mensajes: MensajeSri[];
}

export interface RespuestaAutorizacion {
  claveAccesoConsultada: string;
  /** Vacía si el SRI todavía no tiene el comprobante (sigue procesándolo). */
  autorizaciones: AutorizacionSri[];
}

export type HttpSri = (url: string, init: { method: 'POST'; headers: Record<string, string>; body: string }) => Promise<{ status: number; text: () => Promise<string> }>;

/** Fallo de comunicación (sin internet, el SRI caído, tiempo agotado, respuesta ilegible). */
export class SriComunicacionError extends Error {
  constructor(mensaje: string, readonly detalle: string) {
    super(mensaje);
  }
}

const httpPorDefecto: HttpSri = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(45_000) });

const sobre = (espacio: string, cuerpo: string) =>
  `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ec="${espacio}"><soapenv:Header/><soapenv:Body>${cuerpo}</soapenv:Body></soapenv:Envelope>`;

const escXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Texto de una etiqueta (ignora el prefijo de espacio de nombres y desenvuelve CDATA). */
export function etiqueta(xml: string, nombre: string): string {
  const m = new RegExp(`<(?:[\\w.-]+:)?${nombre}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${nombre}>`).exec(xml);
  return m ? desenvolver(m[1]) : '';
}
function bloques(xml: string, nombre: string): string[] {
  const r = new RegExp(`<(?:[\\w.-]+:)?${nombre}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w.-]+:)?${nombre}>`, 'g');
  const salida: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = r.exec(xml))) salida.push(m[1]);
  return salida;
}
function desenvolver(t: string): string {
  const cdata = /^\s*<!\[CDATA\[([\s\S]*)\]\]>\s*$/.exec(t);
  if (cdata) return cdata[1];
  return t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();
}

function mensajesDe(xml: string): MensajeSri[] {
  // Cada mensaje trae, en este orden: identificador, mensaje, informacionAdicional (opcional) y tipo. «mensaje» está anidado
  // dentro de «mensaje», por eso se recorre por el identificador y no por un par de etiquetas.
  const p = '(?:[\\w.-]+:)?';
  const r = new RegExp(
    `<${p}identificador>([\\s\\S]*?)</${p}identificador>\\s*<${p}mensaje>([\\s\\S]*?)</${p}mensaje>` +
    `(?:\\s*<${p}informacionAdicional>([\\s\\S]*?)</${p}informacionAdicional>)?(?:\\s*<${p}tipo>([\\s\\S]*?)</${p}tipo>)?`,
    'g',
  );
  const salida: MensajeSri[] = [];
  let m: RegExpExecArray | null;
  while ((m = r.exec(xml))) {
    salida.push({ identificador: desenvolver(m[1]), mensaje: desenvolver(m[2]), informacionAdicional: desenvolver(m[3] ?? ''), tipo: desenvolver(m[4] ?? '') });
  }
  return salida;
}

async function llamar(http: HttpSri, url: string, cuerpo: string): Promise<string> {
  if (new URL(url).host !== SRI_PRUEBAS_HOST) throw new Error('Solo se permite el ambiente de pruebas del SRI.');
  let r: Awaited<ReturnType<HttpSri>>;
  let texto: string;
  try {
    r = await http(url, { method: 'POST', headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: '' }, body: cuerpo });
    texto = await r.text();
  } catch (err) {
    throw new SriComunicacionError('No se pudo comunicar con el SRI de pruebas. Inténtalo de nuevo en unos minutos.', `Red: ${(err as Error).message}`);
  }
  const falla = etiqueta(texto, 'faultstring');
  if (falla) throw new SriComunicacionError('El SRI de pruebas no pudo atender la solicitud. Inténtalo de nuevo en unos minutos.', `SOAP Fault: ${falla}`);
  if (r.status >= 400 || !texto.includes('Envelope')) {
    throw new SriComunicacionError('El SRI de pruebas respondió algo inesperado. Inténtalo de nuevo en unos minutos.', `HTTP ${r.status}: ${texto.slice(0, 300)}`);
  }
  return texto;
}

/** Recepción: envía el XML firmado. El SRI contesta RECIBIDA o DEVUELTA (con los mensajes). */
export async function validarComprobante(xmlFirmado: string, http: HttpSri = httpPorDefecto): Promise<RespuestaRecepcion> {
  const base64 = Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>${xmlFirmado}`, 'utf8').toString('base64');
  const texto = await llamar(http, URL_RECEPCION, sobre('http://ec.gob.sri.ws.recepcion', `<ec:validarComprobante><xml>${base64}</xml></ec:validarComprobante>`));
  const estado = etiqueta(texto, 'estado').toUpperCase();
  if (!estado) throw new SriComunicacionError('El SRI de pruebas respondió algo inesperado. Inténtalo de nuevo.', `Recepción sin estado: ${texto.slice(0, 300)}`);
  return { estado, mensajes: mensajesDe(texto) };
}

/** Autorización: consulta por clave de acceso. */
export async function autorizacionComprobante(claveAcceso: string, http: HttpSri = httpPorDefecto): Promise<RespuestaAutorizacion> {
  const texto = await llamar(http, URL_AUTORIZACION, sobre('http://ec.gob.sri.ws.autorizacion', `<ec:autorizacionComprobante><claveAccesoComprobante>${escXml(claveAcceso)}</claveAccesoComprobante></ec:autorizacionComprobante>`));
  const autorizaciones = bloques(texto, 'autorizacion').map((b) => ({
    estado: etiqueta(b, 'estado').toUpperCase(),
    numeroAutorizacion: etiqueta(b, 'numeroAutorizacion'),
    fechaAutorizacion: etiqueta(b, 'fechaAutorizacion'),
    comprobante: etiqueta(b, 'comprobante'),
    mensajes: mensajesDe(b),
  }));
  return { claveAccesoConsultada: etiqueta(texto, 'claveAccesoConsultada'), autorizaciones };
}

// ───────────── Traducción a texto entendible ─────────────

/** Códigos frecuentes de la tabla de mensajes de la ficha técnica del SRI → una frase corta para quien factura. */
const TRADUCCION: Record<string, string> = {
  '2': 'El archivo enviado no es un XML válido.',
  '35': 'El comprobante no cumple la estructura que exige el SRI. Revisa los datos del emisor y de la factura.',
  '36': 'La versión del formato del comprobante ya no está vigente en el SRI.',
  '37': 'El RUC de la empresa no está activo en el SRI.',
  '39': 'El SRI rechazó la firma electrónica. Revisa que el certificado sea el vigente de la empresa.',
  '40': 'El SRI no reconoce el certificado de firma. Revisa que sea el certificado vigente de la empresa.',
  '43': 'El SRI ya tiene registrada esa clave de acceso.',
  '45': 'El SRI ya tiene registrado ese número de factura (secuencial). Cambia el punto de emisión o el número.',
  '46': 'El RUC del emisor no existe en el SRI.',
  '47': 'El tipo de comprobante no existe en el SRI.',
  '48': 'El SRI no reconoce el esquema del comprobante.',
  '49': 'El archivo del comprobante es demasiado grande.',
  '52': 'Los valores del comprobante no cuadran (subtotales, IVA o total). Revisa la factura.',
  '56': 'El establecimiento está cerrado o no está registrado ante el SRI para este RUC.',
  '57': 'La autorización de emisión de comprobantes del RUC está suspendida.',
  '58': 'La clave de acceso tiene un error de estructura.',
  '59': 'El punto de emisión no está registrado ante el SRI para este RUC.',
  '60': 'El establecimiento o el punto de emisión no están registrados ante el SRI para este RUC.',
  '62': 'La fecha de emisión no es válida para el SRI.',
  '63': 'El RUC del emisor no está activo en el SRI.',
  '65': 'La fecha de emisión es extemporánea (muy antigua) para el SRI.',
  '67': 'La fecha de emisión no es válida.',
  '70': 'El SRI todavía está procesando este comprobante.',
};

const recorte = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/** Frase corta para la persona a partir de los mensajes del SRI (el detalle técnico completo queda en el servidor). */
export function traducirMensajes(mensajes: MensajeSri[]): string {
  const m = mensajes.find((x) => x.tipo.toUpperCase() === 'ERROR') ?? mensajes[0];
  if (!m) return '';
  const base = TRADUCCION[m.identificador];
  if (base) return base;
  const original = recorte((m.mensaje || m.informacionAdicional).replace(/\s+/g, ' ').toLowerCase(), 140);
  return `El SRI respondió (código ${m.identificador || 's/n'}): ${original}.`;
}

export type EstadoSri = 'RECIBIDA' | 'DEVUELTA' | 'EN_PROCESO' | 'AUTORIZADO' | 'NO_AUTORIZADO';

export const ESTADO_SRI_TEXTO: Record<EstadoSri, string> = {
  RECIBIDA: 'Enviada al SRI, pendiente de autorización',
  DEVUELTA: 'Devuelta por el SRI',
  EN_PROCESO: 'El SRI la está procesando',
  AUTORIZADO: 'Autorizada por el SRI',
  NO_AUTORIZADO: 'No autorizada por el SRI',
};

export function detalleTecnico(mensajes: MensajeSri[]): string {
  return mensajes.map((m) => `[${m.tipo || '-'} ${m.identificador}] ${m.mensaje}${m.informacionAdicional ? ` | ${m.informacionAdicional}` : ''}`).join('\n');
}

/**
 * Decide qué respuesta de Autorización vale: AUTORIZADO / NO_AUTORIZADO son definitivos; vacío o «EN PROCESO» → hay que reintentar.
 */
export function interpretarAutorizacion(r: RespuestaAutorizacion): { estado: EstadoSri; mensaje: string; autorizacion?: AutorizacionSri; detalle: string } {
  const a = r.autorizaciones[0];
  if (!a) return { estado: 'EN_PROCESO', mensaje: 'El SRI todavía no termina de procesar el comprobante. Vuelve a consultar en un momento.', detalle: 'Autorización sin resultados (numeroComprobantes = 0).' };
  if (a.estado === 'AUTORIZADO') return { estado: 'AUTORIZADO', mensaje: 'Autorizada por el SRI (ambiente de pruebas).', autorizacion: a, detalle: detalleTecnico(a.mensajes) };
  if (a.estado.includes('PROCESO')) return { estado: 'EN_PROCESO', mensaje: 'El SRI todavía está procesando el comprobante. Vuelve a consultar en un momento.', autorizacion: a, detalle: detalleTecnico(a.mensajes) };
  return { estado: 'NO_AUTORIZADO', mensaje: traducirMensajes(a.mensajes) || 'El SRI no autorizó el comprobante.', autorizacion: a, detalle: detalleTecnico(a.mensajes) };
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Consulta la autorización y reintenta mientras el SRI conteste «en procesamiento» (o aún sin resultado). */
export async function consultarAutorizacion(
  claveAcceso: string,
  opciones: { http?: HttpSri; intentos?: number; esperaMs?: number; dormir?: (ms: number) => Promise<void> } = {},
) {
  const intentos = opciones.intentos ?? 6;
  const espera = opciones.esperaMs ?? 2500;
  const pausa = opciones.dormir ?? dormir;
  let ultimo = interpretarAutorizacion({ claveAccesoConsultada: claveAcceso, autorizaciones: [] });
  for (let i = 0; i < intentos; i++) {
    if (i > 0) await pausa(espera);
    ultimo = interpretarAutorizacion(await autorizacionComprobante(claveAcceso, opciones.http));
    if (ultimo.estado !== 'EN_PROCESO') break;
  }
  return ultimo;
}
