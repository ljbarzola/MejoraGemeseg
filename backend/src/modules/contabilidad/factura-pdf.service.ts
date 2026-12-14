import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';

const NAVY = '#1e3a5f';
const GOLD = '#d4a017';
const GRIS = '#4a5568';
const LINEA = '#e2e8f0';

const usd = (n: number) =>
  `$${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (n: number) => String(Math.round((Number(n) || 0) * 10000) / 10000);
function fecha(s?: string | null): string {
  if (!s) return '—';
  const [y, m, d] = s.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

const TIPOS_ID: Record<string, string> = {
  CEDULA: 'Cédula',
  RUC: 'RUC',
  PASAPORTE: 'Pasaporte',
  EXTERIOR: 'Id. exterior',
  CONSUMIDOR_FINAL: 'Consumidor final',
};

/** PDF de una factura interna (sin validez tributaria mientras no exista la conexión con el SRI). */
@Injectable()
export class FacturaPdfService {
  /**
   * `opciones` convierte el mismo formato en una nota de crédito: título, número propio, la factura que corrige y el motivo.
   * Sin opciones es la factura de siempre.
   */
  async generar(
    factura: any,
    empresa: { name: string; domain?: string; razonSocial?: string; ruc?: string; dirMatriz?: string; logo?: Buffer | null },
    opciones?: { titulo: string; numero: string; estado: string; modifica: string; motivo: string },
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

    // Encabezado: empresa a la izquierda, número y estado a la derecha.
    // La empresa que emite (2026-12-14): su logo, nombre, razón social, RUC y dirección; cada empresa tiene los suyos.
    let xTexto = izq;
    if (empresa.logo) {
      try {
        doc.image(empresa.logo, izq, 38, { fit: [78, 46] });
        xTexto = izq + 88;
      } catch {
        xTexto = izq; // un logo ilegible no debe impedir el PDF
      }
    }
    const anchoEmisor = ancho * 0.58 - (xTexto - izq);
    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(empresa.logo ? 15 : 18)
      .text((empresa.name || 'Empresa').toUpperCase(), xTexto, 40, { width: anchoEmisor });
    const detalle = [
      empresa.razonSocial && empresa.razonSocial.toUpperCase() !== (empresa.name || '').toUpperCase() ? empresa.razonSocial : '',
      empresa.ruc ? `RUC ${empresa.ruc}` : '',
      empresa.dirMatriz || empresa.domain || '',
    ].filter(Boolean);
    for (const linea of detalle) doc.fillColor(GRIS).font('Helvetica').fontSize(9).text(linea, xTexto, doc.y, { width: anchoEmisor });
    const yTitulo = 40;
    const xDer = izq + ancho * 0.6;
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(14).text(opciones?.titulo ?? 'FACTURA', xDer, yTitulo, { width: ancho * 0.4, align: 'right' });
    doc
      .fillColor('#2d3748')
      .font('Helvetica')
      .fontSize(10)
      .text(`N° ${opciones?.numero ?? factura.numero ?? 'Sin número (borrador)'}`, xDer, yTitulo + 20, { width: ancho * 0.4, align: 'right' })
      .text(opciones ? `Modifica la factura ${opciones.modifica}` : `Estado: ${factura.estado}`, xDer, yTitulo + 34, { width: ancho * 0.4, align: 'right' });
    doc.y = Math.max(doc.y, yTitulo + 52) + 6;
    doc.strokeColor(GOLD).lineWidth(2).moveTo(izq, doc.y).lineTo(derecha, doc.y).stroke();
    doc.moveDown(0.6);

    // Leyenda visible mientras no haya conexión con el SRI.
    doc
      .fillColor('#b91c1c')
      .font('Helvetica-Bold')
      .fontSize(10)
      .text('Documento interno sin validez tributaria', izq, doc.y, { width: ancho, align: 'center' });
    if (!opciones && factura.claveAcceso) {
      doc
        .fillColor(GRIS)
        .font('Helvetica')
        .fontSize(8)
        .text('Clave de acceso (ambiente de pruebas, sin autorización del SRI)', izq, doc.y + 2, { width: ancho, align: 'center' })
        .font('Courier')
        .fontSize(9)
        .text(String(factura.claveAcceso), izq, doc.y, { width: ancho, align: 'center' });
    }
    doc.moveDown(0.6);

    // Cliente y fechas.
    const y0 = doc.y;
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(9).text('CLIENTE', izq, y0);
    doc
      .fillColor('#2d3748')
      .font('Helvetica')
      .fontSize(9)
      .text(factura.clienteNombre || '—', izq, doc.y, { width: ancho * 0.6 })
      .text(`${TIPOS_ID[factura.clienteTipoId] ?? 'Identificación'}: ${factura.clienteIdentificacion || '—'}`, izq, doc.y, {
        width: ancho * 0.6,
      });
    if (factura.clienteDireccion) doc.text(`Dirección: ${factura.clienteDireccion}`, izq, doc.y, { width: ancho * 0.6 });
    if (factura.clienteEmail) doc.text(`Correo: ${factura.clienteEmail}`, izq, doc.y, { width: ancho * 0.6 });
    if (factura.clienteTelefono) doc.text(`Teléfono: ${factura.clienteTelefono}`, izq, doc.y, { width: ancho * 0.6 });
    const yFin = doc.y;
    doc
      .fillColor('#2d3748')
      .font('Helvetica')
      .fontSize(9)
      .text(`Emisión: ${fecha(factura.fechaEmision)}`, izq + ancho * 0.65, y0, { width: ancho * 0.35, align: 'right' })
      .text(`Vencimiento: ${fecha(factura.fechaVencimiento)}`, izq + ancho * 0.65, y0 + 13, {
        width: ancho * 0.35,
        align: 'right',
      });
    doc.y = Math.max(yFin, y0 + 30) + 12;

    // Tabla de líneas.
    const cols = [
      { t: 'CÓDIGO', w: 60, a: 'left' },
      { t: 'DESCRIPCIÓN', w: ancho - 60 - 50 - 75 - 40 - 75, a: 'left' },
      { t: 'CANT.', w: 50, a: 'right' },
      { t: 'P. UNIT.', w: 75, a: 'right' },
      { t: 'IVA', w: 40, a: 'right' },
      { t: 'TOTAL', w: 75, a: 'right' },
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
    for (const l of factura.lineas ?? []) {
      const alto = Math.max(14, doc.heightOfString(l.descripcion, { width: cols[1].w - 6 }) + 6);
      if (doc.y + alto > doc.page.height - 130) {
        doc.addPage();
        cabecera();
        doc.font('Helvetica').fontSize(8.5);
      }
      const y = doc.y;
      const vals = [l.codigo || '', l.descripcion, num(l.cantidad), usd(l.precioUnitario), `${num(l.ivaPct)}%`, usd(l.total)];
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
    if (doc.y + 110 > doc.page.height - 60) doc.addPage();
    doc.moveDown(0.8);
    const xEt = derecha - 220;
    const fila = (etiqueta: string, valor: string, negrita = false) => {
      const y = doc.y;
      doc
        .fillColor(negrita ? NAVY : '#2d3748')
        .font(negrita ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(negrita ? 11 : 9)
        .text(etiqueta, xEt, y, { width: 130 })
        .text(valor, xEt + 130, y, { width: 90, align: 'right' });
      doc.y = y + (negrita ? 17 : 13);
    };
    fila('Subtotal', usd(factura.subtotalBruto));
    if (factura.descuento > 0) fila('Descuento', `-${usd(factura.descuento)}`);
    fila('Base imponible', usd(factura.baseImponible));
    fila('IVA', usd(factura.iva));
    fila('TOTAL', usd(factura.total), true);
    if (!opciones && factura.estado === 'EMITIDA') {
      // B8 (auditoría 2026-12-07): las notas de crédito restan del saldo, así que se muestran: Total − Cobrado − Notas = Saldo.
      fila('Cobrado y retenido', usd(factura.cobrado));
      if (Number(factura.acreditado) > 0) fila('Notas de crédito', `-${usd(factura.acreditado)}`);
      fila('Saldo', usd(factura.saldo));
      const notas: any[] = factura.notasCredito ?? [];
      if (notas.length > 0) {
        doc.moveDown(0.3);
        doc.fillColor(GRIS).font('Helvetica').fontSize(8);
        for (const n of notas) {
          doc.text(`Nota de crédito ${n.numero} (${fecha(n.fecha)}): -${usd(n.total)}`, izq, doc.y, { width: ancho, align: 'right' });
        }
      }
    }

    if (opciones?.motivo) {
      doc.moveDown(0.6);
      doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(9).text('MOTIVO', izq, doc.y);
      doc.fillColor('#2d3748').font('Helvetica').fontSize(9).text(opciones.motivo, izq, doc.y, { width: ancho });
    }
    if (!opciones && factura.observaciones) {
      doc.moveDown(0.6);
      doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(9).text('OBSERVACIONES', izq, doc.y);
      doc.fillColor('#2d3748').font('Helvetica').fontSize(9).text(factura.observaciones, izq, doc.y, { width: ancho });
    }
    if (factura.estado === 'ANULADA') {
      doc.moveDown(0.6);
      doc
        .fillColor('#b91c1c')
        .font('Helvetica-Bold')
        .fontSize(10)
        .text(`FACTURA ANULADA${factura.anuladaMotivo ? `: ${factura.anuladaMotivo}` : ''}`, izq, doc.y, { width: ancho });
    }
    doc.end();
    return listo;
  }
}
