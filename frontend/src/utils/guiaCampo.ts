// Los campos de la guía que completa el custodio desde el celular: cuáles son, cuáles faltan y cómo se aplican
// los cambios que todavía no llegaron al servidor (para que la pantalla muestre lo que la persona acaba de escribir).

import { ID_GUIA_CLIENTE, type CampoGuia, type GuiaCustodia, type SelloGuia, type ValorCampo } from '../types/custodiaGuia';
import type { CambioGuia, OperacionCarga } from '../types/custodiaCampo';

export interface GrupoCampos {
  clave: string;
  titulo: string;
  bloque: CambioGuia['bloque'];
  indice?: number;
  campos: CampoGuia[];
  valores: Record<string, ValorCampo>;
}

export const vacio = (v: ValorCampo | undefined): boolean => v === undefined || v === null || v === '';

/**
 * Los grupos de campos que le toca llenar al CUSTODIO (activos y aplicables al tipo de servicio), con sus valores.
 * Los campos-sello quedan fuera: los sellos se registran en la lista «Sellos» (2026-12-03).
 */
export function gruposDelCustodio(tipo: string, definiciones: CampoGuia[], guia: GuiaCustodia): GrupoCampos[] {
  const aplicables = definiciones
    .filter((c) => c.activo !== false && !c.esSello && c.llenaQuien !== 'OFICINA' && (!c.tipoServicio || c.tipoServicio === 'TODOS' || c.tipoServicio === tipo))
    .sort((a, b) => a.orden - b.orden);
  const de = (bloque: string) => aplicables.filter((c) => c.bloque === bloque);
  const grupos: GrupoCampos[] = [];

  // El n.º de guía del cliente va primero: el cliente suele entregar su guía en campo y el custodio la anota (opcional).
  const guiaCliente: CampoGuia = {
    id: ID_GUIA_CLIENTE, tipoServicio: 'TODOS', bloque: 'GENERAL', nombre: 'N.º de guía del cliente', tipo: 'TEXTO', opciones: [],
    obligatorio: false, llenaQuien: 'AMBOS', orden: -1, enPdf: true, esSello: false, activo: true,
  };
  const generales = [guiaCliente, ...de('GENERAL')];
  grupos.push({
    clave: 'GENERAL', titulo: 'Datos del viaje', bloque: 'GENERAL', campos: generales,
    valores: { ...(guia.campos ?? {}), [String(ID_GUIA_CLIENTE)]: guia.numeroGuiaCliente ?? '' },
  });

  const deContenedor = de('CONTENEDOR');
  if (deContenedor.length) {
    (guia.contenedores ?? []).forEach((c, i) => {
      grupos.push({
        clave: `CONTENEDOR:${i}`, titulo: `Contenedor ${i + 1}${c.numero ? ` · ${c.numero}` : ''}`, bloque: 'CONTENEDOR', indice: i,
        campos: deContenedor, valores: c.campos ?? {},
      });
    });
  }

  const deHacienda = de('HACIENDA');
  if (deHacienda.length) {
    (guia.haciendas ?? []).forEach((h, i) => {
      grupos.push({
        clave: `HACIENDA:${i}`, titulo: `Hacienda ${i + 1}${h.nombre ? ` · ${h.nombre}` : ''}`, bloque: 'HACIENDA', indice: i,
        campos: deHacienda, valores: h.campos ?? {},
      });
    });
  }
  return grupos;
}

/**
 * La carga que el custodio debe registrar antes de llegar: en Hacienda, al menos una hacienda con nombre y sacos;
 * en Puerto, el número de al menos un contenedor (la oficina puede crear el viaje sin esto). El servidor exige lo mismo.
 */
export function cargaFaltante(guia: GuiaCustodia, tipo: string): string[] {
  if (tipo === 'PUERTO') return (guia.contenedores ?? []).some((c) => (c.numero ?? '').trim()) ? [] : ['el número de al menos un contenedor'];
  if (tipo === 'HACIENDA') return (guia.haciendas ?? []).some((h) => (h.nombre ?? '').trim() && (h.sacos ?? 0) > 0) ? [] : ['al menos una hacienda con nombre y sacos'];
  return [];
}

/**
 * Los campos de cada hacienda y de cada contenedor se llenan dentro de la hoja de esa hacienda o contenedor
 * (2026-12-17), no en «Completar datos»: allí solo queda lo general del viaje.
 */
export const gruposDeDatos = (grupos: GrupoCampos[]): GrupoCampos[] => grupos.filter((g) => g.bloque === 'GENERAL');
export const gruposDeHacienda = (grupos: GrupoCampos[]): GrupoCampos[] => grupos.filter((g) => g.bloque === 'HACIENDA');
/** Los grupos que se llenan dentro de la carga (haciendas y contenedores). */
export const gruposDeCarga = (grupos: GrupoCampos[]): GrupoCampos[] => grupos.filter((g) => g.bloque !== 'GENERAL');

