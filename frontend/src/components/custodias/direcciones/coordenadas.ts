/** Lee «-2.170998, -79.922359» (también pegado desde Google Maps). Vacío = sin punto; `undefined` = no se entiende. */
export function leerCoordenadas(texto: string): { lat: number; lng: number } | null | undefined {
  const t = texto.trim();
  if (!t) return null;
  const m = /^\(?\s*(-?\d{1,3}(?:\.\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:\.\d+)?)\s*\)?$/.exec(t);
  if (!m) return undefined;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : undefined;
}

export const textoCoordenadas = (lat: number, lng: number) => `${Number(lat.toFixed(6))}, ${Number(lng.toFixed(6))}`;

export const enlaceMapa = (lat: number, lng: number) =>
  `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=18/${lat}/${lng}`;
