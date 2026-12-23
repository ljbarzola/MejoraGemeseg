/**
 * Comprobantes que RECIBE la empresa y que se cargan en lote desde el SRI:
 *  - el archivo de texto «Comprobantes electrónicos recibidos» (una clave de acceso por fila),
 *  - el XML de una retención recibida (07) y de una nota de crédito de proveedor (04).
 * La factura (01) se lee con `leerFacturaXml` (gastos.util.ts). Funciones puras: no tocan la base ni la red.
 */
import { r2 } from '../ventas/cotizador-precios.util';
import { claveAccesoValida } from './sri/sri-clave-acceso.util';
import { bloques, desescapar, etiqueta } from './gastos.util';

export const TIPOS_RECIBIDOS: Record<string, string> = {
  '01': 'Factura', '03': 'Liquidación de compra', '04': 'Nota de crédito', '05': 'Nota de débito', '06': 'Guía de remisión', '07': 'Retención',
};
/** Cuántos comprobantes se analizan por vez (el resto va en más lotes). */
export const MAX_POR_LOTE = 50;
/** Máximo de filas que acepta un archivo del SRI. */
export const MAX_FILAS_ARCHIVO = 5000;

export interface ClaveLeida {
  clave: string;
  /** Tipo de comprobante que dice la propia clave (posiciones 9 y 10). */
  tipo: string;
  fecha: string;
  rucEmisor: string;
  numero: string;
  /** Datos extra de la fila del archivo (solo para mostrar si el SRI no devuelve el XML). */
  razonSocial?: string;
  total?: number;
}

export interface ArchivoSriLeido {
  claves: ClaveLeida[];
  /** Filas con clave repetida (se cuentan una sola vez). */
  repetidas: number;
  /** Filas con algo que parece clave pero no lo es (largo o verificador incorrecto). */
  invalidas: { fila: number; texto: string }[];
  /** Filas sin ninguna clave (encabezados, filas vacías o de totales). */
  sinClave: number;
}

/** Descompone una clave de acceso (no valida el verificador). */
export function descomponerClave(clave: string): Omit<ClaveLeida, 'clave'> {
  const dd = clave.slice(0, 2), mm = clave.slice(2, 4), aaaa = clave.slice(4, 8);
  return {
    tipo: clave.slice(8, 10),
    fecha: `${aaaa}-${mm}-${dd}`,
    rucEmisor: clave.slice(10, 23),
    numero: `${clave.slice(24, 27)}-${clave.slice(27, 30)}-${clave.slice(30, 39)}`,
  };
}

