/**
 * Ubicación del celular en ESTE momento (2026-12-15), para Supervisión: se pide solo al tocar «Registrar visita» o
 * «Salí / Llegué» con la camioneta. No hay rastreo: no se guarda nada entre un toque y otro.
 * Si el navegador no tiene GPS, la persona dice que no o se tarda, devuelve null y el registro sigue «sin ubicación».
 */
export interface UbicacionActual {
  lat: number;
  lng: number;
  precisionM: number;
}

export function tomarUbicacionActual(esperaMs = 12000): Promise<UbicacionActual | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    let terminado = false;
    const fin = (v: UbicacionActual | null) => {
      if (terminado) return;
      terminado = true;
      resolve(v);
    };
    // Por si el navegador nunca responde (algunos celulares no avisan cuando ignoras el permiso).
    window.setTimeout(() => fin(null), esperaMs + 1500);
    navigator.geolocation.getCurrentPosition(
      (p) => fin({ lat: p.coords.latitude, lng: p.coords.longitude, precisionM: p.coords.accuracy }),
      () => fin(null),
      { enableHighAccuracy: true, timeout: esperaMs, maximumAge: 0 },
    );
  });
}

export const enlaceMapa = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat},${lng}`;
