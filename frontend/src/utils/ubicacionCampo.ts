/**
 * Ubicación en el celular del custodio (Fase C): permiso del navegador, puntos automáticos y batería.
 *
 * Los puntos automáticos NO van a la cola estricta de `colaCampo.ts`: son muchos, valen poco cada uno y no deben
 * frenar una firma o una llegada si el servidor tarda. Van a un buffer en localStorage (máximo 500, el más viejo se
 * pierde primero) y se suben por lotes de hasta 100 en el envío periódico de la pantalla. Cada punto lleva su
 * `clientUuid`, así que reenviarlo no lo duplica.
 *
 * Límite de la web: el navegador solo da ubicación con la pantalla encendida y la página a la vista.
 */

import type { PermisoUbicacion, UbicacionEnvio } from '../types/custodiaSeguimiento';
import { nuevoUuid } from './colaCampo';
import { esNativo } from './nativoCampo';

export const MAX_BUFFER = 500;
export const MAX_POR_ENVIO = 100;

// ───────────────────────────── Permiso ─────────────────────────────

/** Estado del permiso de ubicación. Navegadores que no pueden consultarlo (algunos iPhone) devuelven «unknown». */
export async function consultarPermisoUbicacion(): Promise<{ permiso: PermisoUbicacion; escuchar: (f: (p: PermisoUbicacion) => void) => () => void }> {
  const sinCambios = () => () => undefined;
  try {
    if (!navigator.permissions?.query) return { permiso: 'unknown', escuchar: sinCambios };
    const r = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
    return {
      permiso: r.state as PermisoUbicacion,
      escuchar: (f) => {
        const alCambiar = () => f(r.state as PermisoUbicacion);
        r.addEventListener('change', alCambiar);
        return () => r.removeEventListener('change', alCambiar);
      },
    };
  } catch {
    return { permiso: 'unknown', escuchar: sinCambios };
  }
}

export type ResultadoPrueba = 'ok' | 'denegado' | 'no_disponible';

/**
 * Pide la ubicación UNA vez para que el navegador muestre su pregunta de permiso. Hay que llamarla desde un toque
 * del custodio (si no, algunos navegadores no preguntan).
 */
export function probarUbicacion(): Promise<ResultadoPrueba> {
  return new Promise((resolver) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) { resolver('no_disponible'); return; }
    let listo = false;
    const fin = (r: ResultadoPrueba) => { if (!listo) { listo = true; resolver(r); } };
    const tope = window.setTimeout(() => fin('no_disponible'), 31_000);
    try {
      navigator.geolocation.getCurrentPosition(
        () => { window.clearTimeout(tope); fin('ok'); },
        (e) => { window.clearTimeout(tope); fin(e.code === 1 ? 'denegado' : 'no_disponible'); },
        { enableHighAccuracy: true, timeout: 30_000, maximumAge: 0 },
      );
    } catch {
      window.clearTimeout(tope);
      fin('no_disponible');
    }
  });
}

// ───────────────────────────── Batería ─────────────────────────────

type NavBateria = Navigator & { getBattery?: () => Promise<{ level: number; addEventListener: (t: 'levelchange', f: () => void) => void }> };

const aPorcentaje = (nivel: number): number | null => {
  const n = Math.round(nivel * 100);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
};

let bateriaCache: number | null = null;
let bateriaIniciada = false;

/** App de Android: lee y sigue la batería en segundo plano, sin que nadie espere su respuesta. */
function seguirBateria(): void {
  if (bateriaIniciada) return;
  bateriaIniciada = true;
  try {
    const nav = navigator as NavBateria;
    void nav.getBattery?.().then((b) => {
      bateriaCache = aPorcentaje(b.level);
      b.addEventListener('levelchange', () => { bateriaCache = aPorcentaje(b.level); });
    }).catch(() => undefined);
  } catch { /* sin batería */ }
}

