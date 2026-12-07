// Sellos del viaje (2026-12-03): los registra el custodio en el celular y la oficina los ve en el detalle y en el PDF.
// Reglas puras (sin base de datos) para poder probarlas. La forma guardada es `GuiaSello` (custodia-guia.types.ts).

import { BadRequestException } from '@nestjs/common';
import {
  MAX_TIPO_SELLO,
  type GuiaCustodia,
  type GuiaSello,
  type ValorCampo,
} from './custodia-guia.types';

/** Los tipos de sello de entrada. «Otro» no va en la lista: el celular siempre lo ofrece al final, con texto libre. */
export const TIPOS_SELLO_DEFECTO = ['Perno', 'Cable', 'Botella', 'Etiqueta / adhesivo', 'Candado'];
export const MAX_TIPOS_SELLO = 20;

const esObjeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

const limpiarTipo = (v: unknown): string => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, MAX_TIPO_SELLO) : '');
const clave = (t: string) => t.toLowerCase();

/** Lectura tolerante de lo guardado en la configuración (JSONB como objeto o como texto). */
export function resolverTiposSello(guardado: unknown): string[] {
  let crudo: unknown = guardado;
  if (typeof crudo === 'string') {
    try {
      crudo = JSON.parse(crudo);
    } catch {
      crudo = null;
    }
  }
  if (!Array.isArray(crudo)) return [...TIPOS_SELLO_DEFECTO];
  const vistos = new Set<string>();
  const salida: string[] = [];
  for (const x of crudo) {
    const t = limpiarTipo(x);
    if (!t || clave(t) === 'otro' || vistos.has(clave(t))) continue;
    vistos.add(clave(t));
    salida.push(t);
    if (salida.length >= MAX_TIPOS_SELLO) break;
  }
  return salida;
}

/** Revisión estricta de lo que manda la configuración (con mensajes en español). */
export function normalizarTiposSello(valor: unknown): string[] {
  if (!Array.isArray(valor)) throw new BadRequestException('La lista de tipos de sello no es válida.');
  if (valor.length > MAX_TIPOS_SELLO) throw new BadRequestException(`Máximo ${MAX_TIPOS_SELLO} tipos de sello.`);
  const vistos = new Set<string>();
  const salida: string[] = [];
  for (const x of valor) {
    const t = limpiarTipo(x);
    if (!t) throw new BadRequestException('Escribe el nombre de cada tipo de sello.');
    if (clave(t) === 'otro') throw new BadRequestException('«Otro» ya se ofrece siempre al custodio: no hace falta agregarlo.');
    if (vistos.has(clave(t))) throw new BadRequestException(`«${t}» está repetido.`);
    vistos.add(clave(t));
    salida.push(t);
  }
  return salida;
}

// ───────────────────────────── Sellos efectivos ─────────────────────────────

export type EstadoSello =
  /** Lo escribió la oficina y el custodio todavía no lo vio. */
  | 'POR_CONFIRMAR'
  /** Lo escribió la oficina y el custodio lo confirmó tal cual. */
  | 'CONFIRMADO'
  /** Lo escribió la oficina y el custodio lo cambió. */
  | 'CORREGIDO'
  /** Lo registró el custodio. */
  | 'CUSTODIO';

export interface SelloEfectivo {
  id: string;
  tipo: string;
  numero: string;
  contenedor: number | null;
  fotoUuid: string | null;
  estado: EstadoSello;
  registradoPor: string | null;
}

const ID_CAMPO_RE = /^campo:\d{1,9}:\d{1,2}$/;
/** El id de un sello que viene de un campo-sello de la oficina. */
export const esIdSelloCampo = (id: unknown): id is string => typeof id === 'string' && ID_CAMPO_RE.test(id);
export const idSelloDeCampo = (campoId: string, indiceContenedor: number) => `campo:${campoId}:${indiceContenedor}`;

const textoDe = (v: ValorCampo | undefined): string => (v === undefined || v === null ? '' : String(v).trim());

interface SelloDeOficina {
  id: string;
  tipo: string;
  numero: string;
  contenedor: number;
}

