import { BadRequestException } from '@nestjs/common';
import { r2 } from '../../ventas/cotizador-precios.util';
import { calcularTotalesFactura } from '../facturacion.service';

/** Datos del emisor (la empresa), tal como constan en el RUC. */
export interface EmisorSri {
  ambiente: 1 | 2;
  razonSocial: string;
  nombreComercial: string;
  ruc: string;
  dirMatriz: string;
  dirEstablecimiento: string;
  obligadoContabilidad: boolean;
  /** Número de resolución si es contribuyente especial; vacío si no lo es. */
  contribuyenteEspecial: string;
  /** Texto exacto del régimen si aplica (ej. «CONTRIBUYENTE RÉGIMEN RIMPE»); vacío si no. */
  contribuyenteRimpe: string;
  /** Número de resolución si es agente de retención; vacío si no lo es. */
  agenteRetencion: string;
}

export interface FacturaParaSri {
  establecimiento: string;
  puntoEmision: string;
  secuencial: number;
  claveAcceso: string;
  /** 'YYYY-MM-DD' */
  fechaEmision: string;
  fechaVencimiento: string | null;
  clienteTipoId: string;
  clienteIdentificacion: string;
  clienteNombre: string;
  clienteDireccion: string;
  clienteEmail: string;
  clienteTelefono: string;
  observaciones: string;
  descuentoTipo: string;
  descuentoValor: number;
  total: number;
  lineas: { codigo: string; descripcion: string; cantidad: number; precioUnitario: number; ivaPct: number }[];
}

const TIPO_ID_COMPRADOR: Record<string, string> = { RUC: '04', CEDULA: '05', PASAPORTE: '06', CONSUMIDOR_FINAL: '07', EXTERIOR: '08' };
/** Código de la tarifa de IVA en las tablas del SRI. */
const CODIGO_TARIFA_IVA: Record<number, string> = { 0: '0', 5: '5', 12: '2', 13: '10', 14: '3', 15: '4' };

