import ExcelJS from 'exceljs';
import { CATEGORIAS_GASTO, MEDIOS_TRANSPORTE, TIPOS_COMPROBANTE } from './gastos.util';

/** Excel del reporte de gastos y de las cuentas por pagar (mismo formato que reportes-excel.util.ts). */

const FORMATO_USD = '#,##0.00';
const dia = (iso?: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '');
type Cols = { header: string; key: string; width: number }[];

function hoja(wb: ExcelJS.Workbook, nombre: string, columnas: Cols, filas: Record<string, unknown>[], dinero: string[], totales?: Record<string, unknown>) {
  const ws = wb.addWorksheet(nombre);
  ws.columns = columnas;
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F0F0' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  filas.forEach((f) => ws.addRow(f));
  if (totales) ws.addRow(totales).font = { bold: true };
  dinero.forEach((k) => (ws.getColumn(k).numFmt = FORMATO_USD));
  return ws;
}

/** Hoja que dice de qué empresas son las cifras (el filtro «Empresas» de la pantalla). */
function hojaEmpresas(wb: ExcelJS.Workbook, empresas: string[] | undefined) {
  if (!empresas?.length) return;
  const ws = wb.addWorksheet('Empresas incluidas');
  ws.columns = [{ header: 'Empresa', key: 'e', width: 34 }];
  ws.getRow(1).font = { bold: true };
  empresas.forEach((e) => ws.addRow({ e }));
}

const ACUM: Cols = [
  { header: 'Gastos', key: 'gastos', width: 9 }, { header: 'Subtotal sin IVA', key: 'subtotal', width: 16 },
  { header: 'IVA', key: 'iva', width: 12 }, { header: 'Total', key: 'total', width: 14 }, { header: 'Saldo por pagar', key: 'saldo', width: 16 },
];
const DIN = ['subtotal', 'iva', 'total', 'saldo'];

