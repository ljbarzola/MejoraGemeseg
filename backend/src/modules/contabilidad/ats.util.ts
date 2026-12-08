/**
 * Etapa 2 de Contabilidad (2026-12-07): ATS (Anexo Transaccional Simplificado) en XML, esquema `at.xsd` del SRI.
 * Funciones puras (sin base de datos): `construirXmlAts(datos)` arma el XML con el orden de nodos del esquema.
 *
 * QUÉ QUEDA FUERA del ATS que genera esta app (hay que declararlo aparte o añadirlo a mano en el DIMM):
 *  - exportaciones; reembolsos (el detalle de comprobantes reembolsados); pagos al exterior y convenios de doble tributación
 *    (un proveedor de tipo EXTERIOR es un error de validación, no se exporta);
 *  - compensaciones (solidarias), ICE (siempre 0.00), partes relacionadas (siempre NO);
 *  - comprobantes electrónicos emitidos en Isyplus (esta app no los conoce: solo ve las facturas internas y las notas de crédito
 *    que se emiten aquí);
 *  - anulados de facturas y notas de crédito internas (solo se declaran las retenciones emitidas anuladas con autorización);
 *  - rendimientos financieros y fideicomisos;
 *  - gastos de caja chica SIN comprobante (no son compra deducible);
 *  - compras con otra tarifa de IVA que 15 % / 5 % (el módulo de gastos solo maneja esas).
 *
 * Supuestos: la fecha de registro de una compra es su fecha de emisión (así el mes del ATS es el mes del comprobante);
 * `secuencial` y `secRetencion1` van sin ceros a la izquierda; las ventas se reportan con tipoEmision F (físico) porque las
 * facturas de esta app son internas.
 */
import { esc } from './sri/sri-xml.util';

export interface RetencionAts {
  establecimiento: string;
  puntoEmision: string;
  secuencial: number;
  /** AAAA-MM-DD */
  fecha: string;
  autorizacion: string;
  /** Retención de renta (una línea por código). */
  air: { codigo: string; base: number; porcentaje: number; valor: number }[];
  /** Retención de IVA ya repartida en las casillas del ATS. */
  iva: { bien10: number; serv20: number; bienes30: number; serv50: number; servicios70: number; serv100: number };
}

export interface CompraAts {
  codSustento: string;
  /** 01 RUC, 02 cédula, 03 pasaporte */
  tpIdProv: string;
  idProv: string;
  /** Solo para tpIdProv 03 */
  denoProv: string;
  tipoComprobante: string;
  /** AAAA-MM-DD */
  fechaRegistro: string;
  fechaEmision: string;
  establecimiento: string;
  puntoEmision: string;
  /** Sin ceros a la izquierda */
  secuencial: string;
  autorizacion: string;
  baseNoGraIva: number;
  baseImponible: number;
  baseImpGrav: number;
  baseImpExe: number;
  montoIva: number;
  total: number;
  /** Códigos de la tabla 24 del SRI: 01 efectivo, 19 tarjeta de crédito, 20 otros con sistema financiero */
  formasPago: string[];
  retencion: RetencionAts | null;
}

export interface VentaAts {
  /** 04 RUC, 05 cédula, 06 pasaporte, 07 consumidor final, 08 exterior */
  tpIdCliente: string;
  idCliente: string;
  /** Solo con tpIdCliente 06 */
  denoCli: string;
  /** 18 documentos autorizados, 04 nota de crédito */
  tipoComprobante: string;
  numeroComprobantes: number;
  baseNoGraIva: number;
  baseImponible: number;
  baseImpGrav: number;
  montoIva: number;
  valorRetIva: number;
  valorRetRenta: number;
}

export interface AnuladoAts {
  tipoComprobante: string;
  establecimiento: string;
  puntoEmision: string;
  secuencialInicio: number;
  secuencialFin: number;
  autorizacion: string;
}

export interface DatosAts {
  ruc: string;
  razonSocial: string;
  /** AAAA-MM */
  mes: string;
  numEstabRuc: number;
  totalVentas: number;
  compras: CompraAts[];
  ventas: VentaAts[];
  ventasEstablecimiento: { codEstab: string; ventasEstab: number }[];
  anulados: AnuladoAts[];
}

