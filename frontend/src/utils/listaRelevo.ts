// Lista de relevo de un puesto = su «Dotación del puesto» (Inventario + lo cargado en el contrato), sin repetir
// el artículo que ya está con otro nombre parecido. Mismo criterio que el servidor (`listaDeRelevo` en la app del guardia).

import type { DotacionDelPuestoCargada } from '../types/bitacoras';

const clave = (t: string) =>
  t.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim()
    .split(' ').map((w) => (w.length > 3 && w.endsWith('S') ? w.slice(0, -1) : w)).join(' ');

const palabras = (t: string) => clave(t).split(' ').filter((w) => w.length >= 3);

function mismoArticulo(a: string, b: string): boolean {
  if (!clave(a) || !clave(b)) return false;
  if (clave(a) === clave(b)) return true;
  const pa = palabras(a);
  const pb = palabras(b);
  if (!pa.length || !pb.length) return false;
  const [corto, largo] = pa.length <= pb.length ? [pa, pb] : [pb, pa];
  return corto.every((p) => largo.includes(p));
}

/** Cuántos ítems revisará el guardia en el relevo de este puesto. */
export function contarListaRelevo(d: Pick<DotacionDelPuestoCargada, 'inventario' | 'filas'>): number {
  const nombres: string[] = [];
  const inv = d.inventario;
  if (inv) {
    if (inv.armas > 0) nombres.push('Armas');
    if (inv.chalecos > 0) nombres.push('Chalecos');
    for (const e of inv.equipo) nombres.push(e.articulo);
  }
  for (const f of d.filas) if (!nombres.some((x) => mismoArticulo(x, f.articulo))) nombres.push(f.articulo);
  return nombres.length;
}
