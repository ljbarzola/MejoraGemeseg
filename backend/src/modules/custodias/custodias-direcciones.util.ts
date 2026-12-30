import { BadRequestException } from '@nestjs/common';
import type { PrismaService } from '../../prisma/prisma.service';

/** Punto de salida de un viaje: el del mapa de la dirección elegida (puede no haber ninguno). */
export interface PuntoSalida {
  direccionId: number | null;
  lat: number | null;
  lng: number | null;
}

/** Lo que manda el formulario del viaje; `undefined` en todo = no se toca. */
export interface EntradaPuntoSalida {
  salidaDireccionId?: number | null;
  salidaLat?: number | null;
  salidaLng?: number | null;
}

/** Las dos coordenadas o ninguna, y dentro del rango del planeta. */
export function coordenadas(lat: unknown, lng: unknown): { lat: number; lng: number } | null {
  if (lat === null || lat === undefined || lng === null || lng === undefined) return null;
  const a = Number(lat);
  const b = Number(lng);
  if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a) > 90 || Math.abs(b) > 180) return null;
  return { lat: a, lng: b };
}

export function exigirCoordenadas(lat: unknown, lng: unknown): { lat: number; lng: number } | null {
  const vacio = (v: unknown) => v === null || v === undefined;
  if (vacio(lat) && vacio(lng)) return null;
  const c = coordenadas(lat, lng);
  if (!c) throw new BadRequestException('Las coordenadas no son válidas. Escribe latitud y longitud, o déjalas vacías.');
  return c;
}

export const textoPunto = (p: { lat: number; lng: number }) => `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;

type Db = Pick<PrismaService, '$queryRaw' | '$executeRaw'>;

/**
 * Guarda en el viaje el punto de salida. Si no llega nada, se conserva; salvo que cambie el cliente, porque el punto era
 * de la dirección del cliente anterior. La dirección elegida debe ser de la misma empresa y del cliente del viaje.
 */
export async function guardarPuntoSalida(
  db: Db,
  p: { companyId: number; custodiaId: number; clienteId: number | null; entrada: EntradaPuntoSalida; cambioCliente?: boolean },
): Promise<void> {
  const { salidaDireccionId, salidaLat, salidaLng } = p.entrada;
  const llega = salidaDireccionId !== undefined || salidaLat !== undefined || salidaLng !== undefined;
  if (!llega && !p.cambioCliente) return;
  const punto = llega ? coordenadas(salidaLat, salidaLng) : null;
  let direccionId: number | null = null;
  if (llega && salidaDireccionId && p.clienteId) {
    const filas = await db.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "CustodiaClienteDireccion"
      WHERE "id" = ${salidaDireccionId} AND "companyId" = ${p.companyId} AND "clienteId" = ${p.clienteId}`;
    direccionId = filas[0]?.id ?? null;
  }
  await db.$executeRaw`
    UPDATE "Custodia" SET "salidaDireccionId" = ${direccionId}, "salidaLat" = ${punto?.lat ?? null}, "salidaLng" = ${punto?.lng ?? null}
    WHERE "id" = ${p.custodiaId} AND "companyId" = ${p.companyId}`;
}

/** El punto de salida guardado en un viaje. Si algo falla, el reporte sale sin él (nunca se cae por esto). */
export async function leerPuntoSalida(db: Db, companyId: number, custodiaId: number | undefined): Promise<PuntoSalida | null> {
  if (!custodiaId) return null;
  try {
    const filas = await db.$queryRaw<PuntoSalida[]>`
      SELECT "salidaDireccionId" AS "direccionId", "salidaLat" AS "lat", "salidaLng" AS "lng"
      FROM "Custodia" WHERE "id" = ${custodiaId} AND "companyId" = ${companyId}`;
    return filas[0] ?? null;
  } catch {
    return null;
  }
}

/** Las direcciones que se le ofrecen al custodio cuando el viaje se creó sin lugar de salida: la predeterminada primero. */
export async function direccionesParaElegir(db: Db, companyId: number, clienteId: number | null) {
  if (!clienteId) return [];
  try {
    return await db.$queryRaw<{ id: number; nombre: string; direccion: string; porDefecto: boolean }[]>`
      SELECT "id", "nombre", "direccion", "porDefecto" FROM "CustodiaClienteDireccion"
      WHERE "companyId" = ${companyId} AND "clienteId" = ${clienteId} AND "quitadaEn" IS NULL
      ORDER BY "porDefecto" DESC, "orden", "id"`;
  } catch (err) {
    console.error(err);
    return [];
  }
}

/**
 * El lugar de salida que el custodio elige en el celular. Solo se guarda si el viaje no tiene ninguno (lo de la oficina
 * manda). La dirección elegida debe ser del cliente del viaje: de ella salen el texto y el punto.
 */
export async function anotarSalidaDeCampo(
  db: Db,
  p: { companyId: number; custodiaId: number; direccionId: unknown; direccion: string },
): Promise<void> {
  const viaje = await db.$queryRaw<{ clienteId: number | null; direccionSalida: string | null }[]>`
    SELECT "clienteId", "direccionSalida" FROM "Custodia" WHERE "id" = ${p.custodiaId} AND "companyId" = ${p.companyId}`;
  if (!viaje[0] || (viaje[0].direccionSalida ?? '').trim()) return;
  let direccion = p.direccion;
  let entrada: EntradaPuntoSalida = {};
  if (p.direccionId !== null && p.direccionId !== undefined) {
    const id = Number(p.direccionId);
    const filas = Number.isInteger(id) && id > 0 && viaje[0].clienteId
      ? await db.$queryRaw<{ direccion: string; lat: number | null; lng: number | null }[]>`
          SELECT "direccion", "lat", "lng" FROM "CustodiaClienteDireccion"
          WHERE "id" = ${id} AND "companyId" = ${p.companyId} AND "clienteId" = ${viaje[0].clienteId}`
      : [];
    if (!filas[0]) throw new BadRequestException('Esa dirección no es del cliente de este viaje.');
    direccion = filas[0].direccion;
    entrada = { salidaDireccionId: id, salidaLat: filas[0].lat, salidaLng: filas[0].lng };
  }
  if (!direccion) throw new BadRequestException('Escribe de dónde salen.');
  await db.$executeRaw`UPDATE "Custodia" SET "direccionSalida" = ${direccion} WHERE "id" = ${p.custodiaId} AND "companyId" = ${p.companyId}`;
  await guardarPuntoSalida(db, { companyId: p.companyId, custodiaId: p.custodiaId, clienteId: viaje[0].clienteId, entrada });
}

export interface LineaPunto {
  texto: string;
  lat: number;
  lng: number;
}

/**
 * Las líneas de coordenadas que acompañan a la dirección escrita en los reportes: el punto fijado y, aparte, dónde marcó
 * la salida el celular. «Marcado en» solo sale si hay dirección o punto: sin ellos el reporte queda como antes.
 */
export function lineasSalida(
  direccion: string | null | undefined,
  punto: { lat?: number | null; lng?: number | null } | null | undefined,
  marcado: { lat?: number | null; lng?: number | null } | null | undefined,
): LineaPunto[] {
  const fijo = coordenadas(punto?.lat, punto?.lng);
  const celular = coordenadas(marcado?.lat, marcado?.lng);
  const lineas: LineaPunto[] = [];
  if (fijo) lineas.push({ texto: `Punto de salida: ${textoPunto(fijo)}`, ...fijo });
  if (celular && (fijo || (direccion ?? '').trim())) lineas.push({ texto: `Salida marcada en: ${textoPunto(celular)}`, ...celular });
  return lineas;
}