export interface OpcionesAts {
  /** Si una compra no tiene retención, incluir `<air>` con el código 332 (no sujeto a retención), base = subtotal, 0 %. */
  air332SinRetencion?: boolean;
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
/** Monto con 2 decimales y punto. */
export const monto = (n: number) => r2(Number(n) || 0).toFixed(2);

/** AAAA-MM-DD → dd/mm/aaaa (el formato del ATS). */
export function fechaAts(dia: string): string {
  const [a, m, d] = dia.split('-');
  return `${d}/${m}/${a}`;
}

/** Razón social para el ATS: MAYÚSCULAS, sin tildes ni signos; solo A-Z, 0-9 y espacio. */
export function razonSocialAts(s: string): string {
  return (s ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[-_/]/g, ' ')
    .replace(/[^A-Z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Casilla de la retención de IVA según el código del comprobante electrónico (9=10 %, 10=20 %, 1=30 %, 11=50 %, 2=70 %, 3=100 %). */
export const CASILLA_IVA: Record<string, keyof RetencionAts['iva']> = {
  '9': 'bien10', '10': 'serv20', '1': 'bienes30', '11': 'serv50', '2': 'servicios70', '3': 'serv100',
};

export const totalRetIva = (r: RetencionAts | null) => (r ? r2(Object.values(r.iva).reduce((s, v) => s + v, 0)) : 0);
export const totalRetRenta = (r: RetencionAts | null) => (r ? r2(r.air.reduce((s, l) => s + l.valor, 0)) : 0);

const nodo = (nombre: string, valor: string | number, sangria: string) => `${sangria}<${nombre}>${esc(String(valor))}</${nombre}>`;

function xmlCompra(c: CompraAts, op: OpcionesAts): string[] {
  const s2 = '      ';
  const s3 = '        ';
  const s4 = '          ';
  const l: string[] = [`    <detalleCompras>`];
  l.push(nodo('codSustento', c.codSustento, s2), nodo('tpIdProv', c.tpIdProv, s2), nodo('idProv', c.idProv, s2));
  l.push(nodo('tipoComprobante', c.tipoComprobante, s2), nodo('parteRel', 'NO', s2));
  if (c.tpIdProv === '03') l.push(nodo('tipoProv', '01', s2), nodo('denoProv', c.denoProv, s2));
  l.push(nodo('fechaRegistro', fechaAts(c.fechaRegistro), s2));
  l.push(nodo('establecimiento', c.establecimiento, s2), nodo('puntoEmision', c.puntoEmision, s2), nodo('secuencial', c.secuencial, s2));
  l.push(nodo('fechaEmision', fechaAts(c.fechaEmision), s2), nodo('autorizacion', c.autorizacion, s2));
  l.push(nodo('baseNoGraIva', monto(c.baseNoGraIva), s2), nodo('baseImponible', monto(c.baseImponible), s2));
  l.push(nodo('baseImpGrav', monto(c.baseImpGrav), s2), nodo('baseImpExe', monto(c.baseImpExe), s2));
  l.push(nodo('montoIce', '0.00', s2), nodo('montoIva', monto(c.montoIva), s2));
  const iva = c.retencion?.iva;
  l.push(nodo('valRetBien10', monto(iva?.bien10 ?? 0), s2), nodo('valRetServ20', monto(iva?.serv20 ?? 0), s2));
  l.push(nodo('valorRetBienes', monto(iva?.bienes30 ?? 0), s2), nodo('valRetServ50', monto(iva?.serv50 ?? 0), s2));
  l.push(nodo('valorRetServicios', monto(iva?.servicios70 ?? 0), s2), nodo('valRetServ100', monto(iva?.serv100 ?? 0), s2));
  l.push(nodo('totbasesImpReemb', '0.00', s2));
  l.push(`${s2}<pagoExterior>`);
  l.push(nodo('pagoLocExt', '01', s3), nodo('paisEfecPago', 'NA', s3), nodo('aplicConvDobTrib', 'NA', s3), nodo('pagExtSujRetNorLeg', 'NA', s3));
  l.push(`${s2}</pagoExterior>`);
  if (c.total >= 500 && c.formasPago.length) {
    l.push(`${s2}<formasDePago>`);
    for (const f of c.formasPago) l.push(nodo('formaPago', f, s3));
    l.push(`${s2}</formasDePago>`);
  }
  const air = c.retencion?.air ?? [];
  // Con retención solo de IVA también va el 332 (el SRI exige detalle de renta si hay comprobante de retención).
  if (air.length || c.retencion || op.air332SinRetencion) {
    l.push(`${s2}<air>`);
    if (air.length) {
      for (const a of air) {
        l.push(`${s3}<detalleAir>`);
        l.push(nodo('codRetAir', a.codigo, s4), nodo('baseImpAir', monto(a.base), s4), nodo('porcentajeAir', monto(a.porcentaje), s4), nodo('valRetAir', monto(a.valor), s4));
        l.push(`${s3}</detalleAir>`);
      }
    } else {
      // Sin retención de renta: el SRI pide el código 332 (no sujeto a retención) con la base de la compra.
      const base = r2(c.baseNoGraIva + c.baseImponible + c.baseImpGrav + c.baseImpExe);
      l.push(`${s3}<detalleAir>`);
      l.push(nodo('codRetAir', '332', s4), nodo('baseImpAir', monto(base), s4), nodo('porcentajeAir', '0.00', s4), nodo('valRetAir', '0.00', s4));
      l.push(`${s3}</detalleAir>`);
    }
    l.push(`${s2}</air>`);
  }
  if (c.retencion) {
    const r = c.retencion;
    l.push(nodo('estabRetencion1', r.establecimiento, s2), nodo('ptoEmiRetencion1', r.puntoEmision, s2));
    l.push(nodo('secRetencion1', String(Number(r.secuencial)), s2), nodo('autRetencion1', r.autorizacion, s2));
    l.push(nodo('fechaEmiRet1', fechaAts(r.fecha), s2));
  }
  l.push(`    </detalleCompras>`);
  return l;
}

function xmlVenta(v: VentaAts): string[] {
  const s2 = '      ';
  const l: string[] = [`    <detalleVentas>`];
  l.push(nodo('tpIdCliente', v.tpIdCliente, s2), nodo('idCliente', v.idCliente, s2));
  if (v.tpIdCliente !== '07') l.push(nodo('parteRelVtas', 'NO', s2));
  if (v.tpIdCliente === '06') l.push(nodo('tipoCliente', v.idCliente.length === 13 ? '02' : '01', s2), nodo('denoCli', v.denoCli, s2));
  l.push(nodo('tipoComprobante', v.tipoComprobante, s2), nodo('tipoEmision', 'F', s2), nodo('numeroComprobantes', v.numeroComprobantes, s2));
  l.push(nodo('baseNoGraIva', monto(v.baseNoGraIva), s2), nodo('baseImponible', monto(v.baseImponible), s2), nodo('baseImpGrav', monto(v.baseImpGrav), s2));
  l.push(nodo('montoIva', monto(v.montoIva), s2), nodo('montoIce', '0.00', s2));
  l.push(nodo('valorRetIva', monto(v.valorRetIva), s2), nodo('valorRetRenta', monto(v.valorRetRenta), s2));
  if (v.tipoComprobante !== '04') l.push(`${s2}<formasDePago>`, nodo('formaPago', '20', '        '), `${s2}</formasDePago>`);
  l.push(`    </detalleVentas>`);
  return l;
}

/** Arma el XML del ATS (UTF-8) con el orden de nodos de `at.xsd`. Las secciones vacías se omiten, salvo ventasEstablecimiento. */
export function construirXmlAts(d: DatosAts, op: OpcionesAts = {}): string {
  const [anio, mes] = d.mes.split('-');
  const s1 = '  ';
  const s2 = '    ';
  const l: string[] = ['<?xml version="1.0" encoding="UTF-8"?>', '<iva>'];
  l.push(nodo('TipoIDInformante', 'R', s1), nodo('IdInformante', d.ruc, s1), nodo('razonSocial', razonSocialAts(d.razonSocial), s1));
  l.push(nodo('Anio', anio, s1), nodo('Mes', mes, s1), nodo('numEstabRuc', String(Math.max(1, d.numEstabRuc)).padStart(3, '0'), s1));
  l.push(nodo('totalVentas', monto(d.totalVentas), s1), nodo('codigoOperativo', 'IVA', s1));
  if (d.compras.length) {
    l.push(`${s1}<compras>`);
    for (const c of d.compras) l.push(...xmlCompra(c, op));
    l.push(`${s1}</compras>`);
  }
  if (d.ventas.length) {
    l.push(`${s1}<ventas>`);
    for (const v of d.ventas) l.push(...xmlVenta(v));
    l.push(`${s1}</ventas>`);
  }
  l.push(`${s1}<ventasEstablecimiento>`);
  const estabs = d.ventasEstablecimiento.length ? d.ventasEstablecimiento : [{ codEstab: '001', ventasEstab: 0 }];
  for (const e of estabs) {
    l.push(`${s2}<ventaEst>`, nodo('codEstab', e.codEstab, '      '), nodo('ventasEstab', monto(e.ventasEstab), '      '), nodo('ivaComp', '0.00', '      '), `${s2}</ventaEst>`);
  }
  l.push(`${s1}</ventasEstablecimiento>`);
  if (d.anulados.length) {
    l.push(`${s1}<anulados>`);
    for (const a of d.anulados) {
      l.push(`${s2}<detalleAnulados>`);
      l.push(nodo('tipoComprobante', a.tipoComprobante, '      '), nodo('establecimiento', a.establecimiento, '      '), nodo('puntoEmision', a.puntoEmision, '      '));
      l.push(nodo('secuencialInicio', a.secuencialInicio, '      '), nodo('secuencialFin', a.secuencialFin, '      '), nodo('autorizacion', a.autorizacion, '      '));
      l.push(`${s2}</detalleAnulados>`);
    }
    l.push(`${s1}</anulados>`);
  }
  l.push('</iva>');
  return l.join('\n') + '\n';
}
