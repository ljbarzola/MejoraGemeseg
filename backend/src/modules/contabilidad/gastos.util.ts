/**
 * Funciones puras del Lote 1 «Gastos y proveedores» (sin base de datos): catálogos del SRI, validación de la
 * identificación del proveedor, cálculo de totales y lectura del XML de una factura recibida.
 */
import { r2 } from '../ventas/cotizador-precios.util';
import { problemaIdentificacionFiscal } from './facturacion.service';

// ───────────────────────────── Catálogos ─────────────────────────────

/** Tabla 4 del SRI (tipos de comprobante) que se usan en compras y gastos. */
export const TIPOS_COMPROBANTE: Record<string, string> = {
  '01': 'Factura',
  '02': 'Nota de venta',
  '03': 'Liquidación de compra',
  '05': 'Nota de débito',
  '08': 'Boleto o entrada a espectáculo',
  '09': 'Tiquete de máquina registradora',
  '11': 'Pasaje aéreo',
  '12': 'Documento de institución financiera',
  '20': 'Documento de institución del Estado',
  '41': 'Comprobante por reembolso',
  // Cargo del banco (comisión, mantenimiento de cuenta) que no trae comprobante: no va al ATS. Solo lo crea Conciliación.
  '99': 'Sin comprobante (cargo del banco)',
};
/** Tipo de comprobante de un cargo del banco sin comprobante. */
export const TIPO_CARGO_BANCO = '99';
/** Comprobantes con número establecimiento-punto-secuencial (EEE-PPP-SSSSSSSSS). */
export const TIPOS_CON_SERIE = ['01', '02', '03', '05', '41'];
/** Comprobantes que siempre traen número de autorización del SRI. */
export const TIPOS_CON_AUTORIZACION = ['01', '03', '05', '41'];

/** Tabla 5 del SRI: sustento tributario del comprobante. */
export const SUSTENTOS: Record<string, string> = {
  '01': 'Crédito tributario para declaración de IVA (servicios y bienes distintos de inventarios y activos fijos)',
  '02': 'Costo o gasto para declaración de IR (servicios y bienes distintos de inventarios y activos fijos)',
  '03': 'Activo fijo: crédito tributario para declaración de IVA',
  '04': 'Activo fijo: costo o gasto para declaración de IR',
  '05': 'Liquidación de gastos de viaje, hospedaje y alimentación (a nombre de empleados)',
  '06': 'Inventario: crédito tributario para declaración de IVA',
  '07': 'Inventario: costo o gasto para declaración de IR',
  '08': 'Valor pagado para solicitar reembolso de gasto (intermediario)',
  '09': 'Reembolso por siniestros',
  '10': 'Distribución de dividendos, beneficios o utilidades',
  '12': 'Impuestos y retenciones presuntivos',
  '13': 'Valores reconocidos por entidades del sector público',
  '00': 'Casos especiales cuyo sustento no aplica en las opciones anteriores',
};

/** Categorías sencillas de gasto (para el reporte; la cuenta contable llegará con el plan de cuentas). */
export const CATEGORIAS_GASTO: Record<string, string> = {
  ARRIENDO: 'Arriendo',
  SERVICIOS_BASICOS: 'Servicios básicos',
  COMUNICACIONES: 'Telefonía e internet',
  COMBUSTIBLE: 'Combustible y peajes',
  VEHICULOS: 'Mantenimiento de vehículos',
  UNIFORMES_EQUIPOS: 'Uniformes y equipos',
  ARMAMENTO: 'Armamento y municiones',
  SUMINISTROS: 'Suministros de oficina',
  HONORARIOS: 'Honorarios profesionales',
  SEGUROS: 'Seguros',
  IMPUESTOS_TASAS: 'Impuestos, tasas y permisos',
  ALIMENTACION_VIATICOS: 'Alimentación y viáticos',
  PASAJES: 'Pasajes y transporte del personal',
  PUBLICIDAD: 'Publicidad',
  COMISIONES_BANCARIAS: 'Comisiones y gastos bancarios',
  OTROS: 'Otros gastos',
};

/** M-054: medio de transporte de un pasaje (para comparar cuánto cuesta viajar en bus, avión o vehículo propio). */
export const MEDIOS_TRANSPORTE: Record<string, string> = {
  BUS: 'Bus',
  AVION: 'Avión',
  VEHICULO_PROPIO: 'Vehículo propio',
  TAXI: 'Taxi o vehículo contratado',
  OTRO: 'Otro',
};

