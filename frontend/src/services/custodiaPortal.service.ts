import axios from 'axios';
import type {
  DefinirContrasenaRequest,
  EmpresaPortal,
  EnCursoPortalResponse,
  FotoPortal,
  IngresarPortalRequest,
  MapaPortal,
  OlvideRequest,
  OlvideResponse,
  PerfilPortal,
  ProcedimientoPortal,
  SesionPortal,
  ValidarEnlaceResponse,
  ViajePortalDetalle,
  ViajesPortalQuery,
  ViajesPortalResponse,
} from '../types/custodiaPortal';

/**
 * Portal de clientes de Custodias (`/portal-custodias/*`). Tiene SU PROPIA instancia de Axios y SU PROPIO token (`cp_…`):
 * nunca usa el JWT de la app ni su interceptor, y un 401 aquí lleva a /portal/ingresar, jamás a /login. Así una persona
 * de la oficina y un cliente pueden abrir el mismo navegador sin que se mezclen las sesiones.
 */

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000';

const CLAVE_TOKEN = 'portalCustodiasToken';
const CLAVE_PERFIL = 'portalCustodiasPerfil';
const CLAVE_AVISO = 'portalCustodiasAviso';

const portal = axios.create({
  baseURL: `${API_URL}/portal-custodias`,
  headers: { 'Content-Type': 'application/json' },
});

// Rutas donde un 401 significa «datos incorrectos», no «sesión vencida».
const RUTAS_SIN_SESION = ['/ingresar', '/definir-contrasena', '/olvide'];

