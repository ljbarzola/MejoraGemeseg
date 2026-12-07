/**
 * Marcaciones periódicas en el celular del custodio (Fase C). Cálculos puros más lo poco que se recuerda en el
 * celular (última marcación hecha aquí y desfase del reloj). Repite la regla del servidor
 * (backend/src/modules/custodias/custodias-seguimiento.util.ts): si cambia allá, cambia aquí.
 *
 * Todo corre sin señal: la próxima marcación se recalcula en el celular apenas se marca, y cuando llega el
 * seguimiento del servidor se vuelve a alinear con él.
 */

import type { SeguimientoCampo } from '../types/custodiaSeguimiento';

const MIN_MS = 60_000;

// ───────────────────────────── Reglas (espejo del servidor) ─────────────────────────────

/** Cuándo toca la siguiente marcación: la última (o la salida, si aún no hubo) más el intervalo. */
export const calcularProxima = (base: Date, intervaloMin: number): Date => new Date(base.getTime() + intervaloMin * MIN_MS);

/** Segundos (con signo) hasta `proxima`; negativo = ya pasó la hora. */
export const segundosHasta = (proximaMs: number, ahoraMs: number): number => Math.round((proximaMs - ahoraMs) / 1000);

/** «12:30» para una cuenta regresiva (o «+2:05» si ya pasó la hora). */
export function formatoCuenta(segundos: number): string {
  const abs = Math.abs(segundos);
  const h = Math.floor(abs / 3600);
  const m = Math.floor((abs % 3600) / 60);
  const s = abs % 60;
  const dos = (n: number) => String(n).padStart(2, '0');
  const t = h > 0 ? `${h}:${dos(m)}:${dos(s)}` : `${m}:${dos(s)}`;
  return segundos < 0 ? `+${t}` : t;
}

export interface Punto { lat: number; lng: number }