/** Escapa lo que va dentro de un texto o atributo; el resultado ya está en la forma canónica que se firma. */
export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#xD;');
}
const attr = (s: string) => esc(s).replace(/"/g, '&quot;').replace(/\t/g, '&#x9;').replace(/\n/g, '&#xA;');

/** Texto de una sola línea, sin caracteres de control ni espacios sobrantes y con un largo máximo. */
function limpio(s: unknown, max: number): string {
  // eslint-disable-next-line no-control-regex
  return String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
const n2 = (n: number) => r2(n).toFixed(2);
/** Hasta 6 decimales, pero nunca menos de 2 (el SRI acepta de 2 a 6 en cantidad y precio unitario). */
const nHasta6 = (n: number) => {
  const t = (Math.round(n * 1e6) / 1e6).toFixed(6).replace(/0+$/, '');
  return (t.split('.')[1] ?? '').length < 2 ? Number(t).toFixed(2) : t;
};
const tag = (nombre: string, contenido: string, atributos = '') => `<${nombre}${atributos}>${contenido}</${nombre}>`;
const fechaSri = (iso: string) => iso.split('-').reverse().join('/');

function diasEntre(desde: string, hasta: string): number {
  return Math.round((new Date(`${hasta}T00:00:00Z`).getTime() - new Date(`${desde}T00:00:00Z`).getTime()) / 86400000);
}

/**
 * XML de una factura (esquema 1.1.0 del SRI), compacto y sin la firma: sin espacios entre etiquetas y sin etiquetas vacías
 * abreviadas, así el texto que se firma es el mismo que viaja. Los importes se rehacen aquí a nivel de línea
 * (el descuento global se reparte por línea) y deben cuadrar con el total de la factura (tolerancia de 2 centavos).
 */
export function construirXmlFactura(emisor: EmisorSri, f: FacturaParaSri): string {
  if (!f.lineas.length) throw new BadRequestException('La factura no tiene líneas.');
  const tipoComprador = TIPO_ID_COMPRADOR[f.clienteTipoId];
  if (!tipoComprador) throw new BadRequestException('El tipo de identificación del cliente no es válido para el SRI.');
  const identificacion = f.clienteTipoId === 'CONSUMIDOR_FINAL' ? '9999999999999' : limpio(f.clienteIdentificacion, 20);
  const razonComprador = f.clienteTipoId === 'CONSUMIDOR_FINAL' ? 'CONSUMIDOR FINAL' : limpio(f.clienteNombre, 300);
  if (!identificacion || !razonComprador) throw new BadRequestException('Faltan la identificación o el nombre del cliente.');
  if (tipoComprador === '04' && !/^\d{13}$/.test(identificacion)) throw new BadRequestException('El RUC del cliente debe tener 13 dígitos.');
  if (tipoComprador === '05' && !/^\d{10}$/.test(identificacion)) throw new BadRequestException('La cédula del cliente debe tener 10 dígitos.');

  // Importes por línea: bruto, descuento repartido y base.
  const brutos = f.lineas.map((l) => r2(l.cantidad * l.precioUnitario));
  const bruto = brutos.reduce((s, b) => s + b, 0);
  const totDesc = calcularTotalesFactura(f.lineas, f.descuentoTipo, f.descuentoValor).descuento;
  let asignado = 0;
  const descuentos = brutos.map((b, i) => {
    const d = i === brutos.length - 1 ? r2(totDesc - asignado) : bruto > 0 ? r2((totDesc * b) / bruto) : 0;
    asignado += d;
    return d;
  });
  const netos = brutos.map((b, i) => r2(b - descuentos[i]));

  const grupos = new Map<number, number>();
  f.lineas.forEach((l, i) => grupos.set(Number(l.ivaPct) || 0, (grupos.get(Number(l.ivaPct) || 0) ?? 0) + netos[i]));
  const impuestosTotales = [...grupos.entries()].map(([pct, base]) => {
    const codigo = CODIGO_TARIFA_IVA[pct];
    if (codigo === undefined) throw new BadRequestException(`El IVA de ${pct}% no tiene código en el SRI.`);
    return { pct, codigo, base: r2(base), valor: r2((base * pct) / 100) };
  });
  const totalSinImpuestos = r2(netos.reduce((s, x) => s + x, 0));
  const importeTotal = r2(totalSinImpuestos + impuestosTotales.reduce((s, i) => s + i.valor, 0));
  if (Math.abs(importeTotal - f.total) > 0.02) {
    throw new BadRequestException(
      `Los importes de la factura no cuadran con el formato del SRI (la factura dice $${f.total.toFixed(2)} y el SRI calcularía $${importeTotal.toFixed(2)}). Revisa las líneas.`,
    );
  }

  const infoTributaria =
    tag('ambiente', String(emisor.ambiente)) +
    tag('tipoEmision', '1') +
    tag('razonSocial', esc(limpio(emisor.razonSocial, 300))) +
    (emisor.nombreComercial ? tag('nombreComercial', esc(limpio(emisor.nombreComercial, 300))) : '') +
    tag('ruc', emisor.ruc) +
    tag('claveAcceso', f.claveAcceso) +
    tag('codDoc', '01') +
    tag('estab', f.establecimiento) +
    tag('ptoEmi', f.puntoEmision) +
    tag('secuencial', String(f.secuencial).padStart(9, '0')) +
    tag('dirMatriz', esc(limpio(emisor.dirMatriz, 300))) +
    (emisor.agenteRetencion ? tag('agenteRetencion', esc(limpio(emisor.agenteRetencion, 8))) : '') +
    (emisor.contribuyenteRimpe ? tag('contribuyenteRimpe', esc(limpio(emisor.contribuyenteRimpe, 60))) : '');

  const plazo = f.fechaVencimiento ? Math.max(0, diasEntre(f.fechaEmision, f.fechaVencimiento)) : 0;
  const infoFactura =
    tag('fechaEmision', fechaSri(f.fechaEmision)) +
    tag('dirEstablecimiento', esc(limpio(emisor.dirEstablecimiento || emisor.dirMatriz, 300))) +
    (emisor.contribuyenteEspecial ? tag('contribuyenteEspecial', esc(limpio(emisor.contribuyenteEspecial, 13))) : '') +
    tag('obligadoContabilidad', emisor.obligadoContabilidad ? 'SI' : 'NO') +
    tag('tipoIdentificacionComprador', tipoComprador) +
    tag('razonSocialComprador', esc(razonComprador)) +
    tag('identificacionComprador', esc(identificacion)) +
    (limpio(f.clienteDireccion, 300) ? tag('direccionComprador', esc(limpio(f.clienteDireccion, 300))) : '') +
    tag('totalSinImpuestos', n2(totalSinImpuestos)) +
    tag('totalDescuento', n2(totDesc)) +
    tag(
      'totalConImpuestos',
      impuestosTotales
        .map((i) => tag('totalImpuesto', tag('codigo', '2') + tag('codigoPorcentaje', i.codigo) + tag('baseImponible', n2(i.base)) + tag('valor', n2(i.valor))))
        .join(''),
    ) +
    tag('propina', '0.00') +
    tag('importeTotal', n2(importeTotal)) +
    tag('moneda', 'DOLAR') +
    tag('pagos', tag('pago', tag('formaPago', '20') + tag('total', n2(importeTotal)) + tag('plazo', String(plazo)) + tag('unidadTiempo', 'dias')));

  const detalles = f.lineas
    .map((l, i) => {
      const pct = Number(l.ivaPct) || 0;
      const codigo = limpio(l.codigo, 25);
      return tag(
        'detalle',
        (codigo ? tag('codigoPrincipal', esc(codigo)) : '') +
          tag('descripcion', esc(limpio(l.descripcion, 300) || 'Servicio')) +
          tag('cantidad', nHasta6(l.cantidad)) +
          tag('precioUnitario', nHasta6(l.precioUnitario)) +
          tag('descuento', n2(descuentos[i])) +
          tag('precioTotalSinImpuesto', n2(netos[i])) +
          tag('impuestos', tag('impuesto', tag('codigo', '2') + tag('codigoPorcentaje', CODIGO_TARIFA_IVA[pct]) + tag('tarifa', String(pct)) + tag('baseImponible', n2(netos[i])) + tag('valor', n2((netos[i] * pct) / 100)))),
      );
    })
    .join('');

  const adicionales: [string, string][] = [];
  if (limpio(f.clienteEmail, 300)) adicionales.push(['Email', limpio(f.clienteEmail, 300)]);
  if (limpio(f.clienteTelefono, 300)) adicionales.push(['Telefono', limpio(f.clienteTelefono, 300)]);
  if (limpio(f.observaciones, 300)) adicionales.push(['Observaciones', limpio(f.observaciones, 300)]);
  const infoAdicional = adicionales.length
    ? tag('infoAdicional', adicionales.map(([n, v]) => tag('campoAdicional', esc(v), ` nombre="${attr(n)}"`)).join(''))
    : '';

  return tag(
    'factura',
    tag('infoTributaria', infoTributaria) + tag('infoFactura', infoFactura) + tag('detalles', detalles) + infoAdicional,
    ' id="comprobante" version="1.1.0"',
  );
}