export const FORMAS_PAGO_GASTO = ['CONTADO', 'CREDITO'] as const;
export const MEDIOS_PAGO_GASTO: Record<string, string> = {
  TRANSFERENCIA: 'Transferencia',
  CHEQUE: 'Cheque',
  EFECTIVO: 'Efectivo',
  TARJETA: 'Tarjeta',
  OTRO: 'Otro',
};
export const TIPOS_ID_PROVEEDOR = ['RUC', 'CEDULA', 'PASAPORTE', 'EXTERIOR'] as const;

export const IVA_15 = 0.15;
export const IVA_5 = 0.05;
/** Diferencia aceptada entre el IVA escrito y el calculado (las facturas redondean línea por línea). */
export const TOLERANCIA_IVA = 0.05;

// ───────────────────────────── Identificación ─────────────────────────────

/** Cédula ecuatoriana: provincia 01-24 o 30, tercer dígito < 6 y dígito verificador (módulo 10). */
export function cedulaValida(c: string): boolean {
  if (!/^\d{10}$/.test(c)) return false;
  const provincia = Number(c.slice(0, 2));
  if (!((provincia >= 1 && provincia <= 24) || provincia === 30)) return false;
  if (Number(c[2]) >= 6) return false;
  let suma = 0;
  for (let i = 0; i < 9; i++) {
    let v = Number(c[i]) * (i % 2 === 0 ? 2 : 1);
    if (v > 9) v -= 9;
    suma += v;
  }
  return (10 - (suma % 10)) % 10 === Number(c[9]);
}

/**
 * Problema de la identificación del proveedor, o null. Reutiliza la regla de clientes (`problemaIdentificacionFiscal`:
 * RUC = 13 dígitos, cédula = 10) y suma lo que el SRI exige siempre: provincia válida, RUC terminado en 001 o más
 * (nunca 000) y cédula con su dígito verificador. El dígito verificador de un RUC de sociedad NO se exige: el SRI
 * emite RUC nuevos que no lo cumplen (la pantalla solo avisa).
 */
export function problemaIdentificacionProveedor(tipo: string, identificacion: string): string | null {
  const id = identificacion.trim();
  if (!id) return 'Escribe el RUC o la cédula del proveedor.';
  const base = problemaIdentificacionFiscal(tipo, id);
  if (base) return base;
  if (tipo === 'CEDULA' && !cedulaValida(id)) return 'La cédula no es válida: revisa los números (el último es un dígito verificador).';
  if (tipo === 'RUC') {
    const provincia = Number(id.slice(0, 2));
    if (!((provincia >= 1 && provincia <= 24) || provincia === 30)) return 'El RUC no es válido: los dos primeros números (la provincia) van del 01 al 24 o son 30.';
    if (id.slice(10) === '000') return 'El RUC no es válido: termina en 001 (o en otro número de establecimiento), nunca en 000.';
    const tercero = Number(id[2]);
    if (tercero < 6 && !cedulaValida(id.slice(0, 10))) return 'El RUC de persona natural no es válido: sus 10 primeros números deben ser una cédula correcta.';
    if (tercero === 7 || tercero === 8) return 'El RUC no es válido: el tercer número no puede ser 7 ni 8.';
  }
  if ((tipo === 'PASAPORTE' || tipo === 'EXTERIOR') && !/^[A-Za-z0-9-]{3,20}$/.test(id)) {
    return 'El pasaporte o la identificación del exterior lleva de 3 a 20 letras o números, sin espacios.';
  }
  return null;
}

// ───────────────────────────── Totales ─────────────────────────────

export interface SubtotalesGasto {
  subtotal15: number;
  subtotal5: number;
  subtotal0: number;
  subtotalNoObjeto: number;
  subtotalExento: number;
}

/** IVA que corresponde a los subtotales (15 % y 5 %). */
export function ivaCalculado(s: SubtotalesGasto): number {
  return r2(r2(s.subtotal15 * IVA_15) + r2(s.subtotal5 * IVA_5));
}

