/**
 * Datos de EJEMPLO para probar la carga en lote de comprobantes recibidos. Nada es real: los RUC, nombres y claves son inventados
 * (las claves llevan su dígito verificador correcto para pasar la validación). Se usa en los tests y en el script de prueba local.
 */
import { generarClaveAcceso } from '../../src/modules/contabilidad/sri/sri-clave-acceso.util';

export const RUC_EMPRESA = '1790000000001';
export const RUC_PROVEEDOR = '0990000000001';
export const RUC_CLIENTE = '1790000001001';

const dd = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export function claveEjemplo(o: { fecha: string; tipo: string; ruc: string; secuencial: number; codigo?: string }): string {
  return generarClaveAcceso({
    fechaEmision: o.fecha, tipoComprobante: o.tipo, ruc: o.ruc, ambiente: 2, establecimiento: '001', puntoEmision: '001',
    secuencial: o.secuencial, codigoNumerico: o.codigo ?? '12345678',
  });
}

export function facturaEjemplo(o: {
  fecha: string; secuencial: number; base?: number; ruc?: string; nombre?: string; comprador?: string; descripcion?: string; plazo?: number;
}): { clave: string; xml: string; numero: string; total: number } {
  const base = o.base ?? 100;
  const iva = Math.round(base * 15) / 100;
  const total = Math.round((base + iva) * 100) / 100;
  const ruc = o.ruc ?? RUC_PROVEEDOR;
  const clave = claveEjemplo({ fecha: o.fecha, tipo: '01', ruc, secuencial: o.secuencial });
  const sec = String(o.secuencial).padStart(9, '0');
  const xml = `<?xml version="1.0" encoding="UTF-8"?><factura id="comprobante" version="1.1.0"><infoTributaria><ambiente>2</ambiente><tipoEmision>1</tipoEmision>` +
    `<razonSocial>${o.nombre ?? 'EJEMPLO PROVEEDOR S.A.'}</razonSocial><nombreComercial>EJEMPLO PROV</nombreComercial><ruc>${ruc}</ruc><claveAcceso>${clave}</claveAcceso>` +
    `<codDoc>01</codDoc><estab>001</estab><ptoEmi>001</ptoEmi><secuencial>${sec}</secuencial><dirMatriz>CALLE EJEMPLO 123</dirMatriz></infoTributaria>` +
    `<infoFactura><fechaEmision>${dd(o.fecha)}</fechaEmision><dirEstablecimiento>CALLE EJEMPLO 123</dirEstablecimiento><tipoIdentificacionComprador>04</tipoIdentificacionComprador>` +
    `<razonSocialComprador>EJEMPLO EMPRESA</razonSocialComprador><identificacionComprador>${o.comprador ?? RUC_EMPRESA}</identificacionComprador>` +
    `<totalSinImpuestos>${base.toFixed(2)}</totalSinImpuestos><totalDescuento>0.00</totalDescuento><totalConImpuestos><totalImpuesto><codigo>2</codigo><codigoPorcentaje>4</codigoPorcentaje>` +
    `<baseImponible>${base.toFixed(2)}</baseImponible><valor>${iva.toFixed(2)}</valor></totalImpuesto></totalConImpuestos><propina>0.00</propina><importeTotal>${total.toFixed(2)}</importeTotal><moneda>DOLAR</moneda>` +
    (o.plazo ? `<pagos><pago><formaPago>20</formaPago><total>${total.toFixed(2)}</total><plazo>${o.plazo}</plazo><unidadTiempo>dias</unidadTiempo></pago></pagos>` : '') +
    `</infoFactura><detalles><detalle><descripcion>${o.descripcion ?? 'EJEMPLO servicio de mantenimiento'}</descripcion><cantidad>1</cantidad><precioUnitario>${base.toFixed(2)}</precioUnitario>` +
    `<descuento>0.00</descuento><precioTotalSinImpuesto>${base.toFixed(2)}</precioTotalSinImpuesto></detalle></detalles></factura>`;
  return { clave, xml, numero: `001-001-${sec}`, total };
}

