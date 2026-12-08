// Reglas puras de la app del guardia (2026-12-07): tokens, PIN, validación de lo que manda el celular y textos.
// Copia del patrón de Custodias en campo (custodias-campo-seguridad.util.ts) en archivo propio: los guardias tienen sus
// propias tablas y la app del custodio la mantiene otro equipo. Sin base de datos.

import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'crypto';

export const PREFIJO_TOKEN_CELULAR = 'gd_';
export const PREFIJO_TOKEN_SESION = 'gs_';
export const MAX_FOTO_BYTES = 1.5 * 1024 * 1024;

export const TIPOS_REGISTRO = [
  'LLEGADA',
  'SALIDA',
  'NOVEDAD',
  'RONDA',
  'VISITA_ENTRADA',
  'VISITA_SALIDA',
  'VEHICULO_ENTRADA',
  'VEHICULO_SALIDA',
  'ENTREGA_TURNO',
  'RECEPCION_TURNO',
  'CONSIGNA_LEIDA',
  'PANICO',
] as const;
export type TipoRegistro = (typeof TIPOS_REGISTRO)[number];
export const esTipoRegistro = (v: unknown): v is TipoRegistro => typeof v === 'string' && (TIPOS_REGISTRO as readonly string[]).includes(v);

/** Categorías que el guardia elige en una novedad (las mismas de la bitácora en papel, sin «entrega de turno»). */
export const CATEGORIAS_APP = ['SIN_NOVEDAD', 'ACCESO', 'VEHICULOS', 'RONDA', 'EQUIPOS', 'INCIDENTE', 'OTRO'] as const;
export const esCategoriaApp = (v: unknown): v is (typeof CATEGORIAS_APP)[number] =>
  typeof v === 'string' && (CATEGORIAS_APP as readonly string[]).includes(v);

export const TIPOS_PANICO = ['PANICO', 'INTRUSION', 'ROBO', 'FUEGO', 'HERIDO', 'APOYO'] as const;
export type TipoPanico = (typeof TIPOS_PANICO)[number];
export const esTipoPanico = (v: unknown): v is TipoPanico => typeof v === 'string' && (TIPOS_PANICO as readonly string[]).includes(v);
export const ETIQUETA_PANICO: Record<TipoPanico, string> = {
  PANICO: 'Pánico',
  INTRUSION: 'Intrusión',
  ROBO: 'Robo',
  FUEGO: 'Fuego',
  HERIDO: 'Persona herida',
  APOYO: 'Necesito apoyo',
};

export const MOTIVOS_SIN_UBICACION = ['PERMISO_NEGADO', 'NO_DISPONIBLE', 'TIEMPO_AGOTADO', 'NO_SOPORTADO'] as const;

/**
 * Aviso de una línea (2026-12-08). Texto sin revisión legal formal: si el asesor lo cambia, se sube la versión y todos
 * lo vuelven a aceptar una vez.
 */
export const VERSION_CONSENTIMIENTO_GUARDIA = '2026-12-08';
export const TEXTO_CONSENTIMIENTO_GUARDIA =
  'Al continuar aceptas el uso de esta app y de la ubicación del celular durante tu turno, según tu contrato con Gemeseg.';

// ───────────────────────────── Tokens ─────────────────────────────

export const hashearToken = (valor: string): string => createHash('sha256').update(valor).digest('hex');
export const generarTokenCelular = (): string => `${PREFIJO_TOKEN_CELULAR}${randomBytes(32).toString('base64url')}`;
export const generarTokenSesion = (): string => `${PREFIJO_TOKEN_SESION}${randomBytes(32).toString('base64url')}`;

export function tokenCelularDeCabecera(cabecera: unknown): string | null {
  if (typeof cabecera !== 'string') return null;
  const m = /^Bearer\s+(gd_[A-Za-z0-9_-]{20,100})$/.exec(cabecera.trim());
  return m ? m[1] : null;
}

