import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { tituloNovedad } from '../custodias/custodias-cobro-hechos.util';
import type { FilaCobro } from './cobro-viajes.service';
import { redondear } from './cobro-viajes.util';

/** «Detalle de servicios» para el cliente: lo que se cobró y por qué. Sin notas internas de Contabilidad ni bitácora. */
export interface ExportCobro {
  empresa: string;
  cliente: string;
  periodo: string;
  filas: FilaCobro[];
}

const IVA_PCT = 15;
const TIPO_LABEL: Record<string, string> = { HACIENDA: 'Hacienda', PUERTO: 'Contenedores', VIP: 'VIP' };

const dosDig = (n: number) => String(n).padStart(2, '0');
/** dd/mm/aaaa hh:mm en hora de Ecuador (UTC-5). */
const fechaHora = (iso: string | null): string => {
  if (!iso) return '—';
  const d = new Date(new Date(iso).getTime() - 5 * 3_600_000);
  return `${dosDig(d.getUTCDate())}/${dosDig(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${dosDig(d.getUTCHours())}:${dosDig(d.getUTCMinutes())}`;
};
const dia = (iso: string) => iso.split('-').reverse().join('/');
const horas = (h: number | null) => (h === null ? '—' : `${h.toFixed(2).replace('.', ',')} h`);
const km = (k: number | null) => (k === null ? '—' : String(k).replace('.', ','));
const novedades = (f: FilaCobro) => f.novedades.map((n) => `${tituloNovedad(n)} (${n.detalle})`).join('; ') || '—';
const extrasTexto = (f: FilaCobro) => (f.precioExtras > 0 && f.extrasDetalle ? f.extrasDetalle : '');

export function totalesCobro(filas: FilaCobro[]) {
  const subtotal = redondear(filas.reduce((s, f) => s + (f.total ?? 0), 0));
  const iva = redondear((subtotal * IVA_PCT) / 100);
  return { subtotal, iva, total: redondear(subtotal + iva), sinPrecio: filas.filter((f) => f.total === null).length };
}