export function retencionEjemplo(o: { fecha: string; secuencial: number; agente?: string; sujeto?: string; facturaNumero: string; facturaFecha: string; baseRenta: number; pctRenta: number; baseIva?: number; pctIva?: number }): { clave: string; xml: string; numero: string } {
  const agente = o.agente ?? RUC_CLIENTE;
  const clave = claveEjemplo({ fecha: o.fecha, tipo: '07', ruc: agente, secuencial: o.secuencial, codigo: '87654321' });
  const sec = String(o.secuencial).padStart(9, '0');
  const valRenta = Math.round(o.baseRenta * o.pctRenta) / 100;
  const impuestos = [`<retencion><codigo>1</codigo><codigoRetencion>303</codigoRetencion><baseImponible>${o.baseRenta.toFixed(2)}</baseImponible><porcentajeRetener>${o.pctRenta}</porcentajeRetener><valorRetenido>${valRenta.toFixed(2)}</valorRetenido></retencion>`];
  if (o.baseIva && o.pctIva) {
    const v = Math.round(o.baseIva * o.pctIva) / 100;
    impuestos.push(`<retencion><codigo>2</codigo><codigoRetencion>9</codigoRetencion><baseImponible>${o.baseIva.toFixed(2)}</baseImponible><porcentajeRetener>${o.pctIva}</porcentajeRetener><valorRetenido>${v.toFixed(2)}</valorRetenido></retencion>`);
  }
  const xml = `<?xml version="1.0" encoding="UTF-8"?><comprobanteRetencion id="comprobante" version="2.0.0"><infoTributaria><ambiente>2</ambiente><tipoEmision>1</tipoEmision>` +
    `<razonSocial>EJEMPLO CLIENTE S.A.</razonSocial><ruc>${agente}</ruc><claveAcceso>${clave}</claveAcceso><codDoc>07</codDoc><estab>001</estab><ptoEmi>001</ptoEmi><secuencial>${sec}</secuencial>` +
    `<dirMatriz>AV EJEMPLO</dirMatriz></infoTributaria><infoCompRetencion><fechaEmision>${dd(o.fecha)}</fechaEmision><obligadoContabilidad>SI</obligadoContabilidad>` +
    `<tipoIdentificacionSujetoRetenido>04</tipoIdentificacionSujetoRetenido><razonSocialSujetoRetenido>EJEMPLO EMPRESA</razonSocialSujetoRetenido>` +
    `<identificacionSujetoRetenido>${o.sujeto ?? RUC_EMPRESA}</identificacionSujetoRetenido><periodoFiscal>${o.fecha.slice(5, 7)}/${o.fecha.slice(0, 4)}</periodoFiscal></infoCompRetencion>` +
    `<docsSustento><docSustento><codSustento>01</codSustento><codDocSustento>01</codDocSustento><numDocSustento>${o.facturaNumero.replace(/-/g, '')}</numDocSustento>` +
    `<fechaEmisionDocSustento>${dd(o.facturaFecha)}</fechaEmisionDocSustento><retenciones>${impuestos.join('')}</retenciones></docSustento></docsSustento></comprobanteRetencion>`;
  return { clave, xml, numero: `001-001-${sec}` };
}

