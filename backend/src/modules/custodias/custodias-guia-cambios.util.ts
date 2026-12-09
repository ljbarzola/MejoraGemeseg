// Historial de cambios de los datos de la guía del cliente (2026-12-09): el n.º de guía del cliente y los campos
// configurados de la guía. Reglas puras (sin base de datos) para poder probarlas.

import type { GuiaCustodia, ValorCampo } from './custodia-guia.types';

export interface CambioDeGuia {
  /** Nombre del dato tal como lo ve la persona («N.º de guía del cliente», «Peso (contenedor 2)»). */
  campo: string;
  antes: string;
  despues: string;
}

export const ETIQUETA_GUIA_CLIENTE = 'N.º de guía del cliente';

/** El valor como texto corto para el historial; vacío = «» (el historial lo muestra como «—»). */
export function textoDeValor(v: ValorCampo | undefined): string {
  if (v === undefined || v === null) return '';
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  return String(v).trim().slice(0, 300);
}

/**
 * Qué datos de la guía cambiaron entre dos versiones. `nombreDe` da el nombre actual de un campo configurado (o null si
 * no se conoce: se usa el de la foto de etiquetas que guarda la guía). Los sellos no entran: tienen su propia lista.
 */
export function cambiosDeGuia(
  antes: GuiaCustodia | null | undefined,
  despues: GuiaCustodia | null | undefined,
  nombreDe: (campoId: string) => string | null,
): CambioDeGuia[] {
  const a = antes ?? {};
  const d = despues ?? {};
  const etiquetas = { ...(a.etiquetas ?? {}), ...(d.etiquetas ?? {}) };
  const nombre = (id: string) => nombreDe(id) ?? etiquetas[id]?.nombre ?? `Campo ${id}`;
  const esSello = (id: string) => !!etiquetas[id]?.esSello;
  const salida: CambioDeGuia[] = [];
  const comparar = (campo: string, x: ValorCampo | undefined, y: ValorCampo | undefined) => {
    const tx = textoDeValor(x);
    const ty = textoDeValor(y);
    if (tx !== ty) salida.push({ campo, antes: tx, despues: ty });
  };
  const compararMapa = (
    mx: Record<string, ValorCampo> | undefined,
    my: Record<string, ValorCampo> | undefined,
    sufijo: string,
  ) => {
    const ids = new Set([...Object.keys(mx ?? {}), ...Object.keys(my ?? {})]);
    for (const id of [...ids].sort((p, q) => Number(p) - Number(q))) {
      if (esSello(id)) continue;
      comparar(`${nombre(id)}${sufijo}`, mx?.[id], my?.[id]);
    }
  };

  comparar(ETIQUETA_GUIA_CLIENTE, a.numeroGuiaCliente, d.numeroGuiaCliente);
  compararMapa(a.campos, d.campos, '');
  const nCont = Math.min((a.contenedores ?? []).length, (d.contenedores ?? []).length);
  for (let i = 0; i < nCont; i++) compararMapa(a.contenedores![i].campos, d.contenedores![i].campos, ` (contenedor ${i + 1})`);
  const nHac = Math.min((a.haciendas ?? []).length, (d.haciendas ?? []).length);
  for (let i = 0; i < nHac; i++) compararMapa(a.haciendas![i].campos, d.haciendas![i].campos, ` (hacienda ${i + 1})`);
  return salida;
}
