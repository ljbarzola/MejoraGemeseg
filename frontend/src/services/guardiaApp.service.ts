import axios from 'axios';
import type { EstadoCelularGuardia, PantallaGuardia, RegistroEnvio, ResultadoRegistro, SesionGuardia } from '../types/guardia';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

/**
 * App del guardia (`/guardia`). Instancia propia, SIN el interceptor de la sesión de la app de oficina: el celular se
 * identifica con su token (`gd_…`, Authorization) y el guardia con el de su sesión (`gs_…`, X-Sesion-Guardia).
 * Copia el patrón de la pantalla del custodio sin tocar sus archivos.
 */
const guardiaApi = axios.create({ baseURL: API_URL, timeout: 30_000 });

const K_CELULAR = 'guardia:celular';
const K_SESION = 'guardia:sesion';
const K_PANTALLA = 'guardia:pantalla';

function leer(clave: string): string | null {
  try { return localStorage.getItem(clave); } catch { return null; }
}
function escribir(clave: string, valor: string | null) {
  try {
    if (valor === null) localStorage.removeItem(clave);
    else localStorage.setItem(clave, valor);
  } catch { /* sin almacenamiento: pedirá el código de nuevo */ }
}

export const tokenCelularGuardia = () => leer(K_CELULAR);
export const guardarTokenCelularGuardia = (t: string | null) => escribir(K_CELULAR, t);

export interface SesionGuardadaGuardia { token: string; nombre: string; cedula: string }
export function sesionGuardadaGuardia(): SesionGuardadaGuardia | null {
  const bruto = leer(K_SESION);
  if (!bruto) return null;
  try {
    const s = JSON.parse(bruto);
    return s && typeof s.token === 'string' && typeof s.cedula === 'string' ? (s as SesionGuardadaGuardia) : null;
  } catch { return null; }
}
export const guardarSesionGuardia = (s: SesionGuardadaGuardia | null) => escribir(K_SESION, s ? JSON.stringify(s) : null);

/** Última pantalla vista (por cédula), para abrir sin señal. */
export interface PantallaGuardada { cedula: string; pantalla: PantallaGuardia; guardadaEn: number }
export function leerPantallaGuardada(cedula: string): PantallaGuardia | null {
  const bruto = leer(K_PANTALLA);
  if (!bruto) return null;
  try {
    const p = JSON.parse(bruto) as PantallaGuardada;
    return p.cedula === cedula ? p.pantalla : null;
  } catch { return null; }
}
export const guardarPantalla = (cedula: string, pantalla: PantallaGuardia | null) =>
  escribir(K_PANTALLA, pantalla ? JSON.stringify({ cedula, pantalla, guardadaEn: Date.now() } satisfies PantallaGuardada) : null);

function cabeceras(conSesion: boolean): Record<string, string> {
  const h: Record<string, string> = {};
  const t = tokenCelularGuardia();
  if (t) h.Authorization = `Bearer ${t}`;
  if (conSesion) {
    const s = sesionGuardadaGuardia();
    if (s) h['X-Sesion-Guardia'] = s.token;
  }
  return h;
}

// ---- Errores ----

export type ClaseErrorGuardia = 'sin_red' | 'reintentar' | 'no_autorizado' | 'rechazado';
export interface ErrorGuardia { clase: ClaseErrorGuardia; mensaje: string; status?: number }

/** El servidor manda mensajes cortos en español en los 4xx; en cualquier otro caso, uno general (nunca el crudo). */
export function mensajeServidorGuardia(err: unknown, general: string): string {
  const m = (err as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  if (typeof m === 'string' && m.trim() && m.length <= 240) return m;
  if (Array.isArray(m) && typeof m[0] === 'string') return m.join(' ').slice(0, 240);
  return general;
}

export function clasificarErrorGuardia(err: unknown, general = 'No se pudo completar. Inténtalo de nuevo.'): ErrorGuardia {
  const r = (err as { response?: { status?: number } })?.response;
  const status = r?.status;
  if (!r) return { clase: 'sin_red', mensaje: 'Sin señal. Se enviará cuando haya conexión.' };
  if (status === 401) return { clase: 'no_autorizado', mensaje: mensajeServidorGuardia(err, 'La sesión ya no es válida.'), status };
  if (status === 408 || status === 429 || (status && status >= 500)) {
    return { clase: 'reintentar', mensaje: 'El servidor no responde ahora. Se intentará de nuevo.', status };
  }
  return { clase: 'rechazado', mensaje: mensajeServidorGuardia(err, general), status };
}

// ---- API ----

export const vincularCelularGuardia = (codigo: string) =>
  guardiaApi.post('/guardia/app/vincular', { codigo }).then((r) => r.data as { token: string; nombre: string });

export const getEstadoGuardia = () =>
  guardiaApi.get('/guardia/app/estado', { headers: cabeceras(true) }).then((r) => r.data as EstadoCelularGuardia);

export const abrirSesionGuardia = (cedula: string, pin: string) =>
  guardiaApi.post('/guardia/app/sesion', { cedula, pin }, { headers: cabeceras(false) }).then((r) => r.data as SesionGuardia);

export const cerrarSesionGuardia = () =>
  guardiaApi.post('/guardia/app/sesion/cerrar', {}, { headers: cabeceras(true) }).then((r) => r.data);

export const aceptarConsentimientoGuardia = (version: string) =>
  guardiaApi.post('/guardia/app/consentimiento', { version }, { headers: cabeceras(true) }).then((r) => r.data);

export const getPantallaGuardia = () =>
  guardiaApi.get('/guardia/app/turno', { headers: cabeceras(true) }).then((r) => r.data as PantallaGuardia);

/** Un registro (con foto opcional). Multipart: `datos` = JSON del registro, `foto` = JPEG ya comprimido. */
export function enviarRegistroGuardia(datos: RegistroEnvio, foto?: Blob | null): Promise<ResultadoRegistro> {
  const fd = new FormData();
  fd.append('datos', JSON.stringify(datos));
  if (foto) fd.append('foto', foto, 'foto.jpg');
  return guardiaApi.post('/guardia/app/registros', fd, { headers: cabeceras(true), timeout: 60_000 }).then((r) => r.data as ResultadoRegistro);
}
