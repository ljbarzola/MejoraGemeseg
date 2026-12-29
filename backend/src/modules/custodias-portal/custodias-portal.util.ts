// Reglas puras del portal de clientes de Custodias (2026-12-04): tokens, contraseñas, alcance de lo que ve el cliente,
// enlaces y correos. Sin base de datos, para poder probarlas. El portal es una puerta APARTE de la de los usuarios
// internos (tabla User): nada de aquí sirve para entrar a rutas internas.

import { randomBytes, scrypt, timingSafeEqual } from 'crypto';
import { hashearToken } from '../custodias/custodias-campo-seguridad.util';
import type { PuntoMapa } from '../custodias/custodias-seguimiento.util';
import {
  correosPruebaPermitidos,
  filtrarCorreosPorEntorno,
} from '../custodias/custodias-documentos.util';
import { limpiarUrlBase } from '../../common/utils/frontend-url.util';

// ───────────────────────────── Constantes ─────────────────────────────

export const PREFIJO_TOKEN_PORTAL = 'cp_';
/** El enlace para definir la contraseña de una invitación nueva vale 3 días. */
export const VIGENCIA_INVITACION_HORAS = 72;
/** El de «olvidé mi contraseña» vale 2 horas. */
export const VIGENCIA_RESTABLECER_HORAS = 2;
/** La sesión dura 7 días desde el último uso (se renueva sola), con un tope absoluto. */
export const VIDA_SESION_DIAS = 7;
export const TOPE_SESION_DIAS = 30;
export const MAX_ACCESOS_POR_CLIENTE = 20;
export const MIN_CONTRASENA = 8;
export const MAX_CONTRASENA = 128;

export const MENSAJE_CREDENCIALES = 'Correo o contraseña incorrectos.';
export const MENSAJE_SESION_PORTAL = 'Tu sesión terminó. Entra de nuevo.';
export const MENSAJE_ENLACE_INVALIDO =
  'El enlace no es válido o ya venció. Pide uno nuevo a tu contacto en la empresa.';

// ───────────────────────────── Tokens ─────────────────────────────

export { hashearToken as hashearTokenPortal };

/** Token opaco de sesión del portal (`Authorization: Bearer cp_…`). Solo se guarda su hash. */
export const generarTokenSesionPortal = (): string =>
  `${PREFIJO_TOKEN_PORTAL}${randomBytes(32).toString('base64url')}`;

/** Token del enlace de invitación / restablecer (va en la URL; sin prefijo). Solo se guarda su hash. */
export const generarTokenEnlacePortal = (): string =>
  randomBytes(32).toString('base64url');

const TOKEN_ENLACE_RE = /^[A-Za-z0-9_-]{30,80}$/;
export const esTokenEnlacePortal = (v: unknown): v is string =>
  typeof v === 'string' && TOKEN_ENLACE_RE.test(v);

/** Quita el «Bearer » de la cabecera Authorization y exige el prefijo `cp_`. null si no es un token del portal. */
export function tokenPortalDeCabecera(cabecera: unknown): string | null {
  const valor: unknown = Array.isArray(cabecera)
    ? (cabecera as unknown[])[0]
    : cabecera;
  if (typeof valor !== 'string') return null;
  const m = /^Bearer\s+(cp_[A-Za-z0-9_-]{20,100})$/.exec(valor.trim());
  return m ? m[1] : null;
}

// ───────────────────────────── Correo ─────────────────────────────