portal.interceptors.request.use((config) => {
  const token = tokenPortal();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

portal.interceptors.response.use(
  (r) => r,
  (error) => {
    const url: string = error?.config?.url || '';
    if (error?.response?.status === 401 && !RUTAS_SIN_SESION.some((r) => url.startsWith(r)) && tokenPortal()) {
      cerrarSesionLocalPortal('Tu sesión terminó. Vuelve a ingresar para continuar.');
      const slug = perfilGuardadoPortal()?.empresa.slug;
      if (!window.location.pathname.startsWith('/portal/ingresar')) {
        window.location.assign(`/portal/ingresar${slug ? `?empresa=${encodeURIComponent(slug)}` : ''}`);
      }
    }
    return Promise.reject(error);
  },
);

// ───────────────────────────── Sesión guardada ─────────────────────────────

export function tokenPortal(): string | null {
  try { return localStorage.getItem(CLAVE_TOKEN); } catch { return null; }
}

export function hayTokenPortal(): boolean {
  return !!tokenPortal();
}

export function perfilGuardadoPortal(): PerfilPortal | null {
  try {
    const raw = localStorage.getItem(CLAVE_PERFIL);
    return raw ? (JSON.parse(raw) as PerfilPortal) : null;
  } catch { return null; }
}

export function guardarSesionPortal(s: SesionPortal) {
  try {
    localStorage.setItem(CLAVE_TOKEN, s.token);
    localStorage.setItem(CLAVE_PERFIL, JSON.stringify(s.perfil));
    sessionStorage.removeItem(CLAVE_AVISO);
  } catch { /* sin almacenamiento (ventana privada): la sesión dura mientras no se recargue */ }
}

export function guardarPerfilPortal(p: PerfilPortal) {
  try { localStorage.setItem(CLAVE_PERFIL, JSON.stringify(p)); } catch { /* idem */ }
}

/** Borra el token y el perfil de este navegador (no avisa al servidor: para eso está `salirPortal`). */
export function cerrarSesionLocalPortal(aviso?: string) {
  try {
    localStorage.removeItem(CLAVE_TOKEN);
    localStorage.removeItem(CLAVE_PERFIL);
    if (aviso) sessionStorage.setItem(CLAVE_AVISO, aviso);
  } catch { /* idem */ }
}

/** El aviso que dejó un cierre de sesión forzado (se lee una sola vez). */
export function tomarAvisoPortal(): string {
  try {
    const a = sessionStorage.getItem(CLAVE_AVISO) || '';
    sessionStorage.removeItem(CLAVE_AVISO);
    return a;
  } catch { return ''; }
}

// ───────────────────────────── Mensajes de error ─────────────────────────────

/**
 * Mensaje corto para la persona. El servidor manda en `message` un texto en español para los errores que la persona
 * puede corregir (400, 401, 404, 429); cualquier otra cosa (caída, red) se reemplaza por el general: nunca se muestra
 * algo técnico.
 */
export function mensajePortal(err: unknown, general: string): string {
  const r = (err as { response?: { status?: number; data?: { message?: unknown } } })?.response;
  if (!r) return 'No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.';
  const m = r.data?.message;
  const ok = r.status === 400 || r.status === 401 || r.status === 404 || r.status === 429;
  if (ok && typeof m === 'string' && m.trim()) return m;
  if (ok && Array.isArray(m) && typeof m[0] === 'string') return m[0];
  return general;
}

/** Igual que `mensajePortal`, para una petición que pedía un blob: el cuerpo del error también llega como blob y se lee antes. */
export async function mensajePortalBlob(err: unknown, general: string): Promise<string> {
  const resp = (err as { response?: { status?: number; data?: unknown } })?.response;
  if (resp?.data instanceof Blob) {
    try {
      return mensajePortal({ response: { status: resp.status, data: JSON.parse(await resp.data.text()) } }, general);
    } catch { return general; }
  }
  return mensajePortal(err, general);
}

// ───────────────────────────── Marca antes de entrar ─────────────────────────────

/**
 * La marca de la empresa por su slug (el que viaja en `?empresa=` de los enlaces), para pintar logo y colores antes de
 * que la persona entre. Es una ruta pública: va con una instancia sin token.
 */
export async function getEmpresaPublicaPortal(slug: string): Promise<EmpresaPortal> {
  const r = await axios.get(`${API_URL}/companies/slug/${encodeURIComponent(slug)}`);
  const c = r.data as {
    name: string; slug: string; logoUrl: string | null;
    primaryColor: string; secondaryColor: string; accentColor: string; bgColor: string; textColor: string;
  };
  return {
    nombre: c.name, slug: c.slug, logoUrl: c.logoUrl,
    primaryColor: c.primaryColor, secondaryColor: c.secondaryColor, accentColor: c.accentColor,
    bgColor: c.bgColor, textColor: c.textColor,
  };
}

// ───────────────────────────── Entrar y contraseña ─────────────────────────────

export const ingresarPortal = (datos: IngresarPortalRequest) =>
  portal.post('/ingresar', datos).then((r) => r.data as SesionPortal);

export const validarEnlacePortal = (token: string) =>
  portal.post('/definir-contrasena/validar', { token }).then((r) => r.data as ValidarEnlaceResponse);

export const definirContrasenaPortal = (datos: DefinirContrasenaRequest) =>
  portal.post('/definir-contrasena', datos).then((r) => r.data as SesionPortal);

export const olvidePortal = (datos: OlvideRequest) =>
  portal.post('/olvide', datos).then((r) => r.data as OlvideResponse);

export const salirPortal = () => portal.post('/salir').then((r) => r.data as { ok: boolean });

export const getYoPortal = () => portal.get('/yo').then((r) => r.data as PerfilPortal);

// ───────────────────────────── Viajes ─────────────────────────────

export const getEnCursoPortal = () => portal.get('/en-curso').then((r) => r.data as EnCursoPortalResponse);

export const getViajesPortal = (q: ViajesPortalQuery = {}) =>
  portal.get('/viajes', { params: q }).then((r) => r.data as ViajesPortalResponse);

export const getViajePortal = (id: number) => portal.get(`/viajes/${id}`).then((r) => r.data as ViajePortalDetalle);

export const getMapaPortal = (id: number) => portal.get(`/viajes/${id}/mapa`).then((r) => r.data as MapaPortal);

export const getFotosPortal = (id: number) => portal.get(`/viajes/${id}/fotos`).then((r) => r.data as FotoPortal[]);

// Las fotos y los PDF piden el token en la cabecera: se bajan como blob y se muestran con una dirección local.
export const getFotoBlobPortal = (id: number, fotoId: number, miniatura: boolean) =>
  portal
    .get(`/viajes/${id}/fotos/${fotoId}`, { params: miniatura ? { miniatura: 1 } : undefined, responseType: 'blob' })
    .then((r) => r.data as Blob);

export const getPdfViajePortal = (id: number, tipo: 'guia' | 'trazabilidad') =>
  portal.get(`/viajes/${id}/${tipo}.pdf`, { responseType: 'blob' }).then((r) => new Blob([r.data], { type: 'application/pdf' }));

// ───────────────────────────── Procedimientos ─────────────────────────────

export const getProcedimientosPortal = () =>
  portal.get('/procedimientos').then((r) => r.data as ProcedimientoPortal[]);

export const getArchivoProcedimientoPortal = (id: number) =>
  portal.get(`/procedimientos/${id}/archivo`, { responseType: 'blob' }).then((r) => r.data as Blob);
