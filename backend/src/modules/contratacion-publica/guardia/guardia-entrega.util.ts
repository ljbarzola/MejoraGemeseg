// Lista de relevo de la app del guardia (2026-12-08): la entrega y la recepción de turno se hacen ítem por ítem
// (En orden / Falta / Dañado) sobre la «Dotación del puesto» (la de Operaciones › Contratos › Puestos). Sin base de datos.

import { BadRequestException } from '@nestjs/common';
import { mismoArticulo } from '../bitacoras/bitacora-dotacion.util';

export type EstadoItemEntrega = 'OK' | 'FALTA' | 'DANADO';
export type AmbitoItemEntrega = 'GEMESEG' | 'CLIENTE';

/** Un ítem que el puesto debe tener (viene de la Dotación del puesto). */
export interface ItemRelevo {
  item: string;
  cantidad: number | null;
  ambito: AmbitoItemEntrega;
  /** Lo agregó un guardia en un relevo y la oficina aún no lo acepta ni lo descarta. */
  porConfirmar?: boolean;
}

/** Lo que el guardia marcó de un ítem. */
export interface ItemChecklist {
  item: string;
  estado: EstadoItemEntrega;
  nota?: string;
  cantidad?: number | null;
  ambito?: AmbitoItemEntrega;
  /** Lo agregó un guardia (no está en la Dotación del puesto todavía). */
  agregado?: boolean;
}

export const MAX_ITEMS_CHECKLIST = 60;
const MAX_ITEM = 80;
const MAX_NOTA = 120;

/** Forma de lo que devuelve `BitacorasService.dotacionDelPuesto` (solo lo que se usa aquí). */
export interface DotacionDelPuestoLeida {
  inventario: { armas: number; chalecos: number; equipo: { articulo: string; cantidad: number }[] } | null;
  filas: { ambito: string; articulo: string; cantidad: number | null }[];
}

/**
 * La lista de relevo de un puesto: lo que Inventario tiene asignado (de Gemeseg) más la lista del puesto, sin
 * repetir el que ya está con otro nombre parecido (mismo criterio que la hoja en blanco). Gemeseg primero.
 */
export function listaDeRelevo(d: DotacionDelPuestoLeida, porConfirmar: { item: string; cantidad: number | null; ambito: AmbitoItemEntrega }[] = []): ItemRelevo[] {
  const lista: ItemRelevo[] = [];
  const inv = d.inventario;
  if (inv) {
    if (inv.armas > 0) lista.push({ item: 'Armas', cantidad: inv.armas, ambito: 'GEMESEG' });
    if (inv.chalecos > 0) lista.push({ item: 'Chalecos', cantidad: inv.chalecos, ambito: 'GEMESEG' });
    for (const e of inv.equipo) lista.push({ item: e.articulo, cantidad: e.cantidad, ambito: 'GEMESEG' });
  }
  for (const f of d.filas) {
    if (lista.some((x) => mismoArticulo(x.item, f.articulo))) continue;
    lista.push({ item: f.articulo, cantidad: f.cantidad, ambito: f.ambito === 'CLIENTE' ? 'CLIENTE' : 'GEMESEG' });
  }
  // Lo que un guardia agregó en un relevo y la oficina aún no resuelve: aparece «por confirmar» en los relevos siguientes.
  for (const f of porConfirmar) {
    if (!lista.some((x) => mismoArticulo(x.item, f.item))) lista.push({ ...f, porConfirmar: true });
  }
  const limpios = lista
    .map((x) => ({ ...x, item: x.item.replace(/\s+/g, ' ').trim().slice(0, MAX_ITEM) }))
    .filter((x) => x.item)
    .slice(0, MAX_ITEMS_CHECKLIST);
  return [...limpios.filter((x) => x.ambito === 'GEMESEG'), ...limpios.filter((x) => x.ambito === 'CLIENTE')];
}

const ESTADOS: readonly string[] = ['OK', 'FALTA', 'DANADO'];