const CORREO_RE =
  /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[^\s@<>()[\],;:"]{2,}$/;

/** Minúsculas y sin espacios: así se guarda y así se busca. */
export const normalizarCorreoPortal = (v: unknown): string =>
  typeof v === 'string' ? v.trim().toLowerCase() : '';

export const esCorreoPortalValido = (v: string): boolean =>
  v.length > 0 && v.length <= 254 && CORREO_RE.test(v);

// ───────────────────────────── Contraseña ─────────────────────────────

const SCRYPT_LARGO = 64;

const derivar = (clave: string, sal: Buffer): Promise<Buffer> =>
  new Promise((resolver, rechazar) => {
    scrypt(clave, sal, SCRYPT_LARGO, (err, derivada) =>
      err ? rechazar(err) : resolver(derivada),
    );
  });

/** `sal:hash` en hexadecimal (scrypt con sal aleatoria de 16 bytes). */
export async function hashearContrasena(contrasena: string): Promise<string> {
  const sal = randomBytes(16);
  const clave = await derivar(contrasena, sal);
  return `${sal.toString('hex')}:${clave.toString('hex')}`;
}

/** Comparación a tiempo constante. Un hash mal formado nunca coincide. */
export async function verificarContrasena(
  contrasena: string,
  guardado: string | null | undefined,
): Promise<boolean> {
  const [salHex, hashHex] = (guardado ?? '').split(':');
  if (
    !salHex ||
    !hashHex ||
    !/^[0-9a-f]+$/i.test(salHex) ||
    !/^[0-9a-f]+$/i.test(hashHex)
  )
    return false;
  const esperado = Buffer.from(hashHex, 'hex');
  if (esperado.length !== SCRYPT_LARGO) return false;
  const obtenido = await derivar(contrasena, Buffer.from(salHex, 'hex'));
  return timingSafeEqual(esperado, obtenido);
}

/** Un hash falso para gastar el mismo tiempo cuando el correo no existe (no revela qué cuentas hay). */
export const HASH_CONTRASENA_FALSO = `${'00'.repeat(16)}:${'00'.repeat(SCRYPT_LARGO)}`;

/** Las contraseñas más repetidas (en minúsculas): se rechazan aunque cumplan el largo. */
const CONTRASENAS_COMUNES = new Set([
  'password',
  'password1',
  'password123',
  'contrasena',
  'contrasena1',
  'contrasena123',
  'contraseña1',
  'contraseña123',
  '12345678',
  '123456789',
  '1234567890',
  '11111111',
  '00000000',
  'qwerty123',
  'qwertyui',
  'abc12345',
  'abcd1234',
  'admin123',
  'admin1234',
  'bienvenido1',
  'bienvenido123',
  'iloveyou1',
  'gemeseg123',
  'gemeseg1234',
  'custodia123',
  'custodias123',
]);

/**
 * Reglas de la contraseña que el cliente elige: de 8 a 128 caracteres, con al menos una letra y un número, que no sea
 * una de las más comunes, no sea todo el mismo carácter y no contenga la parte local de su propio correo. Devuelve el
 * mensaje para el cliente o null si está bien.
 */
export function motivoContrasenaDebil(
  contrasena: unknown,
  contexto: { email?: string; nombre?: string } = {},
): string | null {
  if (typeof contrasena !== 'string' || contrasena.length < MIN_CONTRASENA) {
    return `La contraseña debe tener al menos ${MIN_CONTRASENA} caracteres.`;
  }
  if (contrasena.length > MAX_CONTRASENA)
    return `La contraseña puede tener hasta ${MAX_CONTRASENA} caracteres.`;
  if (contrasena.trim().length < MIN_CONTRASENA)
    return 'La contraseña no puede ser solo espacios.';
  if (!/\p{L}/u.test(contrasena) || !/\d/.test(contrasena)) {
    return 'La contraseña debe tener al menos una letra y un número.';
  }
  const minuscula = contrasena.toLowerCase();
  if (new Set(minuscula).size <= 2)
    return 'Esa contraseña es muy fácil de adivinar. Elige otra.';
  if (CONTRASENAS_COMUNES.has(minuscula))
    return 'Esa contraseña es muy común. Elige otra.';
  const local = normalizarCorreoPortal(contexto.email).split('@')[0] ?? '';
  if (local.length >= 4 && minuscula.includes(local)) {
    return 'La contraseña no debe contener tu correo. Elige otra.';
  }
  return null;
}

// ───────────────────────────── Alcance de lo que ve el cliente ─────────────────────────────

/** Quién es el cliente del portal, ya identificado por su sesión. */
export interface ClientePortal {
  usuarioId: number;
  sesionId: number;
  companyId: number;
  salesClientId: number;
  nombre: string;
  email: string;
}

/**
 * El filtro que TODA consulta de viajes del portal debe llevar: la empresa y el cliente de la sesión. Se usa tal cual en
 * `where` de Prisma. Si falta uno de los dos números (dato corrupto) devuelve ids imposibles: nunca «todos los viajes».
 */
export function alcanceDelCliente(
  c: Pick<ClientePortal, 'companyId' | 'salesClientId'>,
): {
  companyId: number;
  clienteId: number;
  /** Un viaje anulado no lo ve el cliente (2026-12-22). */
  estado: { not: 'ANULADO' };
} {
  const ok = (n: unknown): n is number =>
    typeof n === 'number' && Number.isInteger(n) && n > 0;
  return {
    companyId: ok(c.companyId) ? c.companyId : -1,
    clienteId: ok(c.salesClientId) ? c.salesClientId : -1,
    estado: { not: 'ANULADO' },
  };
}

/** Dirección de quien llama (Cloud Run y Firebase Hosting la dejan en x-forwarded-for). Solo sirve para el límite. */
export function ipDePeticion(req: {
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
}): string {
  const reenviada = req.headers['x-forwarded-for'];
  const texto = Array.isArray(reenviada) ? reenviada[0] : reenviada;
  return texto?.split(',').pop()?.trim() || req.ip || 'desconocida';
}

// ───────────────────────────── Enlaces y correos ─────────────────────────────

/** `${FRONTEND_URL}/portal/definir-contrasena?token=…&empresa=<slug>` (el slug solo sirve para pintar el logo y los colores). */
export function enlaceDefinirContrasena(
  baseUrl: string,
  token: string,
  empresaSlug?: string | null,
): string {
  const base = limpiarUrlBase(baseUrl);
  const q = new URLSearchParams({ token });
  if (empresaSlug) q.set('empresa', empresaSlug);
  return `${base}/portal/definir-contrasena?${q.toString()}`;
}

export function enlaceIngresoPortal(
  baseUrl: string,
  empresaSlug?: string | null,
): string {
  const base = limpiarUrlBase(baseUrl);
  return `${base}/portal/ingresar${empresaSlug ? `?empresa=${encodeURIComponent(empresaSlug)}` : ''}`;
}

export interface CorreoPortal {
  asunto: string;
  texto: string;
}

/** El correo con el enlace para crear (invitación) o cambiar (restablecer) la contraseña. Firma con el nombre de la empresa. */
export function correoDefinirContrasena(e: {
  tipo: 'INVITACION' | 'RESTABLECER';
  nombre: string;
  empresa: string;
  enlace: string;
  horas: number;
}): CorreoPortal {
  const saludo = `Hola ${e.nombre.trim() || ''}`.trim() + ',';
  const vigencia =
    e.horas % 24 === 0 ? `${e.horas / 24} días` : `${e.horas} horas`;
  if (e.tipo === 'INVITACION') {
    return {
      asunto: `${e.empresa}: crea tu contraseña para el portal de custodias`,
      texto: [
        saludo,
        '',
        `${e.empresa} te dio acceso al portal de custodias, donde puedes ver tus viajes en curso, tu historial y los documentos de cada servicio.`,
        '',
        'Para entrar, primero crea tu contraseña en este enlace:',
        e.enlace,
        '',
        `El enlace vale ${vigencia} y se puede usar una sola vez. Si vence, pide uno nuevo a tu contacto en ${e.empresa}.`,
        '',
        'Si no esperabas este correo, puedes ignorarlo.',
        '',
        e.empresa,
      ].join('\n'),
    };
  }
  return {
    asunto: `${e.empresa}: restablece tu contraseña del portal de custodias`,
    texto: [
      saludo,
      '',
      'Pediste cambiar la contraseña de tu acceso al portal de custodias. Crea una nueva en este enlace:',
      e.enlace,
      '',
      `El enlace vale ${vigencia} y se puede usar una sola vez.`,
      '',
      'Si no lo pediste tú, ignora este mensaje: tu contraseña sigue igual.',
      '',
      e.empresa,
    ].join('\n'),
  };
}

/**
 * Seguridad fuera de producción: solo se envía a las cuentas de prueba permitidas (CORREO_PRUEBA_PERMITIDOS, por
 * defecto test@gemeseg.com), la MISMA regla que el envío de guías al cliente. En producción no se filtra nada.
 */
export function destinoDeCorreoPermitido(
  correo: string,
  entorno: { produccion: boolean; permitidosCrudo?: string | null },
): { enviar: boolean; permitidos: string[] } {
  const permitidos = correosPruebaPermitidos(entorno.permitidosCrudo);
  const { enviar } = filtrarCorreosPorEntorno([correo], {
    produccion: entorno.produccion,
    permitidos,
  });
  return { enviar: enviar.length > 0, permitidos };
}

// ───────────────────────────── Lo que el cliente ve del recorrido ─────────────────────────────

export type ClasePuntoMapaPortal =
  'INICIO' | 'AUTO' | 'MARCACION' | 'PARADA' | 'PUNTO' | 'NOVEDAD' | 'FIN';

export interface PuntoMapaPortal {
  clase: ClasePuntoMapaPortal;
  lat: number;
  lng: number;
  precisionM: number | null;
  en: string;
  etiqueta: string;
}

/**
 * El mapa de un viaje tal como lo ve el cliente. Parte del mismo mapa de la oficina, pero SIN su lectura interna:
 *  - sin alertas (ni sus puntos, ni quién las atendió ni sus notas);
 *  - una marcación tardía o con la carga alterada se ve como una marcación normal (esa lectura es de Operaciones);
 *  - una parada no autorizada se ve como «Parada»;
 *  - sin los textos libres del custodio (`detalle`).
 * La línea del recorrido se vuelve a armar con los puntos que quedan.
 */
export function mapaParaCliente(mapa: {
  custodiaId: number;
  numeroGuia: string;
  estado: string;
  puntos: PuntoMapa[];
  rutaPuntos: { id: number; nombre: string; lat: number; lng: number }[];
}) {
  const puntos: PuntoMapaPortal[] = [];
  for (const p of mapa.puntos) {
    // Alerta propia del sistema (marcación atrasada, parada sin justificar): sin evento de campo detrás, no es del cliente.
    if (p.clase === 'ALERTA' && p.intacta !== false) continue;
    let clase: ClasePuntoMapaPortal;
    let etiqueta = p.etiqueta;
    switch (p.clase) {
      case 'ALERTA': // marcación con la carga alterada
      case 'MARCACION_TARDIA':
      case 'MARCACION':
        clase = 'MARCACION';
        etiqueta = 'Marcación';
        break;
      case 'PARADA_NO_AUTORIZADA':
      case 'PARADA':
        clase = 'PARADA';
        etiqueta = 'Parada';
        break;
      case 'INICIO':
      case 'AUTO':
      case 'PUNTO':
      case 'NOVEDAD':
      case 'FIN':
        clase = p.clase;
        break;
      default:
        continue;
    }
    puntos.push({
      clase,
      lat: p.lat,
      lng: p.lng,
      precisionM: p.precisionM,
      en: p.en,
      etiqueta,
    });
  }
  return {
    custodiaId: mapa.custodiaId,
    numeroGuia: mapa.numeroGuia,
    estado: mapa.estado,
    puntos,
    polilinea: puntos.map((p) => [p.lat, p.lng] as [number, number]),
    rutaPuntos: mapa.rutaPuntos.map((r) => ({
      nombre: r.nombre,
      lat: r.lat,
      lng: r.lng,
    })),
  };
}

// ───────────────────────────── Listado de viajes ─────────────────────────────

export const ESTADOS_VIAJE = [
  'LISTO_PARA_CUSTODIAR',
  'EN_CAMINO',
  'LLEGO',
] as const;
export type EstadoViajePortal = (typeof ESTADOS_VIAJE)[number];

export const esEstadoViaje = (v: unknown): v is EstadoViajePortal =>
  typeof v === 'string' && (ESTADOS_VIAJE as readonly string[]).includes(v);

/** «Guayaquil → Machala», o el nombre de la ruta, o las direcciones; vacío si no hay nada. */
export function textoRuta(v: {
  rutaNombre?: string | null;
  ciudadSalida?: string | null;
  ciudadLlegada?: string | null;
  direccionSalida?: string | null;
  direccionLlegada?: string | null;
}): string {
  const origen = (v.ciudadSalida || v.direccionSalida || '').trim();
  const destino = (v.ciudadLlegada || v.direccionLlegada || '').trim();
  if (origen && destino) return `${origen} → ${destino}`;
  return (v.rutaNombre ?? '').trim() || origen || destino;
}

/** Etiquetas de los eventos que el cliente ve en el recorrido (nunca las observaciones internas). */
export const ETIQUETA_NOVEDAD: Record<string, string> = {
  TRAFICO: 'Tráfico',
  RETEN: 'Retén',
  DESVIO: 'Desvío',
  AVERIA: 'Avería',
  ACCIDENTE: 'Accidente',
  OTRO: 'Novedad',
  PARADA: 'Parada',
};

export function etiquetaEventoPortal(e: {
  tipo: string;
  novedadTipo: string | null;
  puntoNombre: string | null;
}): string | null {
  switch (e.tipo) {
    case 'SALIDA':
      return 'Salida';
    case 'LLEGADA':
      return 'Llegada';
    case 'PUNTO':
      return e.puntoNombre?.trim() || 'Punto de control';
    case 'MARCACION':
      return 'Marcación';
    case 'NOVEDAD':
      return ETIQUETA_NOVEDAD[e.novedadTipo ?? ''] ?? 'Novedad';
    default:
      return null; // OBSERVACION y lo demás es interno
  }
}
