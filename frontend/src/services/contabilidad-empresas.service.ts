import { useSyncExternalStore } from 'react';
import { api } from './auth.service';
import { getUserPreference, setUserPreference } from './user.service';

/**
 * Empresas emisoras de Contabilidad (2026-12-14): Gemeseg, Megamont, Adasmeg… Cada una tiene su RUC, certificado y
 * numeración ante el SRI, pero viven dentro de la misma cuenta. Todas las personas con Contabilidad ven todas.
 *
 * Aquí viven TRES cosas, para que cualquier pantalla de Contabilidad las use igual:
 *  1. La API de empresas (lista, alta, edición, activar/desactivar, logo, certificado).
 *  2. El filtro «Empresas» de arriba a la derecha (selección múltiple, recordada por persona): `useEmpresasContab()`.
 *  3. Un interceptor que añade `emisores=1,2` a TODA consulta GET a `/contabilidad/...` cuando el filtro no tiene todas
 *     marcadas. Así listados, dashboards, reportes y descargas (Excel, PDF) respetan el filtro sin tocar cada llamada.
 *     Las pantallas solo tienen que VOLVER A CARGAR cuando cambie `clave` (ver el hook).
 */

export interface CertificadoEmisor {
  nombreArchivo: string | null;
  titular: string | null;
  venceEl: string | null;
  vencido: boolean;
}

export interface Emisor {
  id: number;
  nombre: string;
  pilar: string | null;
  activo: boolean;
  esPrincipal: boolean;
  ambiente: number;
  razonSocial: string;
  nombreComercial: string;
  /** Nombre corto para las columnas «Empresa» (vacío = el nombre completo). */
  nombreCorto: string;
  ruc: string;
  dirMatriz: string;
  dirEstablecimiento: string;
  obligadoContabilidad: boolean;
  contribuyenteEspecial: string;
  contribuyenteRimpe: string;
  agenteRetencion: string;
  establecimiento: string;
  puntoEmision: string;
  siguienteSecuencial: number;
  siguienteNotaCredito: number;
  retEstablecimiento: string;
  retPuntoEmision: string;
  siguienteRetencion: number;
  diasCredito: number;
  certificado: CertificadoEmisor | null;
  tieneLogo: boolean;
  nDocumentos: number;
  completa: boolean;
  faltan: string[];
}

export type EmisorForm = Partial<Omit<Emisor, 'id' | 'activo' | 'esPrincipal' | 'certificado' | 'tieneLogo' | 'nDocumentos' | 'completa' | 'faltan'>>;

const BASE = '/contabilidad/emisores';
export const getEmisores = (): Promise<Emisor[]> => api.get(BASE).then((r) => r.data);
export const crearEmisor = (data: EmisorForm): Promise<Emisor> => api.post(BASE, data).then((r) => r.data);
export const actualizarEmisor = (id: number, data: EmisorForm): Promise<Emisor> => api.put(`${BASE}/${id}`, data).then((r) => r.data);
export const activarEmisor = (id: number, activo: boolean): Promise<Emisor> => api.post(`${BASE}/${id}/${activo ? 'activar' : 'desactivar'}`).then((r) => r.data);
// El api de la app manda JSON por defecto: sin esta cabecera el archivo se pierde antes de salir del navegador.
const MULTIPART = { timeout: 60000, headers: { 'Content-Type': 'multipart/form-data' } };
export const subirLogoEmisor = (id: number, archivo: File): Promise<Emisor> => {
  const fd = new FormData();
  fd.append('archivo', archivo);
  return api.post(`${BASE}/${id}/logo`, fd, MULTIPART).then((r) => r.data);
};
export const quitarLogoEmisor = (id: number): Promise<Emisor> => api.delete(`${BASE}/${id}/logo`).then((r) => r.data);
export const getLogoEmisor = (id: number): Promise<Blob> => api.get(`${BASE}/${id}/logo`, { responseType: 'blob' }).then((r) => r.data);
export const subirCertificadoEmisor = (id: number, archivo: File, clave: string): Promise<Emisor> => {
  const fd = new FormData();
  fd.append('archivo', archivo);
  fd.append('clave', clave);
  return api.post(`${BASE}/${id}/certificado`, fd, MULTIPART).then((r) => r.data);
};
export const quitarCertificadoEmisor = (id: number): Promise<Emisor> => api.delete(`${BASE}/${id}/certificado`).then((r) => r.data);
/** Empresa que se propone al crear un documento: la única marcada en el filtro o la del pilar. */
export const getEmisorSugerido = (pilar?: string | null): Promise<number | null> =>
  api.get(`${BASE}/sugerida`, { params: { ...(pilar ? { pilar } : {}), ...(estado.marcadas ? { emisores: estado.marcadas.join(',') } : {}) } }).then((r) => r.data.emisorId ?? null);