/** Los campos-sello del contenedor que la oficina ya llenó (según la foto de etiquetas que guarda el viaje). */
function sellosDeOficina(guia: GuiaCustodia): SelloDeOficina[] {
  const etiquetas = guia.etiquetas ?? {};
  const lista: (SelloDeOficina & { orden: number })[] = [];
  (guia.contenedores ?? []).forEach((c, i) => {
    for (const [campoId, valor] of Object.entries(c.campos ?? {})) {
      const e = etiquetas[campoId];
      if (!e?.esSello || e.bloque !== 'CONTENEDOR') continue;
      const numero = textoDe(valor);
      if (!numero) continue;
      lista.push({ id: idSelloDeCampo(campoId, i), tipo: e.nombre, numero, contenedor: i, orden: e.orden });
    }
  });
  return lista.sort((a, b) => a.contenedor - b.contenedor || a.orden - b.orden).map(({ orden: _o, ...s }) => s);
}

/** Lo guardado en `guia.sellos`, descartando lo que no tenga la forma esperada. */
export function sellosGuardados(guia: GuiaCustodia | null | undefined): GuiaSello[] {
  const lista = guia?.sellos;
  if (!Array.isArray(lista)) return [];
  return lista.filter(
    (s): s is GuiaSello =>
      esObjeto(s) && typeof s.id === 'string' && s.id.length > 0 && typeof s.tipo === 'string' && typeof s.numero === 'string',
  );
}

/**
 * Los sellos tal como se ven: los que la oficina escribió en campos-sello (salvo los que el custodio ya confirmó,
 * corrigió o quitó, que mandan) y los que registró el custodio. Un sello apunta a un contenedor que ya no existe:
 * se muestra como «del viaje».
 */
export function sellosEfectivos(guia: GuiaCustodia | null | undefined): SelloEfectivo[] {
  const g = guia ?? {};
  const nContenedores = (g.contenedores ?? []).length;
  const contenedorValido = (c: number | null | undefined): number | null =>
    typeof c === 'number' && Number.isInteger(c) && c >= 0 && c < nContenedores ? c : null;

  const guardados = sellosGuardados(g);
  const porId = new Map(guardados.map((s) => [s.id, s]));
  const salida: SelloEfectivo[] = [];
  const usados = new Set<string>();

  for (const d of sellosDeOficina(g)) {
    const propio = porId.get(d.id);
    usados.add(d.id);
    if (!propio) {
      salida.push({ id: d.id, tipo: d.tipo, numero: d.numero, contenedor: d.contenedor, fotoUuid: null, estado: 'POR_CONFIRMAR', registradoPor: null });
      continue;
    }
    if (propio.eliminado) continue;
    const igual = propio.tipo === d.tipo && propio.numero === d.numero && propio.contenedor === d.contenedor;
    salida.push({
      id: propio.id,
      tipo: propio.tipo,
      numero: propio.numero,
      contenedor: contenedorValido(propio.contenedor),
      fotoUuid: propio.fotoUuid ?? null,
      estado: igual ? 'CONFIRMADO' : 'CORREGIDO',
      registradoPor: propio.registradoPor ?? null,
    });
  }
  for (const s of guardados) {
    if (usados.has(s.id) || s.eliminado) continue;
    salida.push({
      id: s.id,
      tipo: s.tipo,
      numero: s.numero,
      contenedor: contenedorValido(s.contenedor),
      fotoUuid: s.fotoUuid ?? null,
      // Con `campoId` nació de uno de la oficina que ya no está en el viaje: se conserva como confirmado.
      estado: s.campoId ? 'CONFIRMADO' : 'CUSTODIO',
      registradoPor: s.registradoPor ?? null,
    });
  }
  return salida;
}

/**
 * Cuando la oficina guarda el viaje, la guía se arma de nuevo con lo que mandó el formulario y los sellos del
 * custodio no vienen en él: se llevan de la guía anterior. Si un contenedor ya no existe, el sello pasa a «del viaje».
 */
export function conservarSellos(previa: GuiaCustodia | null | undefined, nContenedores: number): GuiaSello[] {
  return sellosGuardados(previa).map((s) => ({
    ...s,
    contenedor:
      typeof s.contenedor === 'number' && Number.isInteger(s.contenedor) && s.contenedor >= 0 && s.contenedor < nContenedores
        ? s.contenedor
        : null,
  }));
}
