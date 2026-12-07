import type { GuiaCustodia } from './custodia-guia.types';

/** Las columnas de siempre del viaje (de antes de la guía digital): solo se leen para viajes viejos. */
export interface ColumnasCarga {
  contenedores?: string[] | null;
  nombreHacienda?: string | null;
  cantidadSacos?: number | null;
}

/**
 * Lo que el custodio debe haber registrado antes de llegar (2026-12-03): en un viaje de Hacienda, al menos una
 * hacienda con nombre y sacos; en uno de Puerto, el número de al menos un contenedor. La oficina puede crear el
 * viaje sin esto. Un viaje viejo (sin lista en la guía) vale por lo que tenga en las columnas de siempre.
 */
export function cargaFaltante(guia: GuiaCustodia | null | undefined, tipo: string, columnas?: ColumnasCarga | null): string[] {
  const g = guia ?? {};
  if (tipo === 'PUERTO') {
    const enGuia = (g.contenedores ?? []).some((c) => (c.numero ?? '').trim());
    const viejo = !(g.contenedores ?? []).length && (columnas?.contenedores ?? []).some((t) => (t ?? '').trim());
    return enGuia || viejo ? [] : ['el número de al menos un contenedor'];
  }
  if (tipo === 'HACIENDA') {
    const enGuia = (g.haciendas ?? []).some((h) => (h.nombre ?? '').trim() && (h.sacos ?? 0) > 0);
    const viejo = !(g.haciendas ?? []).length && !!(columnas?.nombreHacienda ?? '').trim() && (columnas?.cantidadSacos ?? 0) > 0;
    return enGuia || viejo ? [] : ['al menos una hacienda con nombre y sacos'];
  }
  return [];
}

/** La guía para el celular: si el viaje es de antes de la guía digital, su carga sale de las columnas de siempre. */
export function guiaConCargaDeColumnas(guia: GuiaCustodia, tipo: string, columnas: ColumnasCarga): GuiaCustodia {
  if (tipo === 'PUERTO' && !(guia.contenedores ?? []).length && (columnas.contenedores ?? []).length) {
    return {
      ...guia,
      contenedores: (columnas.contenedores ?? []).map((t) => ({
        numero: String(t).split(' (')[0].trim(), choferNombre: '', choferCedula: '', placaCabezal: '', guia: '', lote: '', cabina: null, campos: {},
      })),
    };
  }
  if (tipo === 'HACIENDA' && !(guia.haciendas ?? []).length && (columnas.nombreHacienda ?? '').trim()) {
    return { ...guia, haciendas: [{ nombre: String(columnas.nombreHacienda), guia: '', sacos: columnas.cantidadSacos ?? null, campos: {} }] };
  }
  return guia;
}
