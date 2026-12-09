import { Logger } from '@nestjs/common';
import type { PlanMapaBase } from './custodias-mapa-base.util';

// Descarga de las teselas de OpenStreetMap para el PDF (2026-12-09). La política de uso de tile.openstreetmap.org pide
// identificarse con un User-Agent propio, no abusar (pocas teselas por reporte, con memoria para no repetirlas) y poner
// la atribución (el PDF la imprime). Si la descarga falla, el PDF sale con la cuadrícula de antes: nunca se cae por esto.

const logger = new Logger('MapaBasePdf');
const URL_TESELA = (z: number, x: number, y: number) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
const USER_AGENT = 'GemesegCustodias/1.0 (reporte de trazabilidad en PDF)';
const ESPERA_MS = 4000;
const MAX_EN_MEMORIA = 200;
const memoria = new Map<string, Buffer>();

async function pedir(z: number, x: number, y: number): Promise<Buffer | null> {
  const clave = `${z}/${x}/${y}`;
  const guardada = memoria.get(clave);
  if (guardada) return guardada;
  try {
    const r = await fetch(URL_TESELA(z, x, y), {
      headers: { 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(ESPERA_MS),
    });
    if (!r.ok) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    if (!buf.length) return null;
    if (memoria.size >= MAX_EN_MEMORIA) memoria.delete(memoria.keys().next().value as string);
    memoria.set(clave, buf);
    return buf;
  } catch {
    return null;
  }
}

export interface MapaBaseDescargado extends PlanMapaBase {
  imagenes: { x: number; y: number; img: Buffer }[];
}

/** Baja las teselas del plan. Si faltan muchas (sin red, bloqueo), devuelve null y el PDF usa la cuadrícula. */
export async function descargarMapaBase(plan: PlanMapaBase | null): Promise<MapaBaseDescargado | null> {
  if (!plan) return null;
  const imagenes: MapaBaseDescargado['imagenes'] = [];
  const lote = 6;
  for (let i = 0; i < plan.teselas.length; i += lote) {
    const parte = plan.teselas.slice(i, i + lote);
    const res = await Promise.all(parte.map((t) => pedir(plan.z, t.x, t.y)));
    res.forEach((img, j) => {
      if (img) imagenes.push({ x: parte[j].x, y: parte[j].y, img });
    });
  }
  if (imagenes.length < Math.ceil(plan.teselas.length * 0.6)) {
    logger.warn(`Solo ${imagenes.length} de ${plan.teselas.length} teselas del mapa: el PDF usa la cuadrícula.`);
    return null;
  }
  return { ...plan, imagenes };
}
