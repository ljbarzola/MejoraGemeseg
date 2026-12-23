import { useCallback, useEffect, useRef, useState } from 'react';
import { ORDEN_ESTADO_VIAJE, etiquetaEstadoViaje, type ClaveEstadoViaje } from '../../../utils/estadoViaje';

// Textos y colores de los viajes en el portal del cliente (las palabras que ve la persona, no los códigos internos).

// «Programado» y «Listo para salir» son el mismo estado guardado (LISTO_PARA_CUSTODIAR): se separan por la hora de salida
// (`utils/estadoViaje.ts`). Aquí los colores van sólidos porque la insignia del portal lleva texto blanco.
const COLOR_CLAVE_PORTAL: Record<ClaveEstadoViaje, string> = { PROGRAMADO: '#12375f', LISTO: '#b45309', EN_CAMINO: '#3b82f6', LLEGO: '#22a05a', ANULADO: '#9b2c2c' };
/** Opciones del filtro de estado (por la etiqueta calculada, no por el estado guardado). */
export const ORDEN_ESTADOS_PORTAL: string[] = ORDEN_ESTADO_VIAJE;

/** El texto y el color de la insignia de un viaje: «Programado · sale HH:MM», «Listo para salir», «En camino» o «Llegó». */
export function estadoPortal(estado: string, fechaHoraSalida: string | null | undefined, ahora: number | Date = Date.now()) {
  const e = etiquetaEstadoViaje(estado, fechaHoraSalida, ahora);
  return { clave: e.clave, texto: e.texto, corto: e.corto, color: COLOR_CLAVE_PORTAL[e.clave] };
}

export const ETIQUETA_TIPO_PORTAL: Record<string, string> = { HACIENDA: 'Hacienda', PUERTO: 'Contenedores', VIP: 'VIP' };
export const ORDEN_TIPOS_PORTAL = ['HACIENDA', 'PUERTO', 'VIP'];

export const ETIQUETA_MOMENTO_PORTAL: Record<string, string> = {
  SALIDA: 'Salida',
  PUNTO: 'Puntos de control',
  NOVEDAD: 'Incidentes',
  MARCACION: 'Marcaciones',
  SELLO: 'Sellos',
  CARGA: 'Carga',
  LLEGADA: 'Llegada',
  LIBRE: 'Otras fotos',
};
export const ORDEN_MOMENTOS_PORTAL = ['SALIDA', 'PUNTO', 'MARCACION', 'NOVEDAD', 'SELLO', 'CARGA', 'LLEGADA', 'LIBRE'];

/** «hace 5 min», «hace 2 h», «hace 3 días» respecto a `ahora` (la hora del servidor, para no depender del reloj del equipo). */
export function haceTexto(iso: string | null | undefined, ahora: string | number | Date): string {
  if (!iso) return '';
  const seg = Math.round((new Date(ahora).getTime() - new Date(iso).getTime()) / 1000);
  if (!Number.isFinite(seg)) return '';
  if (seg < 45) return 'hace un momento';
  const min = Math.round(seg / 60);
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return `hace ${d} ${d === 1 ? 'día' : 'días'}`;
}

/**
 * Corre `cargar` ya y luego cada `cadaMs`, SOLO mientras la pestaña está a la vista. Al volver a la pestaña
 * refresca de inmediato. `cargar` debe ser estable (useCallback).
 */
export function useRefrescoVisible(cargar: () => void, cadaMs: number, activo = true) {
  useEffect(() => {
    if (!activo) return;
    cargar();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') cargar(); }, cadaMs);
    const alVolver = () => { if (document.visibilityState === 'visible') cargar(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', alVolver); };
  }, [cargar, cadaMs, activo]);
}

/**
 * Una dirección local (`blob:`) para algo que solo se puede pedir con el token en la cabecera (fotos, archivos).
 * Se libera al cambiar o al salir de la pantalla.
 */
export function useBlobUrl(pedir: () => Promise<Blob>, clave: string) {
  const [estado, setEstado] = useState<{ url: string | null; fallo: boolean }>({ url: null, fallo: false });
  // Siempre la última función, sin volver a pedir en cada pintado: lo que dispara la petición es la clave.
  const pedirRef = useRef(pedir);
  pedirRef.current = pedir;
  useEffect(() => {
    let vigente = true;
    let url: string | null = null;
    setEstado({ url: null, fallo: false });
    pedirRef.current()
      .then((b) => {
        url = URL.createObjectURL(b);
        if (vigente) setEstado({ url, fallo: false });
        else URL.revokeObjectURL(url);
      })
      .catch(() => { if (vigente) setEstado({ url: null, fallo: true }); });
    return () => { vigente = false; if (url) URL.revokeObjectURL(url); };
  }, [clave]);
  return estado;
}

/** Qué columnas de una tabla del portal ve la persona: solo en este navegador (el portal no tiene cuenta de la app). */
export function useColumnasPortal(clave: string, porDefecto: string[]) {
  const almacen = `portalColumnas:${clave}`;
  const [visible, setVisible] = useState<string[]>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(almacen) || 'null');
      if (Array.isArray(v) && v.every((x) => typeof x === 'string')) return v;
    } catch { /* ventana privada o dato dañado: se usa lo de fábrica */ }
    return porDefecto;
  });
  const aplicar = useCallback((keys: string[]) => {
    setVisible(keys);
    try { localStorage.setItem(almacen, JSON.stringify(keys)); } catch { /* no se recuerda en este navegador */ }
  }, [almacen]);
  return { visible, aplicar };
}

/** Descarga un blob como archivo (sin abrir nada). */
export function descargarBlob(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Abre un blob (PDF, imagen) en una pestaña nueva. Si el navegador bloquea la ventana, lo descarga. */
export function abrirBlobEnPestana(blob: Blob, nombreSiBloquea: string, ventana?: Window | null) {
  const url = URL.createObjectURL(blob);
  if (ventana && !ventana.closed) {
    ventana.location.href = url;
  } else {
    const w = window.open(url, '_blank');
    if (!w) descargarBlob(blob, nombreSiBloquea);
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
}