export async function excelGastos(r: any): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  hojaEmpresas(wb, r.empresas);
  hoja(wb, 'Por mes', [{ header: 'Mes', key: 'mes', width: 12 }, ...ACUM], r.meses, DIN, { mes: 'Total', ...r.totales });
  // «Por rubro» = por categoría, con el peso de cada una y el acumulado (para ver qué rubros suman el 60 % del gasto).
  let acum = 0;
  const rubros = r.categorias.map((c: any) => {
    const pct = r.totales.subtotal > 0 ? c.subtotal / r.totales.subtotal : 0;
    acum += pct;
    return { ...c, pct, acum };
  });
  const ws = hoja(wb, 'Por categoría', [{ header: 'Categoría', key: 'etiqueta', width: 30 }, ...ACUM, { header: '% del gasto', key: 'pct', width: 12 }, { header: '% acumulado', key: 'acum', width: 13 }],
    rubros, DIN, { etiqueta: 'Total', ...r.totales });
  ws.getColumn('pct').numFmt = '0.0%';
  ws.getColumn('acum').numFmt = '0.0%';
  const vp = r.viaticosPasajes;
  if (vp) {
    hoja(wb, 'Viáticos y pasajes por viaje', [
      { header: 'Viaje o guía', key: 'viaje', width: 26 }, { header: 'Comprobantes', key: 'gastos', width: 14 }, { header: 'Viáticos', key: 'viaticos', width: 14 },
      { header: 'Pasajes', key: 'pasajes', width: 14 }, { header: 'Total', key: 'total', width: 14 },
    ], vp.viajes.map((v: any) => ({ ...v, viaje: v.viaje || 'Sin viaje indicado' })), ['viaticos', 'pasajes', 'total'], { viaje: 'Total', viaticos: vp.totalViaticos, pasajes: vp.totalPasajes, total: vp.totalViaticos + vp.totalPasajes });
    hoja(wb, 'Pasajes por medio', [
      { header: 'Medio de transporte', key: 'etiqueta', width: 28 }, { header: 'Pasajes', key: 'gastos', width: 10 }, { header: 'Total sin IVA', key: 'total', width: 15 }, { header: 'Promedio por pasaje', key: 'promedio', width: 19 },
    ], vp.mediosTransporte, ['total', 'promedio']);
  }
  hoja(wb, 'Por proveedor', [
    { header: 'Proveedor', key: 'proveedorNombre', width: 38 }, { header: 'RUC o cédula', key: 'proveedorIdentificacion', width: 16 }, ...ACUM,
  ], r.proveedores, DIN, { proveedorNombre: 'Total', ...r.totales });
  hoja(wb, 'Detalle', [
    { header: 'Fecha', key: 'fecha', width: 12 }, { header: 'Empresa', key: 'emisorNombre', width: 16 }, { header: 'Proveedor', key: 'proveedorNombre', width: 34 },
    { header: 'RUC o cédula', key: 'proveedorIdentificacion', width: 16 }, { header: 'Comprobante', key: 'tipo', width: 18 },
    { header: 'Número', key: 'numero', width: 20 }, { header: 'Autorización', key: 'autorizacion', width: 52 },
    { header: 'Sustento', key: 'sustento', width: 12 }, { header: 'Categoría', key: 'categoria', width: 24 },
    { header: 'Centro de costo', key: 'centroCosto', width: 16 }, { header: 'Viaje o guía', key: 'viajeRef', width: 18 }, { header: 'Medio de transporte', key: 'medioTransporte', width: 18 },
    { header: 'Base 15%', key: 'subtotal15', width: 12 }, { header: 'Base 5%', key: 'subtotal5', width: 11 },
    { header: 'Base 0%', key: 'subtotal0', width: 11 }, { header: 'No objeto', key: 'subtotalNoObjeto', width: 11 },
    { header: 'Exento', key: 'subtotalExento', width: 11 }, { header: 'IVA', key: 'iva', width: 11 }, { header: 'Total', key: 'total', width: 12 },
    { header: 'Forma de pago', key: 'formaPago', width: 13 }, { header: 'Vence', key: 'vence', width: 12 }, { header: 'Saldo', key: 'saldo', width: 12 },
  ], r.detalle.map((g: any) => ({
    ...g, fecha: dia(g.fechaEmision), tipo: TIPOS_COMPROBANTE[g.tipoComprobante] ?? g.tipoComprobante,
    sustento: g.sustento, categoria: CATEGORIAS_GASTO[g.categoria] ?? g.categoria, medioTransporte: MEDIOS_TRANSPORTE[g.medioTransporte] ?? '',
    formaPago: g.formaPago === 'CREDITO' ? 'Crédito' : 'Contado', vence: dia(g.fechaVencimiento),
  })), ['subtotal15', 'subtotal5', 'subtotal0', 'subtotalNoObjeto', 'subtotalExento', 'iva', 'total', 'saldo']);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function excelCuentasPorPagar(r: any): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  hojaEmpresas(wb, r.empresas);
  hoja(wb, 'Por proveedor', [
    { header: 'Proveedor', key: 'proveedorNombre', width: 38 }, { header: 'RUC o cédula', key: 'proveedorIdentificacion', width: 16 },
    { header: 'Documentos', key: 'documentos', width: 11 }, { header: 'Vencido', key: 'vencido', width: 13 },
    { header: 'Por vencer', key: 'porVencer', width: 13 }, { header: 'Saldo', key: 'saldo', width: 13 }, { header: 'Próximo vencimiento', key: 'vence', width: 18 },
  ], r.proveedores.map((p: any) => ({ ...p, vence: dia(p.venceProximo) })), ['vencido', 'porVencer', 'saldo'],
  { proveedorNombre: 'Total', documentos: r.totales.documentos, vencido: r.totales.vencido, porVencer: r.totales.porVencer, saldo: r.totales.total });
  hoja(wb, 'Documentos', [
    { header: 'Empresa', key: 'emisorNombre', width: 16 }, { header: 'Proveedor', key: 'proveedorNombre', width: 34 }, { header: 'Número', key: 'numero', width: 20 },
    { header: 'Emisión', key: 'emision', width: 12 }, { header: 'Vence', key: 'vence', width: 12 }, { header: 'Total', key: 'total', width: 12 },
    { header: 'Pagado', key: 'pagado', width: 12 }, { header: 'Saldo', key: 'saldo', width: 12 }, { header: 'Situación', key: 'situacion', width: 22 },
  ], r.documentos.map((g: any) => ({
    ...g, emision: dia(g.fechaEmision), vence: dia(g.fechaVencimiento),
    situacion: g.diasParaVencer === null ? 'Sin vencimiento' : g.diasParaVencer < 0 ? `Vencido hace ${-g.diasParaVencer} días` : g.diasParaVencer === 0 ? 'Vence hoy' : `Vence en ${g.diasParaVencer} días`,
  })), ['total', 'pagado', 'saldo']);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