export function notaCreditoEjemplo(o: { fecha: string; secuencial: number; facturaNumero: string; base?: number; ruc?: string }): { clave: string; xml: string; numero: string; total: number } {
  const base = o.base ?? 20;
  const iva = Math.round(base * 15) / 100;
  const total = Math.round((base + iva) * 100) / 100;
  const ruc = o.ruc ?? RUC_PROVEEDOR;
  const clave = claveEjemplo({ fecha: o.fecha, tipo: '04', ruc, secuencial: o.secuencial, codigo: '11223344' });
  const sec = String(o.secuencial).padStart(9, '0');
  const xml = `<?xml version="1.0" encoding="UTF-8"?><notaCredito id="comprobante" version="1.1.0"><infoTributaria><ambiente>2</ambiente><tipoEmision>1</tipoEmision>` +
    `<razonSocial>EJEMPLO PROVEEDOR S.A.</razonSocial><ruc>${ruc}</ruc><claveAcceso>${clave}</claveAcceso><codDoc>04</codDoc><estab>001</estab><ptoEmi>001</ptoEmi><secuencial>${sec}</secuencial>` +
    `<dirMatriz>CALLE EJEMPLO 123</dirMatriz></infoTributaria><infoNotaCredito><fechaEmision>${dd(o.fecha)}</fechaEmision><tipoIdentificacionComprador>04</tipoIdentificacionComprador>` +
    `<razonSocialComprador>EJEMPLO EMPRESA</razonSocialComprador><identificacionComprador>${RUC_EMPRESA}</identificacionComprador><codDocModificado>01</codDocModificado>` +
    `<numDocModificado>${o.facturaNumero}</numDocModificado><fechaEmisionDocSustento>${dd(o.fecha)}</fechaEmisionDocSustento><totalSinImpuestos>${base.toFixed(2)}</totalSinImpuestos>` +
    `<valorModificacion>${total.toFixed(2)}</valorModificacion><moneda>DOLAR</moneda><totalConImpuestos><totalImpuesto><codigo>2</codigo><codigoPorcentaje>4</codigoPorcentaje>` +
    `<baseImponible>${base.toFixed(2)}</baseImponible><valor>${iva.toFixed(2)}</valor></totalImpuesto></totalConImpuestos><motivo>EJEMPLO devolución parcial</motivo></infoNotaCredito></notaCredito>`;
  return { clave, xml, numero: `001-001-${sec}`, total };
}

/** Archivo de texto como el «Comprobantes electrónicos recibidos» del SRI (tabulaciones, encabezado y una fila por comprobante). */
export function archivoSriEjemplo(filas: { clave: string; serie: string; razon: string; fecha: string; total: number; tipo?: string }[]): string {
  const cab = ['COMPROBANTE', 'SERIE_COMPROBANTE', 'RUC_EMISOR', 'RAZON_SOCIAL_EMISOR', 'FECHA_EMISION', 'FECHA_AUTORIZACION', 'TIPO_EMISION', 'IDENTIFICACION_RECEPTOR', 'CLAVE_ACCESO', 'NUMERO_AUTORIZACION', 'IMPORTE_TOTAL'];
  const lineas = filas.map((f) => [
    f.tipo ?? 'Factura', f.serie, f.clave.slice(10, 23), f.razon, dd(f.fecha), `${dd(f.fecha)} 10:00:00`, 'NORMAL', RUC_EMPRESA, f.clave, f.clave, f.total.toFixed(2),
  ].join('\t'));
  return [cab.join('\t'), ...lineas].join('\r\n') + '\r\n';
}

/** Respuesta SOAP de `autorizacionComprobante` con el comprobante autorizado (para pruebas sin tocar el SRI). */
export function respuestaSoapEjemplo(clave: string, xml: string, estado = 'AUTORIZADO'): string {
  return `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><ns2:autorizacionComprobanteResponse xmlns:ns2="http://ec.gob.sri.ws.autorizacion">` +
    `<RespuestaAutorizacionComprobante><claveAccesoConsultada>${clave}</claveAccesoConsultada><numeroComprobantes>1</numeroComprobantes><autorizaciones><autorizacion>` +
    `<estado>${estado}</estado><numeroAutorizacion>${clave}</numeroAutorizacion><fechaAutorizacion>2026-12-20T10:00:00-05:00</fechaAutorizacion><ambiente>PRODUCCION</ambiente>` +
    `<comprobante><![CDATA[${xml}]]></comprobante><mensajes/></autorizacion></autorizaciones></RespuestaAutorizacionComprobante></ns2:autorizacionComprobanteResponse></soap:Body></soap:Envelope>`;
}
export const respuestaSoapVacia = (clave: string) =>
  `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><ns2:autorizacionComprobanteResponse xmlns:ns2="http://ec.gob.sri.ws.autorizacion"><RespuestaAutorizacionComprobante>` +
  `<claveAccesoConsultada>${clave}</claveAccesoConsultada><numeroComprobantes>0</numeroComprobantes><autorizaciones/></RespuestaAutorizacionComprobante></ns2:autorizacionComprobanteResponse></soap:Body></soap:Envelope>`;