export function tokenSesionDeCabecera(cabecera: unknown): string | null {
  const valor = Array.isArray(cabecera) ? cabecera[0] : cabecera;
  if (typeof valor !== 'string') return null;
  const m = /^(gs_[A-Za-z0-9_-]{20,100})$/.exec(valor.trim());
  return m ? m[1] : null;
}

// ───────────────────────────── PIN ─────────────────────────────

const SCRYPT_LARGO = 32;
const derivar = (pin: string, sal: Buffer): Promise<Buffer> =>
  new Promise((resolver, rechazar) => {
    scrypt(pin, sal, SCRYPT_LARGO, (err, clave) => (err ? rechazar(err) : resolver(clave)));
  });

export const esPinValido = (v: unknown): v is string => typeof v === 'string' && /^\d{4}$/.test(v);

/** Rechaza 4 dígitos iguales y escaleras (1234, 4321, 7890…). Devuelve el mensaje o null. */
export function motivoPinDebil(pin: unknown): string | null {
  if (!esPinValido(pin)) return 'El PIN debe tener exactamente 4 números.';
  const d = pin.split('').map(Number);
  if (d.every((x) => x === d[0])) return 'Ese PIN es muy fácil de adivinar (los 4 números iguales). Elige otro.';
  const sube = d.every((x, i) => i === 0 || x === (d[i - 1] + 1) % 10);
  const baja = d.every((x, i) => i === 0 || x === (d[i - 1] + 9) % 10);
  if (sube || baja) return 'Ese PIN es muy fácil de adivinar (números seguidos, como 1234). Elige otro.';
  return null;
}

export function generarPinSeguro(): string {
  for (let i = 0; i < 50; i++) {
    const pin = String(randomInt(0, 10000)).padStart(4, '0');
    if (!motivoPinDebil(pin)) return pin;
  }
  return '7351';
}

export async function hashearPin(pin: string): Promise<string> {
  const sal = randomBytes(16);
  const clave = await derivar(pin, sal);
  return `${sal.toString('hex')}:${clave.toString('hex')}`;
}

export async function verificarPin(pin: string, guardado: string): Promise<boolean> {
  const [salHex, hashHex] = (guardado ?? '').split(':');
  if (!salHex || !hashHex || !/^[0-9a-f]+$/i.test(salHex) || !/^[0-9a-f]+$/i.test(hashHex)) return false;
  const esperado = Buffer.from(hashHex, 'hex');
  if (esperado.length !== SCRYPT_LARGO) return false;
  const obtenido = await derivar(pin, Buffer.from(salHex, 'hex'));
  return timingSafeEqual(esperado, obtenido);
}

export const HASH_PIN_FALSO = `${'00'.repeat(16)}:${'00'.repeat(SCRYPT_LARGO)}`;

// ───────────────────────────── Cédula y textos ─────────────────────────────

export const normalizarCedula = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, '').toUpperCase() : '');

/** Cédula real (10 dígitos o pasaporte de 5 a 20); nunca una clave interna ID-/TEMP-/SC-. */
export function esCedulaConPin(v: unknown): boolean {
  const c = normalizarCedula(v);
  return !!c && !/^(ID|TEMP|SC)-/.test(c) && /^[A-Z0-9-]{5,20}$/.test(c);
}

export const texto = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export const textoOpcional = (v: unknown, max: number): string | null => texto(v, max) || null;

const UUID_RE = /^[A-Za-z0-9-]{8,64}$/;
export const esClientUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

export function coordenada(v: unknown, limite: number): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > limite) return null;
  return Math.round(v * 1e6) / 1e6;
}
export function precision(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100000 ? Math.round(v) : null;
}

export function fechaDe(v: unknown): Date | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export const esJpeg = (b: Buffer): boolean => b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
export const esPng = (b: Buffer): boolean => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

export const claveFotoGuardia = (companyId: number, puestoId: number, uuid: string, png: boolean) =>
  `guardia/${companyId}/${puestoId}/${uuid}.${png ? 'png' : 'jpg'}`;

// ───────────────────────────── QR de rondas ─────────────────────────────

/** Sin letras que se confunden al escribirlas a mano (0/O, 1/I/L). */
const ALFABETO_QR = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const PREFIJO_QR_RONDA = 'GRD-R:';

