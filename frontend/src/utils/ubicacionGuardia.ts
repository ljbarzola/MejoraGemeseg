/**
 * Ubicación de la app del guardia: se pide SOLO en el momento de marcar llegada, salida, ronda o pánico (nunca en
 * segundo plano). Si no se consigue, se devuelve el motivo y el registro se manda igual.
 */

import type { MotivoSinUbicacion } from '../types/guardia';

export type UbicacionGuardia =
  | { latitud: number; longitud: number; precisionM: number | null; motivoSinUbicacion?: undefined }
  | { latitud?: undefined; longitud?: undefined; precisionM?: undefined; motivoSinUbicacion: MotivoSinUbicacion };

/** `espera` en ms (10 s para llegada/salida/ronda; menos para el pánico). `edadMax`: acepta una lectura reciente. */
export function tomarUbicacionGuardia(espera = 10_000, edadMax = 0): Promise<UbicacionGuardia> {
  return new Promise((resolver) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      resolver({ motivoSinUbicacion: 'NO_SOPORTADO' });
      return;
    }
    let listo = false;
    const fin = (u: UbicacionGuardia) => { if (!listo) { listo = true; resolver(u); } };
    // Algunos navegadores ignoran el timeout si el permiso queda sin responder: tope propio.
    const tope = window.setTimeout(() => fin({ motivoSinUbicacion: 'TIEMPO_AGOTADO' }), espera + 1_000);
    try {
      navigator.geolocation.getCurrentPosition(
        (p) => {
          window.clearTimeout(tope);
          fin({
            latitud: p.coords.latitude,
            longitud: p.coords.longitude,
            precisionM: Number.isFinite(p.coords.accuracy) ? Math.round(p.coords.accuracy) : null,
          });
        },
        (e) => {
          window.clearTimeout(tope);
          fin({ motivoSinUbicacion: e.code === 1 ? 'PERMISO_NEGADO' : e.code === 3 ? 'TIEMPO_AGOTADO' : 'NO_DISPONIBLE' });
        },
        { enableHighAccuracy: true, timeout: espera, maximumAge: edadMax },
      );
    } catch {
      window.clearTimeout(tope);
      fin({ motivoSinUbicacion: 'NO_DISPONIBLE' });
    }
  });
}

/** Campos del registro con la ubicación (o el motivo de no tenerla). */
export function camposUbicacion(u: UbicacionGuardia) {
  if (u.motivoSinUbicacion) return { latitud: null, longitud: null, precisionM: null, motivoSinUbicacion: u.motivoSinUbicacion };
  return { latitud: u.latitud, longitud: u.longitud, precisionM: u.precisionM, motivoSinUbicacion: null };
}