export function totalesGasto(s: SubtotalesGasto, iva: number) {
  const subtotal = r2(s.subtotal15 + s.subtotal5 + s.subtotal0 + s.subtotalNoObjeto + s.subtotalExento);
  return { subtotal, iva: r2(iva), total: r2(subtotal + iva) };
}

/** Número de comprobante con la forma del SRI (001-001-000000123); acepta 001001000000123 o con guiones. */
export function normalizarNumero(tipo: string, numero: string): string | null {
  const limpio = numero.trim().replace(/\s/g, '');
  if (!TIPOS_CON_SERIE.includes(tipo)) return limpio ? limpio.slice(0, 40) : null;
  // Con guiones se aceptan ceros a la izquierda omitidos («1-2-45» = 001-002-000000045); sin guiones, la forma completa.
  const m = /^(\d{1,3})-(\d{1,3})-(\d{1,9})$/.exec(limpio) ?? /^(\d{3})(\d{3})(\d{1,9})$/.exec(limpio);
  if (!m) return null;
  if (Number(m[1]) === 0 || Number(m[2]) === 0 || Number(m[3]) === 0) return null;
  return `${m[1].padStart(3, '0')}-${m[2].padStart(3, '0')}-${m[3].padStart(9, '0')}`;
}

// ───────────────────────────── XML de la factura recibida ─────────────────────────────

export interface FacturaXml {
  proveedor: { identificacion: string; razonSocial: string; nombreComercial: string; direccion: string };
  tipoComprobante: string;
  numero: string;
  autorizacion: string;
  claveAcceso: string;
  fechaEmision: string;
  compradorIdentificacion: string;
  compradorRazonSocial: string;
  subtotales: SubtotalesGasto;
  iva: number;
  importeTotal: number;
  propina: number;
  plazoDias: number | null;
  descripcion: string;
  avisos: string[];
}