// ───────────── Filtro «Empresas» (compartido por todas las pantallas) ─────────────

interface Estado {
  emisores: Emisor[];
  cargado: boolean;
  /** null = todas marcadas. */
  marcadas: number[] | null;
  /** Aviso de que se limpió un filtro guardado con empresas que ya no existen (se muestra una vez). */
  aviso: string;
}

const CLAVE_PREF = 'columnas:contabilidad-empresas';
const CLAVE_CACHE = 'contab-empresas-filtro';

let estado: Estado = { emisores: [], cargado: false, marcadas: leerCache(), aviso: '' };
const oyentes = new Set<() => void>();
let cargando: Promise<void> | null = null;

function leerCache(): number[] | null {
  try {
    const crudo = localStorage.getItem(CLAVE_CACHE);
    if (!crudo) return null;
    const v = JSON.parse(crudo);
    return Array.isArray(v) && v.every((n) => Number.isInteger(n)) && v.length > 0 ? v : null;
  } catch {
    return null;
  }
}

function publicar(parche: Partial<Estado>) {
  estado = { ...estado, ...parche };
  oyentes.forEach((f) => f());
}

/** Normaliza lo marcado contra las empresas que existen: vacío o todas = null. */
function normalizar(marcadas: number[] | null, emisores: Emisor[]): number[] | null {
  if (!marcadas) return null;
  const validas = emisores.map((e) => e.id).filter((id) => marcadas.includes(id));
  return validas.length === 0 || validas.length === emisores.length ? null : validas;
}

function guardarCache(marcadas: number[] | null) {
  try {
    if (marcadas) localStorage.setItem(CLAVE_CACHE, JSON.stringify(marcadas));
    else localStorage.removeItem(CLAVE_CACHE);
  } catch {
    /* sin caché local: se recuerda solo en la cuenta */
  }
}

export function recargarEmisores(): Promise<void> {
  const p = getEmisores()
    .then(async (emisores) => {
      // La primera vez, lo recordado en la cuenta manda sobre la caché del navegador.
      let marcadas = estado.marcadas;
      if (!estado.cargado) {
        try {
          const guardado = await getUserPreference(CLAVE_PREF);
          if (guardado) marcadas = guardado.includes('todas') ? null : guardado.map(Number).filter((n) => Number.isInteger(n));
        } catch {
          /* se queda con la caché local */
        }
      }
      const n = normalizar(marcadas, emisores);
      // Si lo guardado traía empresas que ya no existen, se limpia (vuelven todas, o quedan solo las que sí existen) y se avisa.
      const existentes = new Set(emisores.map((e) => e.id));
      const habiaInvalidas = !!marcadas && marcadas.some((id) => !existentes.has(id));
      let aviso = '';
      if (habiaInvalidas) {
        aviso = n
          ? 'El filtro de Empresas traía una empresa que ya no existe: se quitó y se muestran solo las que siguen.'
          : 'El filtro de Empresas guardado ya no aplicaba: se muestran todas las empresas.';
        setUserPreference(CLAVE_PREF, n ? n.map(String) : ['todas']).catch(() => { /* ya quedó corregido en pantalla */ });
      }
      guardarCache(n);
      publicar({ emisores, cargado: true, marcadas: n, aviso });
    })
    .catch(() => {
      // Sin respuesta: la pantalla sigue con lo que tenga; las consultas no llevan filtro (muestran todo).
      publicar({ cargado: true });
    });
  return p;
}