/** Distancia en metros entre dos coordenadas (haversine). */
export function distanciaM(a: Punto, b: Punto): number {
  const R = 6371000;
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface AnclaParada { desde: number; lat: number; lng: number }

export interface ResultadoQuietud { ancla: AnclaParada; quietoMin: number; enParada: boolean }

/**
 * Regla de quietud del servidor, punto por punto y en orden de hora: se compara con el punto donde empezó la
 * parada; si sigue dentro del radio se sigue contando y si se salió, la parada empieza de nuevo en este punto.
 */
export function evaluarQuietud(previa: AnclaParada | null, punto: Punto & { tomadaEn: number }, paradaMinutos: number, radioM: number): ResultadoQuietud {
  const nueva: AnclaParada = { desde: punto.tomadaEn, lat: punto.lat, lng: punto.lng };
  if (!previa) return { ancla: nueva, quietoMin: 0, enParada: false };
  if (punto.tomadaEn < previa.desde) return { ancla: previa, quietoMin: 0, enParada: false };
  if (distanciaM(previa, punto) > radioM) return { ancla: nueva, quietoMin: 0, enParada: false };
  const quietoMin = (punto.tomadaEn - previa.desde) / MIN_MS;
  return { ancla: previa, quietoMin, enParada: quietoMin >= paradaMinutos };
}

/** ¿Está el punto a menos de `radioM` metros de alguno de los puntos de la ruta que tienen coordenadas? */
export const cercaDePuntoRuta = (punto: Punto, puntosRuta: Punto[], radioM: number): boolean => puntosRuta.some((p) => distanciaM(p, punto) <= radioM);

// ───────────────────────────── Próxima marcación local ─────────────────────────────

const aMs = (iso?: string | null): number | null => {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : t;
};

/** Valores de respaldo cuando el servidor todavía no dijo nada (viaje guardado de antes o salida sin subir). */
export const SEGUIMIENTO_DEFECTO = {
  intervaloMin: 30,
  ubicacionAutoMin: 5,
  toleranciaMin: 5,
  paradaMinutos: 10,
  paradaRadioM: 150,
  puntoRutaRadioM: 300,
  paradaMotivos: ['Gasolinera', 'Comida', 'Control', 'Descanso', 'Falla mecánica'],
};

/**
 * Cuándo toca la próxima marcación, en milisegundos, usando lo que se sabe en el celular:
 *  1. Si aquí se marcó después de lo último que sabe el servidor (marcación en cola o ya subida pero el viaje aún no
 *     se refrescó): esa marcación + el intervalo.
 *  2. Si no, lo que dice el servidor.
 *  3. Si el servidor aún no lo sabe (la salida está sin subir): la salida + el intervalo.
 */
export function proximaMarcacionMs(args: {
  seg: SeguimientoCampo | null | undefined;
  horaSalida: string | null;
  /** Última marcación hecha en ESTE celular (`ultimaMarcacionLocal` y las que están en la cola). */
  ultimaLocalMs: number | null;
}): number | null {
  const { seg, horaSalida, ultimaLocalMs } = args;
  const intervaloMin = seg?.intervaloMin ?? SEGUIMIENTO_DEFECTO.intervaloMin;
  const ultimaServidor = aMs(seg?.ultimaMarcacionEn);
  if (ultimaLocalMs !== null && (ultimaServidor === null || ultimaLocalMs > ultimaServidor)) {
    return calcularProxima(new Date(ultimaLocalMs), intervaloMin).getTime();
  }
  const delServidor = aMs(seg?.proximaMarcacionEn);
  if (seg?.activo && delServidor !== null) return delServidor;
  const salida = aMs(horaSalida);
  return salida === null ? null : calcularProxima(new Date(salida), intervaloMin).getTime();
}

// ───────────────────────────── Lo que se recuerda en el celular ─────────────────────────────

const K_ULTIMA = (viajeId: number) => `campo:marcacion:${viajeId}`;
const K_RELOJ = 'campo:reloj';

function leer(clave: string): string | null {
  try { return localStorage.getItem(clave); } catch { return null; }
}
function escribir(clave: string, valor: string | null) {
  try {
    if (valor === null) localStorage.removeItem(clave);
    else localStorage.setItem(clave, valor);
  } catch { /* sin almacenamiento: se sigue con lo que hay en memoria */ }
}

/** Última marcación hecha en este celular para el viaje (ms), aunque aún no haya subido. */
export function leerUltimaMarcacionLocal(viajeId: number): number | null {
  const n = Number(leer(K_ULTIMA(viajeId)));
  return Number.isFinite(n) && n > 0 ? n : null;
}
export const guardarUltimaMarcacionLocal = (viajeId: number, ms: number) => escribir(K_ULTIMA(viajeId), String(ms));

/**
 * Desfase del reloj del celular contra el del servidor (ms; positivo = el celular va atrasado). Con menos de
 * 90 segundos se ignora (es la demora de la red). Se recuerda para seguir corrigiendo sin señal.
 */
export function calcularDesfase(servidorEn: string, enviadoMs: number, recibidoMs: number): number {
  const srv = aMs(servidorEn);
  if (srv === null) return 0;
  const mitad = enviadoMs + (recibidoMs - enviadoMs) / 2;
  const d = srv - mitad;
  return Math.abs(d) < 90_000 ? 0 : Math.round(d);
}
export function leerDesfase(): number {
  const n = Number(leer(K_RELOJ));
  return Number.isFinite(n) ? n : 0;
}
export const guardarDesfase = (ms: number) => escribir(K_RELOJ, ms === 0 ? null : String(ms));

/** Hora de ahora ya corregida con el desfase (la que se anota en las marcaciones). */
export const ahoraCorregidaMs = (desfaseMs: number): number => Date.now() + desfaseMs;

// Desfase vigente (se carga una vez y se actualiza cada vez que el servidor dice su hora).
let desfaseVigente = leerDesfase();

/** El servidor dijo su hora: se recalcula el desfase del reloj del celular. */
export function registrarServidorEn(servidorEn: string, enviadoMs: number, recibidoMs: number): void {
  desfaseVigente = calcularDesfase(servidorEn, enviadoMs, recibidoMs);
  guardarDesfase(desfaseVigente);
}
export const desfaseReloj = (): number => desfaseVigente;
/** «Ahora» según el servidor (reloj del celular más el desfase). */
export const ahoraServidorMs = (): number => ahoraCorregidaMs(desfaseVigente);
export const ahoraServidorISO = (): string => new Date(ahoraServidorMs()).toISOString();
