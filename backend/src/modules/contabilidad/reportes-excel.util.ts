import ExcelJS from 'exceljs';

/** Excel de los reportes de Facturación. Mismas columnas que se ven en pantalla; los importes van como número (USD). */

const encabezado = (ws: ExcelJS.Worksheet) => {
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F0F0' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
};
const FORMATO_USD = '#,##0.00';
const dia = (iso?: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');
const montos = (ws: ExcelJS.Worksheet, keys: string[]) => keys.forEach((k) => (ws.getColumn(k).numFmt = FORMATO_USD));

type Cols = { header: string; key: string; width: number }[];
function hoja(wb: ExcelJS.Workbook, nombre: string, columnas: Cols, filas: Record<string, unknown>[], dinero: string[], totales?: Record<string, unknown>, empresas?: string[]) {
  const ws = wb.addWorksheet(nombre);
  ws.columns = columnas;
  encabezado(ws);
  filas.forEach((f) => ws.addRow(f));
  if (totales) {
    const r = ws.addRow(totales);
    r.font = { bold: true };
  }
  montos(ws, dinero);
  // 2026-12-14: todo reporte dice de qué empresas es (el filtro «Empresas» de la pantalla).
  if (empresas?.length) {
    ws.addRow({});
    const r = ws.addRow({ [columnas[0].key]: `Empresas incluidas: ${empresas.join(', ')}` });
    r.font = { italic: true };
  }
  return ws;
}

export async function excelVentas(r: any): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const dinero = ['facturas', 'base', 'iva', 'total', 'notasCredito', 'neto'].filter((k) => k !== 'facturas');
  hoja(wb, 'Por mes', [
    { header: 'Mes', key: 'mes', width: 12 }, { header: 'Facturas', key: 'facturas', width: 10 }, { header: 'Base imponible', key: 'base', width: 16 },
    { header: 'IVA', key: 'iva', width: 12 }, { header: 'Total facturado', key: 'total', width: 16 },
    { header: 'Notas de crédito', key: 'notasCredito', width: 16 }, { header: 'Venta neta', key: 'neto', width: 14 },
  ], r.meses, dinero, { mes: 'Total', ...r.totales }, r.empresas);
  hoja(wb, 'Por cliente', [
    { header: 'Cliente', key: 'clienteNombre', width: 38 }, { header: 'Identificación', key: 'identificacion', width: 16 },
    { header: 'Facturas', key: 'facturas', width: 10 }, { header: 'Base imponible', key: 'base', width: 16 }, { header: 'IVA', key: 'iva', width: 12 },
    { header: 'Total facturado', key: 'total', width: 16 }, { header: 'Notas de crédito', key: 'notasCredito', width: 16 }, { header: 'Venta neta', key: 'neto', width: 14 },
  ], r.clientes, dinero, { clienteNombre: 'Total', ...r.totales }, r.empresas);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function excelCartera(r: any): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const d = ['alDia', 'd1a30', 'd31a60', 'd61a90', 'masDe90', 'total'];
  hoja(wb, 'Por cliente', [
    { header: 'Cliente', key: 'clienteNombre', width: 38 }, { header: 'Identificación', key: 'identificacion', width: 16 },
    { header: 'Facturas', key: 'facturas', width: 10 }, { header: 'Al día', key: 'alDia', width: 13 }, { header: '1-30 días', key: 'd1a30', width: 13 },
    { header: '31-60 días', key: 'd31a60', width: 13 }, { header: '61-90 días', key: 'd61a90', width: 13 }, { header: 'Más de 90', key: 'masDe90', width: 13 },
    { header: 'Total que debe', key: 'total', width: 16 }, { header: 'Situación', key: 'situacion', width: 14 }, { header: 'Próximo vencimiento', key: 'proximo', width: 19 },
  ], r.clientes.map((c: any) => ({ ...c, situacion: c.semaforo === 'VENCIDO' ? 'Vencido' : c.semaforo === 'POR_VENCER' ? 'Por vencer' : 'Al día', proximo: dia(c.proximoVencimiento) })), d, r.totales, r.empresas);
  hoja(wb, 'Facturas', [
    { header: 'Factura', key: 'numero', width: 20 }, { header: 'Cliente', key: 'clienteNombre', width: 38 }, { header: 'Emisión', key: 'fechaEmision', width: 12 },
    { header: 'Vence', key: 'fechaVencimiento', width: 12 }, { header: 'Total', key: 'total', width: 13 }, { header: 'Saldo', key: 'saldo', width: 13 },
    { header: 'Días vencida', key: 'diasVencida', width: 13 }, { header: 'Empresa', key: 'emisorNombre', width: 18 },
  ], r.facturas.map((f: any) => ({ ...f, fechaEmision: dia(f.fechaEmision), fechaVencimiento: dia(f.fechaVencimiento), diasVencida: f.diasVencida ?? 'Al día' })), ['total', 'saldo'], undefined, r.empresas);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function excelEstadoCuenta(r: any): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  hoja(wb, 'Estado de cuenta', [
    { header: 'Fecha', key: 'fecha', width: 12 }, { header: 'Movimiento', key: 'tipo', width: 18 }, { header: 'Documento', key: 'documento', width: 22 },
    { header: 'Detalle', key: 'detalle', width: 32 }, { header: 'Cargo (factura)', key: 'cargo', width: 16 }, { header: 'Abono', key: 'abono', width: 14 },
    { header: 'Saldo', key: 'saldo', width: 14 },
  ], r.movimientos.map((m: any) => ({ ...m, fecha: dia(m.fecha) })), ['cargo', 'abono', 'saldo'],
  { fecha: 'Total', cargo: r.cargos, abono: r.abonos, saldo: r.saldo }, r.empresas);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function excelRetenciones(filas: any[], empresas?: string[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  hoja(wb, 'Retenciones recibidas', [
    { header: 'Fecha', key: 'fecha', width: 12 }, { header: 'Comprobante', key: 'numeroComprobante', width: 20 }, { header: 'Autorización', key: 'autorizacion', width: 24 },
    { header: 'Cliente', key: 'clienteNombre', width: 36 }, { header: 'Identificación', key: 'clienteIdentificacion', width: 16 }, { header: 'Factura', key: 'facturaNumero', width: 20 },
    { header: '% IVA', key: 'ivaPct', width: 8 }, { header: 'IVA retenido', key: 'ivaValor', width: 14 },
    { header: '% Renta', key: 'rentaPct', width: 9 }, { header: 'Renta retenida', key: 'rentaValor', width: 15 }, { header: 'Total retenido', key: 'total', width: 15 },
    { header: 'Empresa', key: 'emisorNombre', width: 18 },
  ], filas.map((f) => ({ ...f, fecha: dia(f.fecha) })), ['ivaValor', 'rentaValor', 'total'],
  { fecha: 'Total', ivaValor: filas.reduce((s, f) => s + f.ivaValor, 0), rentaValor: filas.reduce((s, f) => s + f.rentaValor, 0), total: filas.reduce((s, f) => s + f.total, 0) }, empresas);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function excelNotasCredito(filas: any[], empresas?: string[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  hoja(wb, 'Notas de crédito', [
    { header: 'Fecha', key: 'fecha', width: 12 }, { header: 'Nota de crédito', key: 'numero', width: 20 }, { header: 'Factura que modifica', key: 'facturaNumero', width: 22 },
    { header: 'Cliente', key: 'clienteNombre', width: 36 }, { header: 'Identificación', key: 'clienteIdentificacion', width: 16 }, { header: 'Motivo', key: 'motivo', width: 40 },
    { header: 'Base imponible', key: 'baseImponible', width: 15 }, { header: 'IVA', key: 'iva', width: 12 }, { header: 'Total', key: 'total', width: 14 },
    { header: 'Empresa', key: 'emisorNombre', width: 18 },
  ], filas.map((f) => ({ ...f, fecha: dia(f.fecha) })), ['baseImponible', 'iva', 'total'],
  { fecha: 'Total', baseImponible: filas.reduce((s, f) => s + f.baseImponible, 0), iva: filas.reduce((s, f) => s + f.iva, 0), total: filas.reduce((s, f) => s + f.total, 0) }, empresas);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function excelAnexo(r: any): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const x = r.resumen;
  const resumen = wb.addWorksheet('Resumen');
  resumen.columns = [{ header: `Anexo de ventas ${r.mes}`, key: 'c', width: 52 }, { header: 'USD', key: 'v', width: 16 }];
  encabezado(resumen);
  const filas: [string, number | null][] = [
    ['Ventas con tarifa 0% (base)', x.ventasBase0], ['Ventas con tarifa gravada (base)', x.ventasBaseGravada], ['IVA de las ventas', x.ventasIva], ['Total facturado', x.ventasTotal],
    ['', null],
    ['Notas de crédito: base con tarifa 0%', x.notasCreditoBase0], ['Notas de crédito: base gravada', x.notasCreditoBaseGravada], ['Notas de crédito: IVA', x.notasCreditoIva], ['Notas de crédito: total', x.notasCreditoTotal],
    ['', null],
    ['IVA que los clientes nos retuvieron', x.retencionesIva], ['Renta que los clientes nos retuvieron', x.retencionesRenta],
    ['', null],
    ['Documento interno: mientras las facturas no sean electrónicas este resumen es un apoyo y no reemplaza lo que se declara.', null],
    [`Empresas incluidas: ${(r.empresas ?? []).join(', ') || 'todas'}`, null],
  ];
  filas.forEach(([c, v]) => resumen.addRow({ c, v }));
  resumen.getColumn('v').numFmt = FORMATO_USD;
  const comun: Cols = [
    { header: 'Tipo de comprobante (código SRI)', key: 'tipoComprobante', width: 18 }, { header: 'Fecha', key: 'fecha', width: 12 }, { header: 'Número', key: 'numero', width: 20 },
    { header: 'Tipo de identificación (código SRI)', key: 'tipoId', width: 18 }, { header: 'Identificación', key: 'identificacion', width: 16 }, { header: 'Cliente', key: 'cliente', width: 36 },
  ];
  const importes: Cols = [
    { header: 'Base tarifa 0%', key: 'base0', width: 14 }, { header: 'Base gravada', key: 'baseGravada', width: 14 },
    { header: 'IVA', key: 'iva', width: 12 }, { header: 'Total', key: 'total', width: 14 },
  ];
  hoja(wb, 'Ventas', [...comun, ...importes], r.ventas.map((v: any) => ({ ...v, fecha: dia(v.fecha) })), ['base0', 'baseGravada', 'iva', 'total'], undefined, r.empresas);
  hoja(wb, 'Notas de crédito', [...comun, { header: 'Factura que modifica', key: 'facturaModificada', width: 20 }, ...importes],
    r.notasCredito.map((v: any) => ({ ...v, fecha: dia(v.fecha) })), ['base0', 'baseGravada', 'iva', 'total'], undefined, r.empresas);
  hoja(wb, 'Retenciones recibidas', [
    { header: 'Fecha', key: 'fecha', width: 12 }, { header: 'Comprobante', key: 'numeroComprobante', width: 20 }, { header: 'Autorización', key: 'autorizacion', width: 24 },
    { header: 'Cliente', key: 'clienteNombre', width: 36 }, { header: 'Identificación', key: 'clienteIdentificacion', width: 16 }, { header: 'Factura', key: 'facturaNumero', width: 20 },
    { header: 'IVA retenido', key: 'ivaValor', width: 14 }, { header: 'Renta retenida', key: 'rentaValor', width: 15 }, { header: 'Total', key: 'total', width: 14 },
  ], r.retenciones.map((v: any) => ({ ...v, fecha: dia(v.fecha) })), ['ivaValor', 'rentaValor', 'total'], undefined, r.empresas);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
