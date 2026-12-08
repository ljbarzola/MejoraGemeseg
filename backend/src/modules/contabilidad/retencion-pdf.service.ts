import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';

const NAVY = '#1e3a5f';
const GOLD = '#d4a017';
const GRIS = '#4a5568';
const LINEA = '#e2e8f0';

const usd = (n: number) =>
  `$${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (n: number) => String(Math.round((Number(n) || 0) * 100) / 100);
function fecha(s?: string | null): string {
  if (!s) return '—';
  const [y, m, d] = s.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export interface RetencionParaPdf {
  numero: string;
  fecha: string;
  estado: string;
  autorizacion: string;
  anuladoMotivo?: string | null;
  ejercicioFiscal: string;
  proveedorNombre: string;
  proveedorIdentificacion: string;
  gastoNumero: string;
  totalRenta: number;
  totalIva: number;
  total: number;
  gasto: { fechaEmision: string; tipoComprobante: string; subtotal: number; iva: number; total: number };
  lineas: { impuesto: string; codigo: string; descripcion: string; base: number; porcentaje: number; valor: number }[];
}

/** PDF del comprobante de retención emitido a un proveedor (documento interno mientras no tenga autorización del SRI). */
@Injectable()
export class RetencionPdfService {
  async generar(
    ret: RetencionParaPdf,
    emisor: { razonSocial: string; ruc: string; direccion: string },
    tipoComprobanteNombre: string,
  ): Promise<Buffer> {
    const doc: any = new (PDFDocument as any)({ margin: 40, size: 'LETTER' });
    const chunks: Buffer[] = [];
    const listo = new Promise<Buffer>((resolve, reject) => {
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
    });
    const izq = 40;
    const ancho = doc.page.width - 80;
    const derecha = izq + ancho;

    // Encabezado: emisor a la izquierda, título y número a la derecha.
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(16).text((emisor.razonSocial || 'Empresa').toUpperCase(), izq, 40, { width: ancho * 0.55 });
    doc.fillColor(GRIS).font('Helvetica').fontSize(9);
    if (emisor.ruc) doc.text(`RUC: ${emisor.ruc}`, izq, doc.y, { width: ancho * 0.55 });
    if (emisor.direccion) doc.text(`Dirección: ${emisor.direccion}`, izq, doc.y, { width: ancho * 0.55 });
    const yEmisor = doc.y;
    const xDer = izq + ancho * 0.6;
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(13).text('COMPROBANTE DE RETENCIÓN', xDer, 40, { width: ancho * 0.4, align: 'right' });
    doc
      .fillColor('#2d3748').font('Helvetica').fontSize(10)
      .text(`N° ${ret.numero}`, xDer, 58, { width: ancho * 0.4, align: 'right' })
      .text(`Fecha: ${fecha(ret.fecha)}`, xDer, 72, { width: ancho * 0.4, align: 'right' })
      .text(`Ejercicio fiscal: ${ret.ejercicioFiscal}`, xDer, 86, { width: ancho * 0.4, align: 'right' });
    doc.y = Math.max(yEmisor, 104) + 6;
    doc.strokeColor(GOLD).lineWidth(2).moveTo(izq, doc.y).lineTo(derecha, doc.y).stroke();
    doc.moveDown(0.6);

    // Leyenda o autorización.
    if (ret.estado === 'ANULADA') {
      doc.fillColor('#b91c1c').font('Helvetica-Bold').fontSize(11)
        .text(`RETENCIÓN ANULADA${ret.anuladoMotivo ? `: ${ret.anuladoMotivo}` : ''}`, izq, doc.y, { width: ancho, align: 'center' });
    } else if (ret.autorizacion) {
      doc.fillColor(GRIS).font('Helvetica').fontSize(8).text('Número de autorización', izq, doc.y, { width: ancho, align: 'center' });
      doc.fillColor('#2d3748').font('Courier').fontSize(9).text(ret.autorizacion, izq, doc.y, { width: ancho, align: 'center' });
    } else {
      doc.fillColor('#b91c1c').font('Helvetica-Bold').fontSize(10)
        .text('Documento interno sin validez tributaria', izq, doc.y, { width: ancho, align: 'center' });
    }
    doc.moveDown(0.8);

    // Sujeto retenido y comprobante que se retiene.
    const y0 = doc.y;
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(9).text('SUJETO RETENIDO (PROVEEDOR)', izq, y0);
    doc.fillColor('#2d3748').font('Helvetica').fontSize(9)
      .text(ret.proveedorNombre || '—', izq, doc.y, { width: ancho * 0.48 })
      .text(`Identificación: ${ret.proveedorIdentificacion || '—'}`, izq, doc.y, { width: ancho * 0.48 });
    const yIzq = doc.y;
    const xc = izq + ancho * 0.52;
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(9).text('COMPROBANTE DE VENTA QUE SE RETIENE', xc, y0, { width: ancho * 0.48 });
    doc.fillColor('#2d3748').font('Helvetica').fontSize(9)
      .text(`Tipo: ${tipoComprobanteNombre}`, xc, doc.y, { width: ancho * 0.48 })
      .text(`Número: ${ret.gastoNumero}`, xc, doc.y, { width: ancho * 0.48 })
      .text(`Fecha de emisión: ${fecha(ret.gasto.fechaEmision)}`, xc, doc.y, { width: ancho * 0.48 });
    doc.y = Math.max(yIzq, doc.y) + 14;

    // Tabla de líneas.
    const cols = [
      { t: 'IMPUESTO', w: 60, a: 'left' },
      { t: 'CÓDIGO', w: 55, a: 'left' },
      { t: 'DESCRIPCIÓN', w: ancho - 60 - 55 - 85 - 50 - 85, a: 'left' },
      { t: 'BASE', w: 85, a: 'right' },
      { t: '%', w: 50, a: 'right' },
      { t: 'VALOR', w: 85, a: 'right' },
    ];
    const cabecera = () => {
      const y = doc.y;
      doc.rect(izq, y, ancho, 16).fill(NAVY);
      let x = izq;
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8);
      for (const c of cols) {
        doc.text(c.t, x + 3, y + 4, { width: c.w - 6, align: c.a as any });
        x += c.w;
      }
      doc.y = y + 18;
    };
    cabecera();
    doc.font('Helvetica').fontSize(8.5);
    for (const l of ret.lineas) {
      const alto = Math.max(14, doc.heightOfString(l.descripcion, { width: cols[2].w - 6 }) + 6);
      if (doc.y + alto > doc.page.height - 130) {
        doc.addPage();
        cabecera();
        doc.font('Helvetica').fontSize(8.5);
      }
      const y = doc.y;
      const vals = [l.impuesto === 'IVA' ? 'IVA' : 'Renta', l.codigo, l.descripcion, usd(l.base), `${num(l.porcentaje)}%`, usd(l.valor)];
      let x = izq;
      doc.fillColor('#2d3748');
      vals.forEach((v, i) => {
        doc.text(v, x + 3, y + 3, { width: cols[i].w - 6, align: cols[i].a as any });
        x += cols[i].w;
      });
      doc.strokeColor(LINEA).lineWidth(0.5).moveTo(izq, y + alto).lineTo(derecha, y + alto).stroke();
      doc.y = y + alto;
    }

    // Totales.
    if (doc.y + 80 > doc.page.height - 60) doc.addPage();
    doc.moveDown(0.8);
    const xEt = derecha - 220;
    const fila = (etiqueta: string, valor: string, negrita = false) => {
      const y = doc.y;
      doc
        .fillColor(negrita ? NAVY : '#2d3748').font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(negrita ? 11 : 9)
        .text(etiqueta, xEt, y, { width: 130 })
        .text(valor, xEt + 130, y, { width: 90, align: 'right' });
      doc.y = y + (negrita ? 17 : 13);
    };
    fila('Retención de renta', usd(ret.totalRenta));
    fila('Retención de IVA', usd(ret.totalIva));
    fila('TOTAL RETENIDO', usd(ret.total), true);

    doc.end();
    return listo;
  }
}