/** Valida la lista que manda el celular. `undefined`/`null` = no viene lista. Cualquier otra forma, error corto. */
export function leerChecklist(crudo: unknown): ItemChecklist[] | null {
  if (crudo === undefined || crudo === null) return null;
  const malo = () => new BadRequestException('La lista de la entrega no es válida. Vuelve a abrirla e inténtalo otra vez.');
  if (!Array.isArray(crudo) || crudo.length === 0 || crudo.length > MAX_ITEMS_CHECKLIST) throw malo();
  const salida: ItemChecklist[] = [];
  const vistos = new Set<string>();
  for (const x of crudo) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) throw malo();
    const o = x as Record<string, unknown>;
    const item = typeof o.item === 'string' ? o.item.replace(/\s+/g, ' ').trim() : '';
    if (!item || item.length > MAX_ITEM || typeof o.estado !== 'string' || !ESTADOS.includes(o.estado)) throw malo();
    const clave = item.toLowerCase();
    if (vistos.has(clave)) throw malo();
    vistos.add(clave);
    const estado = o.estado as EstadoItemEntrega;
    const nota = typeof o.nota === 'string' ? o.nota.replace(/\s+/g, ' ').trim() : '';
    if (nota.length > MAX_NOTA) throw new BadRequestException(`La nota de «${item.slice(0, 30)}» es muy larga (máximo ${MAX_NOTA} letras).`);
    const f: ItemChecklist = { item, estado };
    // La nota solo cuenta en las excepciones.
    if (nota && estado !== 'OK') f.nota = nota;
    if (typeof o.cantidad === 'number' && Number.isFinite(o.cantidad) && o.cantidad >= 0 && o.cantidad <= 100000) f.cantidad = Math.round(o.cantidad);
    if (o.ambito === 'GEMESEG' || o.ambito === 'CLIENTE') f.ambito = o.ambito;
    if (o.agregado === true) f.agregado = true;
    salida.push(f);
  }
  return salida;
}

/** Lo guardado en `datos.checklist` de un registro (ya validado al guardarse); null si no hay o no se entiende. */
export function checklistGuardado(datos: Record<string, unknown> | null | undefined): ItemChecklist[] | null {
  try {
    return leerChecklist(datos?.checklist);
  } catch {
    return null;
  }
}

const detalle = (f: ItemChecklist) => (f.nota ? `${f.item} (${f.nota})` : f.item);

/** «12/12 en orden» o «11/12 · falta: linterna (sin pilas) · dañado: radio». */
export function resumenChecklist(lista: ItemChecklist[]): string {
  const ok = lista.filter((f) => f.estado === 'OK').length;
  const faltan = lista.filter((f) => f.estado === 'FALTA');
  const danados = lista.filter((f) => f.estado === 'DANADO');
  if (faltan.length === 0 && danados.length === 0) return `${ok}/${lista.length} en orden`;
  const partes = [`${ok}/${lista.length}`];
  if (faltan.length) partes.push(`falta: ${faltan.map(detalle).join(', ')}`);
  if (danados.length) partes.push(`dañado: ${danados.map(detalle).join(', ')}`);
  return partes.join(' · ');
}

const ETIQUETA_ESTADO: Record<EstadoItemEntrega, string> = { OK: 'en orden', FALTA: 'falta', DANADO: 'dañado' };

/** Ítems donde quien recibe marcó distinto a quien entregó (por estado o por nota). */
export function diferenciasRecepcion(entrega: ItemChecklist[], recepcion: ItemChecklist[]): { item: string; antes: EstadoItemEntrega; ahora: EstadoItemEntrega; nota: boolean }[] {
  const previo = new Map(entrega.map((f) => [f.item.toLowerCase(), f]));
  const salida: { item: string; antes: EstadoItemEntrega; ahora: EstadoItemEntrega; nota: boolean }[] = [];
  for (const r of recepcion) {
    const e = previo.get(r.item.toLowerCase());
    if (!e) continue;
    const otraNota = (e.nota ?? '') !== (r.nota ?? '');
    if (e.estado !== r.estado || otraNota) salida.push({ item: r.item, antes: e.estado, ahora: r.estado, nota: otraNota });
  }
  return salida;
}

/**
 * Resumen de la recepción: «Recibió 11/12 · falta: linterna» y, si marcó distinto al que entregó, la constancia:
 * «distinto a lo que dejó: radio (él: en orden, recibió: dañado)».
 */
export function resumenRecepcion(recepcion: ItemChecklist[], entrega: ItemChecklist[] | null): string {
  let t = `Recibió ${resumenChecklist(recepcion)}`;
  if (entrega) {
    const dif = diferenciasRecepcion(entrega, recepcion);
    if (dif.length) {
      const trozos = dif.slice(0, 4).map((d) => (d.antes !== d.ahora ? `${d.item} (entregó: ${ETIQUETA_ESTADO[d.antes]}, recibió: ${ETIQUETA_ESTADO[d.ahora]})` : `${d.item} (otra nota)`));
      t += ` · distinto a lo que dejó el saliente: ${trozos.join(', ')}${dif.length > 4 ? ` y ${dif.length - 4} más` : ''}`;
    }
  }
  return t;
}

/** Une el resumen con el texto libre («Algo más»). */
export const conTextoLibre = (resumen: string, libre: string | null): string => (libre ? `${resumen} · ${libre}` : resumen).slice(0, 2000);
