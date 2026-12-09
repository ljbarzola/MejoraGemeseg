// Mapa de calles (OpenStreetMap) para el PDF de trazabilidad (2026-12-09). Antes el PDF dibujaba los puntos sobre una
// cuadrícula en blanco; ahora el servidor pide las teselas de tile.openstreetmap.org y las pega bajo los puntos.
// Aquí van las reglas puras (proyección Web Mercator y qué teselas hacen falta) para poder probarlas sin red.

export interface PuntoLatLng {
  lat: number;
  lng: number;
}

export const TESELA_PX = 256;
const ZOOM_MAXIMO = 16;
const ZOOM_MINIMO = 3;
/** Cuántas teselas como máximo se piden por mapa (cuidado con el servicio gratuito de OpenStreetMap). */
export const MAX_TESELAS = 36;

/** Posición en píxeles del «mundo» (todo el planeta en un cuadrado de 256·2^z) para una latitud y longitud. */
export function mundoPx(lat: number, lng: number, z: number): { x: number; y: number } {
  const escala = TESELA_PX * 2 ** z;
  const la = Math.max(-85.0511, Math.min(85.0511, lat));
  const seno = Math.sin((la * Math.PI) / 180);
  return {
    x: ((lng + 180) / 360) * escala,
    y: (0.5 - Math.log((1 + seno) / (1 - seno)) / (4 * Math.PI)) * escala,
  };
}

/** Metros que mide un píxel del mundo a esa latitud y zoom. */
export const metrosPorPx = (lat: number, z: number): number =>
  (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** z;

export interface PlanMapaBase {
  z: number;
  /** Puntos del PDF por píxel del mundo (0,5 = teselas de 128 pt: el doble de nítidas). */
  k: number;
  /** Esquina superior izquierda del recuadro, en píxeles del mundo. */
  x0: number;
  y0: number;
  teselas: { x: number; y: number }[];
}

/**
 * Elige el zoom más cercano en que todos los puntos caben en un recuadro de `ancho` × `alto` puntos (con `margen`) y
 * calcula qué teselas lo cubren. Null si no hay puntos o harían falta demasiadas teselas.
 */
export function planearMapaBase(
  puntos: PuntoLatLng[],
  area: { ancho: number; alto: number; margen: number },
  k = 0.5,
): PlanMapaBase | null {
  const validos = puntos.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  if (!validos.length) return null;
  const lats = validos.map((p) => p.lat);
  const lngs = validos.map((p) => p.lng);
  const latC = (Math.min(...lats) + Math.max(...lats)) / 2;
  const lngC = (Math.min(...lngs) + Math.max(...lngs)) / 2;

  let z = ZOOM_MAXIMO;
  for (; z > ZOOM_MINIMO; z--) {
    const a = mundoPx(Math.max(...lats), Math.min(...lngs), z);
    const b = mundoPx(Math.min(...lats), Math.max(...lngs), z);
    if ((b.x - a.x) * k <= area.ancho - 2 * area.margen && (b.y - a.y) * k <= area.alto - 2 * area.margen) break;
  }
  const c = mundoPx(latC, lngC, z);
  const x0 = c.x - area.ancho / 2 / k;
  const y0 = c.y - area.alto / 2 / k;
  const n = 2 ** z;
  const tx0 = Math.floor(x0 / TESELA_PX);
  const ty0 = Math.floor(y0 / TESELA_PX);
  const tx1 = Math.floor((x0 + area.ancho / k) / TESELA_PX);
  const ty1 = Math.floor((y0 + area.alto / k) / TESELA_PX);
  const teselas: { x: number; y: number }[] = [];
  for (let ty = Math.max(0, ty0); ty <= Math.min(n - 1, ty1); ty++) {
    for (let tx = Math.max(0, tx0); tx <= Math.min(n - 1, tx1); tx++) teselas.push({ x: tx, y: ty });
  }
  if (teselas.length > MAX_TESELAS) return null;
  return { z, k, x0, y0, teselas };
}