export const desescapar = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export function etiqueta(xml: string, nombre: string): string {
  const m = new RegExp(`<${nombre}(?:\\s[^>]*)?>([\\s\\S]*?)</${nombre}>`).exec(xml);
  return m ? desescapar(m[1].trim()) : '';
}
export function bloques(xml: string, nombre: string): string[] {
  return [...xml.matchAll(new RegExp(`<${nombre}(?:\\s[^>]*)?>([\\s\\S]*?)</${nombre}>`, 'g'))].map((m) => m[1]);
}
const numero_ = (s: string) => {
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

/**
 * Lee el XML de una factura electrónica recibida (el que se baja del portal del SRI o llega por correo). Acepta el
 * comprobante solo (`<factura>`) o envuelto en la respuesta de autorización (`<autorizacion>` con `<comprobante>` en CDATA).
 * Devuelve los datos para PRECARGAR el gasto; nada se guarda aquí. Lanza Error con un mensaje para la persona.
 */
export function leerFacturaXml(contenido: string): FacturaXml {
  let xml = contenido.replace(/^﻿/, '');
  let autorizacion = etiqueta(xml, 'numeroAutorizacion');
  const comprobante = /<comprobante>\s*(?:<!\[CDATA\[([\s\S]*?)\]\]>|([\s\S]*?))\s*<\/comprobante>/.exec(xml);
  if (comprobante) xml = comprobante[1] ?? desescapar(comprobante[2] ?? '');
  if (!/<factura[\s>]/.test(xml)) {
    if (/<notaCredito[\s>]/.test(xml)) throw new Error('Este XML es una nota de crédito. Por ahora solo se importan facturas.');
    if (/<comprobanteRetencion[\s>]/.test(xml)) throw new Error('Este XML es un comprobante de retención. Por ahora solo se importan facturas.');
    throw new Error('El archivo no parece el XML de una factura electrónica del SRI.');
  }
  const infoTrib = etiqueta(xml, 'infoTributaria');
  const infoFac = etiqueta(xml, 'infoFactura');
  if (!infoTrib || !infoFac) throw new Error('El XML de la factura está incompleto (falta la información tributaria).');
  const avisos: string[] = [];

  const estab = etiqueta(infoTrib, 'estab');
  const pto = etiqueta(infoTrib, 'ptoEmi');
  const sec = etiqueta(infoTrib, 'secuencial');
  const claveAcceso = etiqueta(infoTrib, 'claveAcceso');
  if (!autorizacion) autorizacion = claveAcceso;

  const [d, m, a] = etiqueta(infoFac, 'fechaEmision').split('/');
  const fechaEmision = d && m && a ? `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : '';

  const subtotales: SubtotalesGasto = { subtotal15: 0, subtotal5: 0, subtotal0: 0, subtotalNoObjeto: 0, subtotalExento: 0 };
  let iva = 0;
  const totalConImpuestos = etiqueta(infoFac, 'totalConImpuestos');
  for (const imp of bloques(totalConImpuestos, 'totalImpuesto')) {
    const codigo = etiqueta(imp, 'codigo');
    const pct = etiqueta(imp, 'codigoPorcentaje');
    const base = numero_(etiqueta(imp, 'baseImponible'));
    const valor = numero_(etiqueta(imp, 'valor'));
    if (codigo !== '2') {
      if (valor > 0) avisos.push(`La factura trae otro impuesto (código ${codigo}) por $${valor.toFixed(2)} que no se registra aparte.`);
      continue;
    }
    if (pct === '4') subtotales.subtotal15 += base;
    else if (pct === '5') subtotales.subtotal5 += base;
    else if (pct === '0') subtotales.subtotal0 += base;
    else if (pct === '6') subtotales.subtotalNoObjeto += base;
    else if (pct === '7') subtotales.subtotalExento += base;
    else {
      const tarifa: Record<string, string> = { '2': '12 %', '3': '14 %', '8': '8 %', '10': '13 %' };
      avisos.push(`La factura tiene IVA de ${tarifa[pct] ?? `código ${pct}`}, que esta pantalla aún no maneja: se puso en «15 %». Revisa los valores antes de guardar.`);
      subtotales.subtotal15 += base;
    }
    iva += valor;
  }
  for (const k of Object.keys(subtotales) as (keyof SubtotalesGasto)[]) subtotales[k] = r2(subtotales[k]);
  iva = r2(iva);

  const importeTotal = r2(numero_(etiqueta(infoFac, 'importeTotal')));
  const propina = r2(numero_(etiqueta(infoFac, 'propina')));
  const calculado = totalesGasto(subtotales, iva).total;
  if (propina > 0) avisos.push(`La factura incluye una propina de $${propina.toFixed(2)} que no se suma al gasto.`);
  if (Math.abs(calculado + propina - importeTotal) > 0.02) {
    avisos.push(`El total del XML ($${importeTotal.toFixed(2)}) no cuadra con la suma de subtotales e IVA ($${calculado.toFixed(2)}). Revisa los valores.`);
  }

  let plazoDias: number | null = null;
  for (const p of bloques(etiqueta(infoFac, 'pagos'), 'pago')) {
    const plazo = numero_(etiqueta(p, 'plazo'));
    const unidad = etiqueta(p, 'unidadTiempo').toLowerCase();
    if (plazo > 0) plazoDias = Math.round(unidad.startsWith('mes') ? plazo * 30 : plazo);
  }

  const detalles = bloques(etiqueta(xml, 'detalles'), 'detalle').map((det) => etiqueta(det, 'descripcion')).filter(Boolean);
  const descripcion = detalles.slice(0, 3).join('; ') + (detalles.length > 3 ? ` y ${detalles.length - 3} más` : '');

  const ruc = etiqueta(infoTrib, 'ruc');
  if (!ruc || !estab || !pto || !sec) throw new Error('El XML no trae el RUC del proveedor o el número de la factura.');
  if (!fechaEmision) throw new Error('El XML no trae la fecha de emisión de la factura.');
  return {
    proveedor: {
      identificacion: ruc,
      razonSocial: etiqueta(infoTrib, 'razonSocial'),
      nombreComercial: etiqueta(infoTrib, 'nombreComercial'),
      direccion: etiqueta(infoFac, 'dirEstablecimiento') || etiqueta(infoTrib, 'dirMatriz'),
    },
    tipoComprobante: etiqueta(infoTrib, 'codDoc') || '01',
    numero: `${estab}-${pto}-${sec.padStart(9, '0')}`,
    autorizacion,
    claveAcceso,
    fechaEmision,
    compradorIdentificacion: etiqueta(infoFac, 'identificacionComprador'),
    compradorRazonSocial: etiqueta(infoFac, 'razonSocialComprador'),
    subtotales,
    iva,
    importeTotal,
    propina,
    plazoDias,
    descripcion: descripcion.slice(0, 500),
    avisos,
  };
}