export function generarCodigoPunto(): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += ALFABETO_QR[randomInt(0, ALFABETO_QR.length)];
  return s;
}

/** Lo leído del QR o escrito a mano → código del punto (sin prefijo, mayúsculas, sin espacios ni guiones sueltos). */
export function normalizarCodigoPunto(v: unknown): string {
  if (typeof v !== 'string') return '';
  let c = v.trim().toUpperCase();
  if (c.startsWith(PREFIJO_QR_RONDA)) c = c.slice(PREFIJO_QR_RONDA.length);
  return c.replace(/[\s-]+/g, '').slice(0, 20);
}

// ───────────────────────────── Resumen de una línea ─────────────────────────────

const ETIQUETA_CATEGORIA_APP: Record<string, string> = {
  SIN_NOVEDAD: 'Sin novedad',
  ACCESO: 'Acceso',
  VEHICULOS: 'Vehículos',
  RONDA: 'Ronda',
  EQUIPOS: 'Equipos',
  INCIDENTE: 'Incidente',
  OTRO: 'Novedad',
};

/** Texto corto para listas (app y oficina). */
export function resumenRegistro(r: { tipo: string; categoria: string | null; texto: string | null; datos: Record<string, unknown> | null }): string {
  const d = r.datos ?? {};
  const t = (r.texto ?? '').replace(/\s+/g, ' ').trim();
  const corto = (s: string, n = 80) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  const conTexto = (base: string) => (t ? `${base}: ${corto(t)}` : base);
  switch (r.tipo) {
    case 'LLEGADA': {
      const est = d.estado === 'TARDE' ? ` · tarde ${d.minutos ?? ''} min` : d.estado === 'A_TIEMPO' ? ' · a tiempo' : '';
      const lugar = d.sinUbicacion ? ' · sin ubicación' : d.dentroDelRadio === false ? ' · fuera del puesto' : d.dentroDelRadio === true ? ' · en el puesto' : '';
      return `Llegó al puesto${est}${lugar}`;
    }
    case 'SALIDA':
      return 'Salió del puesto';
    case 'NOVEDAD':
      return conTexto(ETIQUETA_CATEGORIA_APP[r.categoria ?? 'OTRO'] ?? 'Novedad');
    case 'RONDA':
      return conTexto(`Ronda · ${String(d.puntoNombre ?? 'punto')}${d.dentroDelRadio === false ? ' (lejos del punto)' : ''}`);
    case 'VISITA_ENTRADA':
      return `Entró visita: ${corto(String(d.nombre ?? ''), 40)}${d.destino ? ` → ${corto(String(d.destino), 30)}` : ''}`;
    case 'VISITA_SALIDA':
      return `Salió visita: ${corto(String(d.nombre ?? ''), 40)}`;
    case 'VEHICULO_ENTRADA':
      return `Entró vehículo ${String(d.placa ?? '')}${d.conductor ? ` · ${corto(String(d.conductor), 30)}` : ''}`;
    case 'VEHICULO_SALIDA':
      return `Salió vehículo ${String(d.placa ?? '')}`;
    case 'ENTREGA_TURNO':
      if (Array.isArray(d.checklist) && t) return `Entregó el turno: ${corto(t, 160)}`;
      return conTexto('Entregó el turno');
    // Con lista de relevo, el texto ya es el resumen («Recibió 11/12 · falta: linterna»): no se repite el encabezado.
    case 'RECEPCION_TURNO':
      if (Array.isArray(d.checklist) && t) return corto(t, 160);
      return conTexto(d.conObservacion ? 'Recibió el turno con observación' : 'Recibió el turno');
    case 'CONSIGNA_LEIDA':
      return `Leyó la consigna «${corto(String(d.consignaTitulo ?? ''), 50)}»`;
    case 'PANICO':
      return conTexto(`ALERTA: ${ETIQUETA_PANICO[(d.tipoPanico as TipoPanico) ?? 'PANICO'] ?? 'Pánico'}`);
    default:
      return conTexto(r.tipo);
  }
}