function camposDeBloque(bloque: 'HACIENDA' | 'CONTENEDOR', tipo: string, definiciones: CampoGuia[], guia: GuiaCustodia, indice: number) {
  const campos = definiciones
    .filter((c) => c.bloque === bloque && c.activo !== false && !c.esSello && c.llenaQuien !== 'OFICINA' && (!c.tipoServicio || c.tipoServicio === 'TODOS' || c.tipoServicio === tipo))
    .sort((a, b) => a.orden - b.orden);
  const lista = bloque === 'HACIENDA' ? guia.haciendas : guia.contenedores;
  return { campos, valores: ((lista ?? [])[indice]?.campos ?? {}) as Record<string, ValorCampo> };
}

/** Los campos de la hacienda `indice` (aunque todavía no exista: así se llenan al agregarla) y sus valores. */
export const camposDeHacienda = (tipo: string, definiciones: CampoGuia[], guia: GuiaCustodia, indice: number) =>
  camposDeBloque('HACIENDA', tipo, definiciones, guia, indice);
/** Lo mismo para el contenedor `indice`. */
export const camposDeContenedor = (tipo: string, definiciones: CampoGuia[], guia: GuiaCustodia, indice: number) =>
  camposDeBloque('CONTENEDOR', tipo, definiciones, guia, indice);

/** Los obligatorios que siguen vacíos, con el nombre que se le muestra a la persona. */
export function camposFaltantes(grupos: GrupoCampos[]): string[] {
  const falta: string[] = [];
  for (const g of grupos) {
    for (const c of g.campos) {
      if (c.obligatorio && vacio(g.valores[String(c.id)])) falta.push(g.bloque === 'GENERAL' ? c.nombre : `${c.nombre} (${g.titulo.split(' · ')[0].toLowerCase()})`);
    }
  }
  return falta;
}

/** Copia de la guía con los cambios aplicados (los que están en la cola sin enviar). */
export function aplicarCambios(guia: GuiaCustodia, cambios: CambioGuia[]): GuiaCustodia {
  if (!cambios.length) return guia;
  const g: GuiaCustodia = JSON.parse(JSON.stringify(guia ?? {}));
  for (const c of cambios) {
    const clave = c.campoId;
    if (c.bloque === 'GENERAL' && clave === String(ID_GUIA_CLIENTE)) {
      g.numeroGuiaCliente = c.valor === null || c.valor === undefined ? '' : String(c.valor);
    } else if (c.bloque === 'GENERAL') {
      g.campos = { ...(g.campos ?? {}), [clave]: c.valor };
    } else if (c.bloque === 'CONTENEDOR') {
      const x = g.contenedores?.[c.indice ?? -1];
      if (x) x.campos = { ...(x.campos ?? {}), [clave]: c.valor };
    } else {
      const x = g.haciendas?.[c.indice ?? -1];
      if (x) x.campos = { ...(x.campos ?? {}), [clave]: c.valor };
    }
  }
  return g;
}

/**
 * Copia de la guía con la carga que el custodio llenó y todavía no llegó al servidor (contenedores, haciendas y
 * sellos), para que la pantalla muestre lo que acaba de escribir. Hace lo mismo que el servidor, en el mismo orden.
 */
export function aplicarCarga(guia: GuiaCustodia, operaciones: OperacionCarga[]): GuiaCustodia {
  if (!operaciones.length) return guia;
  const g: GuiaCustodia = JSON.parse(JSON.stringify(guia ?? {}));
  for (const o of operaciones) {
    if (o.op === 'SELLO') {
      const lista = g.sellos ?? [];
      const previo = lista.find((s) => s.id === o.id);
      const deLaOficina = o.id.startsWith('campo:') || (!!previo && previo.estado !== 'CUSTODIO');
      const igual = !!previo && previo.tipo === o.tipo && previo.numero === o.numero && previo.contenedor === o.contenedor;
      const nuevo: SelloGuia = {
        id: o.id,
        tipo: o.tipo,
        numero: o.numero,
        contenedor: o.contenedor,
        fotoUuid: o.fotoUuid !== undefined ? o.fotoUuid : previo?.fotoUuid ?? null,
        estado: deLaOficina ? (igual ? 'CONFIRMADO' : 'CORREGIDO') : 'CUSTODIO',
      };
      g.sellos = previo ? lista.map((s) => (s.id === o.id ? nuevo : s)) : [...lista, nuevo];
    } else if (o.op === 'SELLO_QUITAR') {
      g.sellos = (g.sellos ?? []).filter((s) => s.id !== o.id);
    } else if (o.op === 'CONTENEDOR') {
      const lista = (g.contenedores = g.contenedores ?? []);
      const previo = lista[o.indice];
      const datos = { numero: o.numero, choferNombre: o.choferNombre, placaCabezal: o.placaCabezal, guia: o.guia, lote: o.lote };
      lista[Math.min(o.indice, lista.length)] = previo ? { ...previo, ...datos } : { ...datos, choferCedula: '', cabina: null, campos: {} };
    } else if (o.op === 'HACIENDA') {
      const lista = (g.haciendas = g.haciendas ?? []);
      const previa = lista[o.indice];
      const datos = { nombre: o.nombre, guia: o.guia, sacos: o.sacos };
      lista[Math.min(o.indice, lista.length)] = previa ? { ...previa, ...datos } : { ...datos, campos: {} };
    }
  }
  return g;
}