/** Descarta el aviso de filtro limpiado (ya se mostró). */
export function descartarAvisoEmpresas() {
  if (estado.aviso) publicar({ aviso: '' });
}

/** Marca las empresas que se quieren VER (vacío = todas). Se recuerda en la cuenta. */
export function marcarEmpresas(ids: number[]) {
  const n = normalizar(ids, estado.emisores);
  guardarCache(n);
  publicar({ marcadas: n });
  setUserPreference(CLAVE_PREF, n ? n.map(String) : ['todas']).catch(() => {
    /* ya se aplicó en pantalla; si la cuenta no responde queda en este navegador */
  });
}

function suscribir(f: () => void) {
  oyentes.add(f);
  return () => { oyentes.delete(f); };
}

/** Lo marcado hoy en el filtro, para el interceptor (null = todas). */
export const empresasMarcadas = () => estado.marcadas;

export interface EmpresasContab {
  /** Todas las empresas emisoras (activas o no). */
  emisores: Emisor[];
  /** Solo las activas: las que se pueden elegir al crear un documento. */
  activos: Emisor[];
  cargado: boolean;
  /** Ids marcados en el filtro (todas si no se eligió ninguna en especial). */
  ids: number[];
  todas: boolean;
  /** Cambia cuando cambia el filtro: ponla en las dependencias del `useEffect` que carga los datos. */
  clave: string;
  /** Hay más de una empresa marcada: los listados muestran la columna «Empresa». */
  variasMarcadas: boolean;
  /** Nombre de una empresa por su id (para las columnas «Empresa»). */
  nombreDe: (id: number | null | undefined) => string;
  recargar: () => Promise<void>;
  aviso: string;
}

/**
 * Nombre para mostrar en una columna «Empresa»: el nombre corto de la empresa si lo tiene; si no, el completo.
 * Recibe el nombre completo que trae cada fila (`emisorNombre`).
 */
export function empresaCorta(nombre: string | null | undefined): string {
  if (!nombre) return '';
  const e = estado.emisores.find((x) => x.nombre === nombre);
  return e?.nombreCorto || nombre;
}

export function useEmpresasContab(): EmpresasContab {
  const e = useSyncExternalStore(suscribir, () => estado);
  if (!e.cargado && !cargando) {
    cargando = recargarEmisores().finally(() => { cargando = null; });
  }
  const todosIds = e.emisores.map((x) => x.id);
  const ids = e.marcadas ?? todosIds;
  return {
    emisores: e.emisores,
    activos: e.emisores.filter((x) => x.activo),
    cargado: e.cargado,
    ids,
    todas: !e.marcadas,
    clave: e.marcadas ? e.marcadas.join(',') : '',
    variasMarcadas: ids.length > 1,
    nombreDe: (id) => e.emisores.find((x) => x.id === id)?.nombre ?? '',
    recargar: recargarEmisores,
    aviso: e.aviso,
  };
}

// Interceptor: todo GET a /contabilidad lleva `emisores=…` si el filtro no tiene todas las empresas marcadas.
const marca = '__contabEmpresasInterceptor';
if (!(api as unknown as Record<string, unknown>)[marca]) {
  (api as unknown as Record<string, unknown>)[marca] = true;
  api.interceptors.request.use(async (config) => {
    const url = config.url ?? '';
    // Las primeras consultas esperan a saber qué empresas hay marcadas (lo recordado en la cuenta): así la lista que llega
    // primero ya viene filtrada y no puede pisar, al llegar tarde, a la que se pidió con el filtro bueno.
    if (!estado.cargado && url.startsWith('/contabilidad') && !url.startsWith(BASE)) {
      if (!cargando) cargando = recargarEmisores().finally(() => { cargando = null; });
      await cargando;
    }
    const sel = estado.marcadas;
    if ((config.method ?? 'get') === 'get' && sel && url.startsWith('/contabilidad') && !url.startsWith(BASE)) {
      const params = (config.params ?? {}) as Record<string, unknown>;
      if (params.emisores === undefined) config.params = { ...params, emisores: sel.join(',') };
    }
    return config;
  });
}