/** Nivel de batería en porcentaje, o null si el navegador no lo informa (Chrome en Android sí). */
export async function leerBateria(): Promise<number | null> {
  // Con la pantalla apagada la página se congela y `getBattery()` puede no responder hasta que despierte: dentro de la
  // app NUNCA se espera; se devuelve lo último que se supo (se actualiza solo con los eventos de la batería).
  if (esNativo()) { seguirBateria(); return bateriaCache; }
  try {
    const nav = navigator as NavBateria;
    if (!nav.getBattery) return null;
    const b = await nav.getBattery();
    return aPorcentaje(b.level);
  } catch {
    return null;
  }
}

// ───────────────────────────── Buffer de puntos ─────────────────────────────

const K_BUFFER = (viajeId: number) => `campo:ubicaciones:${viajeId}`;
const PREFIJO_BUFFER = 'campo:ubicaciones:';
const memoria = new Map<number, UbicacionEnvio[]>();

export function leerPuntos(viajeId: number): UbicacionEnvio[] {
  try {
    const bruto = localStorage.getItem(K_BUFFER(viajeId));
    if (!bruto) return memoria.get(viajeId) ?? [];
    const l = JSON.parse(bruto);
    return Array.isArray(l) ? (l as UbicacionEnvio[]) : [];
  } catch {
    return memoria.get(viajeId) ?? [];
  }
}

function guardarPuntos(viajeId: number, lista: UbicacionEnvio[]) {
  memoria.set(viajeId, lista);
  try {
    if (lista.length === 0) localStorage.removeItem(K_BUFFER(viajeId));
    else localStorage.setItem(K_BUFFER(viajeId), JSON.stringify(lista));
  } catch { /* sin espacio o sin almacenamiento: quedan en memoria mientras la pantalla siga abierta */ }
}

/** Agrega un punto al buffer (el más viejo sale si pasa de 500) y lo devuelve. */
export function agregarPunto(viajeId: number, p: { lat: number; lng: number; precisionM?: number | null }, tomadaEn = new Date()): UbicacionEnvio {
  const punto: UbicacionEnvio = {
    clientUuid: nuevoUuid(),
    tomadaEn: tomadaEn.toISOString(),
    lat: p.lat,
    lng: p.lng,
    precisionM: p.precisionM === undefined || p.precisionM === null ? null : Math.round(p.precisionM),
  };
  const lista = [...leerPuntos(viajeId), punto];
  guardarPuntos(viajeId, lista.length > MAX_BUFFER ? lista.slice(lista.length - MAX_BUFFER) : lista);
  return punto;
}

/** Quita del buffer los puntos que ya se enviaron (o que el servidor descartó). */
export function quitarPuntos(viajeId: number, uuids: string[]) {
  const fuera = new Set(uuids);
  guardarPuntos(viajeId, leerPuntos(viajeId).filter((p) => !fuera.has(p.clientUuid)));
}

/** Borra los buffers de otros viajes: con la sesión de éste no se podrían enviar y ocupan espacio. */
export function limpiarBuffersAjenos(viajeId: number) {
  try {
    const sobran: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && k.startsWith(PREFIJO_BUFFER) && k !== K_BUFFER(viajeId)) sobran.push(k);
    }
    sobran.forEach((k) => localStorage.removeItem(k));
  } catch { /* sin almacenamiento */ }
  for (const id of Array.from(memoria.keys())) if (id !== viajeId) memoria.delete(id);
}

// ───────────────────────────── Ancla de la parada ─────────────────────────────

const K_ANCLA = (viajeId: number) => `campo:ancla:${viajeId}`;

export function leerAncla(viajeId: number): { desde: number; lat: number; lng: number } | null {
  try {
    const a = JSON.parse(localStorage.getItem(K_ANCLA(viajeId)) ?? 'null');
    return a && typeof a.desde === 'number' && typeof a.lat === 'number' && typeof a.lng === 'number' ? a : null;
  } catch { return null; }
}
export function guardarAncla(viajeId: number, a: { desde: number; lat: number; lng: number } | null) {
  try {
    if (a) localStorage.setItem(K_ANCLA(viajeId), JSON.stringify(a));
    else localStorage.removeItem(K_ANCLA(viajeId));
  } catch { /* sin almacenamiento */ }
}