export async function generarExcelCobro(d: ExportCobro): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Detalle de servicios');
  const cols = [
    { h: 'Fecha', w: 11 }, { h: 'Guía', w: 14 }, { h: 'Tipo', w: 13 }, { h: 'Contenedor', w: 20 }, { h: 'Lote', w: 12 },
    { h: 'Origen', w: 24 }, { h: 'Destino', w: 24 }, { h: 'Hora solicitada', w: 17 }, { h: 'Salida', w: 17 }, { h: 'Llegada', w: 17 },
    { h: 'Horas de espera', w: 11 }, { h: 'Km extra', w: 9 }, { h: 'Novedades', w: 40 }, { h: 'Guía firmada', w: 11 },
    { h: 'Valor base', w: 12 }, { h: 'Adicionales', w: 12 }, { h: 'Detalle de adicionales', w: 30 }, { h: 'Total sin IVA', w: 13 }, { h: 'N.º factura', w: 18 },
  ];
  ws.addRow([`${d.empresa} — Detalle de servicios de custodia`]).font = { bold: true, size: 13, color: { argb: 'FF1E3A5F' } };
  ws.addRow([`Cliente: ${d.cliente} · ${d.periodo}`]).font = { bold: true };
  ws.addRow([]);
  const cab = ws.addRow(cols.map((c) => c.h));
  cab.font = { bold: true };
  cab.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0F0F0' } };
  cab.alignment = { vertical: 'middle', wrapText: true };
  cols.forEach((c, i) => { ws.getColumn(i + 1).width = c.w; });
  for (const f of d.filas) {
    ws.addRow([
      dia(f.fecha), f.numeroGuia, TIPO_LABEL[f.tipo] ?? f.tipo, f.contenedores, f.lotes, f.origen, f.destino,
      fechaHora(f.horaProgramada), fechaHora(f.salida), fechaHora(f.llegada), f.esperaHoras ?? '', f.kmExtra ?? '', novedades(f),
      f.firmada ? 'Sí' : 'No', f.precioBase ?? '', f.precioExtras || '', extrasTexto(f), f.total ?? '',
      f.facturaNumero || '',
    ]);
  }
  const t = totalesCobro(d.filas);
  const primeraDatos = 5;
  const ultima = 4 + d.filas.length;
  for (const colMonto of [15, 16, 18]) {
    for (let r = primeraDatos; r <= ultima; r++) ws.getCell(r, colMonto).numFmt = '#,##0.00';
  }
  ws.addRow([]);
  for (const [etiqueta, valor] of [['Subtotal', t.subtotal], [`IVA ${IVA_PCT}%`, t.iva], ['Total', t.total]] as const) {
    const r = ws.addRow([]);
    r.getCell(17).value = etiqueta;
    r.getCell(17).font = { bold: true };
    r.getCell(17).alignment = { horizontal: 'right' };
    r.getCell(18).value = valor;
    r.getCell(18).numFmt = '#,##0.00';
    r.getCell(18).font = { bold: true };
  }
  if (t.sinPrecio > 0) ws.addRow([`Nota: ${t.sinPrecio} ${t.sinPrecio === 1 ? 'viaje todavía sin precio no suma' : 'viajes todavía sin precio no suman'} en los totales.`]).font = { italic: true, color: { argb: 'FFB91C1C' } };
  ws.views = [{ state: 'frozen', ySplit: 4 }];
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function generarPdfCobro(d: ExportCobro): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 28 });
    const partes: Buffer[] = [];
    doc.on('data', (p: Buffer) => partes.push(p));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
    const NAVY = '#1e3a5f';
    const ancho = doc.page.width - 56;
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(14).text(`${d.empresa} — Detalle de servicios de custodia`);
    doc.fillColor('#333').font('Helvetica').fontSize(9).text(`Cliente: ${d.cliente}   ·   ${d.periodo}`);
    doc.moveDown(0.6);
    // Columnas (suman el ancho útil): sin las horas de llegada para que quepa en una hoja horizontal.
    const reparto: [string, number][] = [
      ['Fecha', 0.07], ['Guía', 0.09], ['Contenedor / lote', 0.12], ['Ruta', 0.17], ['Solicitada', 0.08], ['Salida', 0.08],
      ['Espera', 0.06], ['Km extra', 0.05], ['Novedades', 0.14], ['Firmada', 0.05], ['Base', 0.045], ['Adic.', 0.045], ['Total', 0.05],
    ];
    const total = reparto.reduce((s, [, p]) => s + p, 0);
    const colAncho = reparto.map(([, p]) => (p / total) * ancho);
    const pintarFila = (celdas: string[], negrita: boolean, fondo?: string) => {
      doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(7);
      const alto = Math.max(...celdas.map((c, i) => doc.heightOfString(c, { width: colAncho[i] - 4 }))) + 6;
      if (doc.y + alto > doc.page.height - 60) { doc.addPage(); }
      const y = doc.y;
      if (fondo) doc.rect(28, y, ancho, alto).fill(fondo);
      doc.fillColor(negrita ? NAVY : '#222');
      let x = 28;
      celdas.forEach((c, i) => { doc.text(c, x + 2, y + 3, { width: colAncho[i] - 4 }); x += colAncho[i]; });
      doc.y = y + alto;
      doc.moveTo(28, doc.y).lineTo(28 + ancho, doc.y).strokeColor('#e2e8f0').lineWidth(0.5).stroke();
    };
    pintarFila(reparto.map(([h]) => h), true, '#f0f0f0');
    const m = (n: number | null) => (n === null ? '—' : n.toFixed(2));
    for (const f of d.filas) {
      pintarFila([
        dia(f.fecha), f.numeroGuia, [f.contenedores, f.lotes && `lote ${f.lotes}`].filter(Boolean).join(' · ') || '—',
        `${f.origen || '—'} a ${f.destino || '—'}`, fechaHora(f.horaProgramada), fechaHora(f.salida), horas(f.esperaHoras), km(f.kmExtra),
        novedades(f) + (extrasTexto(f) ? ` | Adic.: ${extrasTexto(f)}` : ''), f.firmada ? 'Sí' : 'No', m(f.precioBase), f.precioExtras ? m(f.precioExtras) : '—', m(f.total),
      ], false);
    }
    const t = totalesCobro(d.filas);
    doc.moveDown(0.8);
    doc.font('Helvetica-Bold').fontSize(9).fillColor(NAVY);
    const x = 28 + ancho - 220;
    for (const [e, v] of [['Subtotal', t.subtotal], [`IVA ${IVA_PCT}%`, t.iva], ['Total', t.total]] as const) {
      const y = doc.y;
      doc.text(e, x, y, { width: 120, align: 'right' });
      doc.text(`$ ${v.toFixed(2)}`, x + 130, y, { width: 90, align: 'right' });
    }
    if (t.sinPrecio > 0) {
      doc.moveDown(0.5).font('Helvetica-Oblique').fontSize(8).fillColor('#b91c1c')
        .text(`Nota: ${t.sinPrecio} ${t.sinPrecio === 1 ? 'viaje todavía sin precio no suma' : 'viajes todavía sin precio no suman'} en los totales.`, 28, doc.y, { width: ancho });
    }
    doc.end();
  });
}
