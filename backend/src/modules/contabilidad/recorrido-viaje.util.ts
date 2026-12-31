import { distanciaM, type LatLng } from '../custodias/custodias-seguimiento.util';

/**
 * Km reales de un viaje para precargar el cotizador de Contabilidad (2026-12-30, Leidy: «que sugiera en base a lo que pasó
 * en verdad en la custodia»). Se suman los tramos entre los puntos que el celular del custodio dejó durante el viaje
 * (ubicación automática, marcaciones, eventos y fotos). Si no hay puntos, la ruta planificada con coordenadas. Nada se
 * guarda: Contabilidad ve de dónde salen los km y los corrige.
 */
export interface PuntoGps extends LatLng {
  en: Date;
  precisionM: number | null;
  /** UBICACION = el recorrido automático; MARCA = un evento o una foto marcada en campo. */
  clase: 'UBICACION' | 'MARCA';
}

export type FuenteKm = 'RECORRIDO' | 'CARRETERA' | 'MARCAS' | 'RUTA';

export interface KmViaje {
  km: number;
  fuente: FuenteKm;
  puntos: number;
  /** Solo CARRETERA: desde dónde se midió («Bodega Norte»…). */
  desde?: string;
  /** En línea recta mientras se consigue la distancia por carretera (se pide en segundo plano). */
  pendiente?: boolean;
}

/** Clave de la caché de distancias por carretera: los dos puntos redondeados a 4 decimales (~10 m). */
export const claveCarretera = (a: LatLng, b: LatLng) => `${a.lat.toFixed(4)},${a.lng.toFixed(4)}>${b.lat.toFixed(4)},${b.lng.toFixed(4)}`;

/** Km en línea recta entre dos puntos, con un decimal. */
export const kmRecta = (a: LatLng, b: LatLng) => Math.round(distanciaM(a, b) / 100) / 10;

/**
 * Extremos para medir por carretera cuando no hay recorrido automático: la salida fija (o el primer punto conocido) y el
 * último punto marcado en campo (o el final de la ruta planificada). null si no hay dos puntos distintos.
 */
export function extremosDeViaje(puntos: PuntoGps[], ruta: LatLng[], salida: LatLng | null): { a: LatLng; b: LatLng } | null {
  const ordenados = puntos
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && (p.precisionM === null || p.precisionM <= PRECISION_MAX_M))
    .sort((x, y) => x.en.getTime() - y.en.getTime());
  const a = salida ?? ordenados[0] ?? ruta[0] ?? null;
  const b = ordenados.length ? ordenados[ordenados.length - 1] : ruta.length ? ruta[ruta.length - 1] : null;
  if (!a || !b || distanciaM(a, b) < 500) return null;
  return { a: { lat: a.lat, lng: a.lng }, b: { lat: b.lat, lng: b.lng } };
}

/** Peor precisión que se acepta (m) y saltos que se descartan: ruido del GPS (muy cerca) o imposibles (muy rápido). */
const PRECISION_MAX_M = 150;
const PASO_MIN_M = 25;
const VELOCIDAD_MAX_KMH = 160;

/** Suma de los tramos de un recorrido ordenado por hora, en km con un decimal; null si no alcanza para medir. */
export function kmDeRecorrido(puntos: PuntoGps[], desde?: Date | null, hasta?: Date | null): { km: number; puntos: number } | null {
  const margen = 15 * 60_000;
  const todos = utiles(puntos);
  const enHora = todos.filter((p) => (!desde || p.en.getTime() >= desde.getTime() - margen) && (!hasta || p.en.getTime() <= hasta.getTime() + margen));
  // Los puntos son de este viaje: si casi ninguno cae entre la salida y la llegada marcadas (p. ej. el celular empezó a
  // registrar antes de marcar la salida), se miden todos en vez de descartarlos.
  const validos = enHora.length >= 2 ? enHora : todos;
  if (validos.length < 2) return null;
  let metros = 0;
  let previo = validos[0];
  for (const p of validos.slice(1)) {
    const d = distanciaM(previo, p);
    if (d < PASO_MIN_M) continue;
    const horas = (p.en.getTime() - previo.en.getTime()) / 3_600_000;
    if (horas > 0 && d / 1000 / horas > VELOCIDAD_MAX_KMH) continue; // salto imposible: se ignora el punto
    metros += d;
    previo = p;
  }
  const km = Math.round(metros / 100) / 10;
  return km >= 0.5 ? { km, puntos: validos.length } : null;
}

/** Puntos con coordenadas y precisión aceptable, ordenados por hora. */
function utiles(puntos: PuntoGps[]): PuntoGps[] {
  return puntos
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && (p.precisionM === null || p.precisionM <= PRECISION_MAX_M))
    .sort((a, b) => a.en.getTime() - b.en.getTime());
}

/**
 * Por qué no hay km cuando kmDeViaje no los da (2026-12-31, Leidy creyó que no se guardaron las ubicaciones): si el celular
 * registró puntos pero el vehículo casi no se movió, se dice así; si no hay ningún dato de ubicación, se dice eso.
 */
export function sinKmPorque(puntos: PuntoGps[]): string {
  const n = utiles(puntos).length;
  return n >= 2
    ? `el celular registró el recorrido (${n} puntos), pero el vehículo casi no se movió (menos de 0,5 km): escribe los km en el cotizador`
    : 'no hay recorrido del celular ni ruta planificada: escribe los km en el cotizador';
}

/** Km en línea recta entre los puntos de la ruta planificada que tienen coordenadas, en orden. */
export function kmDeRutaPlanificada(puntos: LatLng[]): number | null {
  if (puntos.length < 2) return null;
  let metros = 0;
  for (let i = 1; i < puntos.length; i++) metros += distanciaM(puntos[i - 1], puntos[i]);
  const km = Math.round(metros / 100) / 10;
  return km >= 0.5 ? km : null;
}

/**
 * Lo mejor que hay: el recorrido automático (3 puntos o más), si no las marcas de campo (eventos y fotos), si no la ruta
 * planificada. null = no hay datos: Contabilidad escribe los km.
 */
export function kmDeViaje(puntos: PuntoGps[], ruta: LatLng[], desde?: Date | null, hasta?: Date | null): KmViaje | null {
  const auto = puntos.filter((p) => p.clase === 'UBICACION');
  if (auto.length >= 3) {
    const r = kmDeRecorrido(puntos, desde, hasta);
    if (r) return { km: r.km, fuente: 'RECORRIDO', puntos: r.puntos };
  }
  const marcas = kmDeRecorrido(puntos, desde, hasta);
  if (marcas) return { km: marcas.km, fuente: 'MARCAS', puntos: marcas.puntos };
  const plan = kmDeRutaPlanificada(ruta);
  return plan ? { km: plan, fuente: 'RUTA', puntos: ruta.length } : null;
}