const num = (s: string) => {
  const n = Number(String(s ?? '').replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : undefined;
};

/**
 * Lee el TXT «Comprobantes electrónicos recibidos» del portal SRI en línea. Es texto separado por tabulaciones con un
 * encabezado (COMPROBANTE, SERIE_COMPROBANTE, RUC_EMISOR, RAZON_SOCIAL_EMISOR, FECHA_EMISION, FECHA_AUTORIZACION, TIPO_EMISION,
 * IDENTIFICACION_RECEPTOR, CLAVE_ACCESO, NUMERO_AUTORIZACION, IMPORTE_TOTAL). Para no depender del orden ni del separador, la
 * clave se busca como el número de 49 dígitos de cada fila; el encabezado, si está, solo aporta nombre y total para mostrar.
 */
export function leerArchivoSri(contenido: string): ArchivoSriLeido {
  const lineas = contenido.replace(/^﻿/, '').split(/\r?\n/);
  const out: ArchivoSriLeido = { claves: [], repetidas: 0, invalidas: [], sinClave: 0 };
  const vistas = new Set<string>();
  const cab: { cols: string[] | null } = { cols: null };
  let sep = '\t';
  lineas.forEach((linea, i) => {
    if (!linea.trim()) return;
    if (/CLAVE_ACCESO/i.test(linea)) {
      sep = linea.includes('\t') ? '\t' : linea.includes(';') ? ';' : ',';
      cab.cols = linea.split(sep).map((c) => c.trim().toUpperCase().replace(/"/g, ''));
      return;
    }
    const campos = linea.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
    const candidatos = linea.match(/\d{40,}/g) ?? [];
    if (!candidatos.length) { out.sinClave++; return; }
    const clave = candidatos.find((c) => c.length === 49) ?? candidatos[0] ?? '';
    if (clave.length !== 49 || !claveAccesoValida(clave)) {
      out.invalidas.push({ fila: i + 1, texto: clave.slice(0, 60) });
      return;
    }
    if (vistas.has(clave)) { out.repetidas++; return; }
    vistas.add(clave);
    const dato = (nombre: string) => (cab.cols ? campos[cab.cols.indexOf(nombre)] : undefined);
    out.claves.push({ clave, ...descomponerClave(clave), razonSocial: dato('RAZON_SOCIAL_EMISOR') || undefined, total: num(dato('IMPORTE_TOTAL') ?? '') });
  });
  return out;
}

// ───────────────────────── XML de retención recibida y nota de crédito ─────────────────────────

const fechaIso = (ddmmaaaa: string) => {
  const [d, m, a] = ddmmaaaa.split('/');
  return d && m && a ? `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : '';
};
const numeroFormato = (n: string) => {
  const d = n.replace(/\D/g, '');
  return d.length === 15 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : n.trim();
};

/** Saca el comprobante de la respuesta de autorización (`<comprobante>` en CDATA) o lo devuelve tal cual. */
export function desenvolverComprobante(contenido: string): { xml: string; autorizacion: string } {
  let xml = contenido.replace(/^﻿/, '');
  const autorizacion = etiqueta(xml, 'numeroAutorizacion');
  const c = /<comprobante>\s*(?:<!\[CDATA\[([\s\S]*?)\]\]>|([\s\S]*?))\s*<\/comprobante>/.exec(xml);
  if (c) xml = c[1] ?? desescapar(c[2] ?? '');
  return { xml, autorizacion };
}

/** Qué comprobante es un XML (por su etiqueta raíz). */
export function tipoDeXml(contenido: string): string {
  const { xml } = desenvolverComprobante(contenido);
  if (/<factura[\s>]/.test(xml)) return '01';
  if (/<notaCredito[\s>]/.test(xml)) return '04';
  if (/<notaDebito[\s>]/.test(xml)) return '05';
  if (/<comprobanteRetencion[\s>]/.test(xml)) return '07';
  if (/<liquidacionCompra[\s>]/.test(xml)) return '03';
  if (/<guiaRemision[\s>]/.test(xml)) return '06';
  return '';
}

export interface RetencionDoc {
  /** Factura retenida: 001-001-000000123. */
  numeroFactura: string;
  fechaFactura: string;
  renta: { base: number; valor: number };
  iva: { base: number; valor: number };
  total: number;
}
export interface RetencionXml {
  claveAcceso: string;
  autorizacion: string;
  numero: string;
  fechaEmision: string;
  /** Quien retuvo (el cliente de la empresa). */
  agente: { identificacion: string; razonSocial: string };
  /** A quién se le retuvo (nuestra empresa). */
  sujeto: { identificacion: string; razonSocial: string };
  docs: RetencionDoc[];
  avisos: string[];
}

export function leerRetencionXml(contenido: string): RetencionXml {
  const { xml, autorizacion: aut } = desenvolverComprobante(contenido);
  if (!/<comprobanteRetencion[\s>]/.test(xml)) throw new Error('El archivo no es el XML de un comprobante de retención.');
  const trib = etiqueta(xml, 'infoTributaria');
  const info = etiqueta(xml, 'infoCompRetencion');
  if (!trib || !info) throw new Error('El XML de la retención está incompleto.');
  const claveAcceso = etiqueta(trib, 'claveAcceso');
  const avisos: string[] = [];
  const grupos = new Map<string, RetencionDoc>();
  const sumar = (numero: string, fecha: string, codigo: string, base: number, valor: number) => {
    const g = grupos.get(numero) ?? { numeroFactura: numero, fechaFactura: fecha, renta: { base: 0, valor: 0 }, iva: { base: 0, valor: 0 }, total: 0 };
    if (codigo === '1') { g.renta.base += base; g.renta.valor += valor; }
    else if (codigo === '2') { g.iva.base += base; g.iva.valor += valor; }
    else if (valor > 0) avisos.push(`La retención trae otro impuesto (código ${codigo}) por $${valor.toFixed(2)} que no se registra.`);
    grupos.set(numero, g);
  };
  const docsV2 = bloques(xml, 'docSustento');
  if (docsV2.length) {
    for (const d of docsV2) {
      const numero = numeroFormato(etiqueta(d, 'numDocSustento'));
      const fecha = fechaIso(etiqueta(d, 'fechaEmisionDocSustento'));
      for (const r of bloques(d, 'retencion')) {
        sumar(numero, fecha, etiqueta(r, 'codigo'), num(etiqueta(r, 'baseImponible')) ?? 0, num(etiqueta(r, 'valorRetenido')) ?? 0);
      }
    }
  } else {
    for (const i of bloques(etiqueta(xml, 'impuestos'), 'impuesto')) {
      sumar(numeroFormato(etiqueta(i, 'numDocSustento')), fechaIso(etiqueta(i, 'fechaEmisionDocSustento')), etiqueta(i, 'codigo'),
        num(etiqueta(i, 'baseImponible')) ?? 0, num(etiqueta(i, 'valorRetenido')) ?? 0);
    }
  }
  const docs = [...grupos.values()].map((g) => ({
    ...g, renta: { base: r2(g.renta.base), valor: r2(g.renta.valor) }, iva: { base: r2(g.iva.base), valor: r2(g.iva.valor) }, total: r2(g.renta.valor + g.iva.valor),
  }));
  if (!docs.length) throw new Error('El XML de la retención no trae ninguna factura retenida.');
  const estab = etiqueta(trib, 'estab'), pto = etiqueta(trib, 'ptoEmi'), sec = etiqueta(trib, 'secuencial');
  return {
    claveAcceso, autorizacion: aut || claveAcceso,
    numero: `${estab}-${pto}-${sec.padStart(9, '0')}`,
    fechaEmision: fechaIso(etiqueta(info, 'fechaEmision')),
    agente: { identificacion: etiqueta(trib, 'ruc'), razonSocial: etiqueta(trib, 'razonSocial') },
    sujeto: { identificacion: etiqueta(info, 'identificacionSujetoRetenido'), razonSocial: etiqueta(info, 'razonSocialSujetoRetenido') },
    docs, avisos,
  };
}

export interface NotaCreditoXml {
  claveAcceso: string;
  autorizacion: string;
  numero: string;
  fechaEmision: string;
  proveedor: { identificacion: string; razonSocial: string };
  comprador: { identificacion: string; razonSocial: string };
  /** Factura que corrige. */
  numeroFacturaModificada: string;
  motivo: string;
  subtotal: number;
  iva: number;
  total: number;
}

export function leerNotaCreditoXml(contenido: string): NotaCreditoXml {
  const { xml, autorizacion: aut } = desenvolverComprobante(contenido);
  if (!/<notaCredito[\s>]/.test(xml)) throw new Error('El archivo no es el XML de una nota de crédito.');
  const trib = etiqueta(xml, 'infoTributaria');
  const info = etiqueta(xml, 'infoNotaCredito');
  if (!trib || !info) throw new Error('El XML de la nota de crédito está incompleto.');
  let iva = 0;
  for (const t of bloques(etiqueta(info, 'totalConImpuestos'), 'totalImpuesto')) if (etiqueta(t, 'codigo') === '2') iva += num(etiqueta(t, 'valor')) ?? 0;
  const claveAcceso = etiqueta(trib, 'claveAcceso');
  const subtotal = r2(num(etiqueta(info, 'totalSinImpuestos')) ?? 0);
  return {
    claveAcceso, autorizacion: aut || claveAcceso,
    numero: `${etiqueta(trib, 'estab')}-${etiqueta(trib, 'ptoEmi')}-${etiqueta(trib, 'secuencial').padStart(9, '0')}`,
    fechaEmision: fechaIso(etiqueta(info, 'fechaEmision')),
    proveedor: { identificacion: etiqueta(trib, 'ruc'), razonSocial: etiqueta(trib, 'razonSocial') },
    comprador: { identificacion: etiqueta(info, 'identificacionComprador'), razonSocial: etiqueta(info, 'razonSocialComprador') },
    numeroFacturaModificada: numeroFormato(etiqueta(info, 'numDocModificado')),
    motivo: etiqueta(info, 'motivo'),
    subtotal, iva: r2(iva), total: r2(num(etiqueta(info, 'valorModificacion')) ?? subtotal + iva),
  };
}
