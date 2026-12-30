import { Injectable } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import PDFDocument from 'pdfkit';
import { avisoDePersona, avisoDelPeriodo } from './nomina-aviso.util';

// Documentos de pago de custodias (Contabilidad → Pagos de custodia → «Rol de pago y matriz»).
// Rediseño 2026-12-29 (Leidy: «se ven antiguos, sin color y sin forma»): los cuatro comparten un mismo estilo —
// encabezado con el logo, título, período y fecha de emisión; resumen arriba (total, personas, viajes); tablas con
// cabecera azul marino que se repite al pasar de página, filas alternadas y totales destacados; montos «$1,234.56»
// alineados a la derecha; pie con «Página N de M». El rol de una persona lleva la firma «Recibí conforme».
// Las columnas y su orden son las mismas del Excel del mismo contenido (no cambiar una sin la otra).

const NAVY = '#0f1c3f';
const ACENTO = '#ee3b1b'; // naranja Gemeseg (--naranja del frontend): filetes, barritas y resaltados, nunca de fondo de texto
const TEXTO = '#1f2937';
const GRIS = '#6b7280';
const BORDE = '#e2e8f0';
const CEBRA = '#f5f7fb';
const SUAVE = '#eef2f8';
const TOTAL_BG = '#dde4f1';
const ROJO = '#b91c1c';
const VERDE = '#047857';
// Chofer en naranja Gemeseg suave (2026-12-29: Leidy no quiere amarillo); el texto encima es azul marino.
const CHOFER_BG = '#fdeae6';
const CHOFER_BORDE = '#f5a493';
const CUSTODIO_BG = '#edf2fb';
const CUSTODIO_BORDE = '#bccbe6';

const TIPOS: Record<string, string> = { HACIENDA: 'Hacienda', PUERTO: 'Contenedores', VIP: 'VIP' };
const TIPOS_CORTOS: Record<string, string> = { HACIENDA: 'Hac.', PUERTO: 'Cont.', VIP: 'VIP' };

// El logo de la orden de custodia, en una copia de 640 px (src/assets, que Nest copia a dist al compilar): el original
// (2765 px) tarda ~0,3 s en cada PDF.
const LOGO_PATH = path.join(__dirname, '..', '..', 'assets', 'logo-gemeseg-pdf.png');
let logoCache: Buffer | null | undefined;
function logoGemeseg(): Buffer | null {
  if (logoCache !== undefined) return logoCache;
  try {
    logoCache = fs.readFileSync(LOGO_PATH);
  } catch {
    logoCache = null; // sin logo el documento sale igual, con el nombre en texto
  }
  return logoCache;
}

/** Quién emite: con una sola empresa marcada, su logo, nombre y RUC; si no, el logo de Gemeseg. */
export interface MarcaPdf {
  logo?: Buffer | null;
  nombre?: string | null;
  ruc?: string | null;
}

// ───────────────────────────── Formatos ─────────────────────────────

const num = (n: unknown) => {
  const v = Number(n ?? 0);
  return Number.isFinite(v) ? v : 0;
};
/** «$1,234.56»; negativos «-$1,234.56». */
export const usd = (n: unknown) => {
  const v = num(n);
  return `${v < 0 ? '-' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
/** Ajustes: «+$10.00», «-$5.00» o «$0.00». */
export const usdFirmado = (n: unknown) => {
  const v = num(n);
  return v > 0 ? `+${usd(v)}` : usd(v);
};

function formatFechaEC(date: Date | string): string {
  if (!date) return '—';
  const d = new Date(date);
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
}

// Las horas se guardan como instante (UTC) y se imprimen en hora de Ecuador (UTC-5).
function formatFechaHoraEC(date: Date | string): string {
  if (!date) return '—';
  const d = new Date(new Date(date).getTime() - 5 * 3600 * 1000);
  const dia = `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
  return `${dia} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

const diaDeViaje = (v: any) => formatFechaHoraEC(v.fecha_hora_salida ?? v.fecha_registro).slice(0, 10);
const rolCorto = (rol: string) => (rol === 'Chofer' ? 'Chofer' : String(rol || '').replace(/^Custodio\s*/i, 'Cust. '));

/** Recorta un texto al ancho dado con «…» (pdfkit no recorta bien en una sola línea). */
function recortar(doc: any, texto: string, ancho: number): string {
  const t = String(texto ?? '');
  if (doc.widthOfString(t) <= ancho) return t;
  let s = t;
  while (s.length > 1 && doc.widthOfString(`${s}…`) > ancho) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

// ───────────────────────────── Página: encabezado, continuación y pie ─────────────────────────────

interface Contexto {
  titulo: string;
  periodo?: { fecha_inicio: string; fecha_fin: string };
  empresas?: string | null;
  marca?: MarcaPdf;
  emitido: string;
}

const textoPeriodo = (p?: { fecha_inicio: string; fecha_fin: string }) =>
  p ? `${formatFechaEC(p.fecha_inicio)} al ${formatFechaEC(p.fecha_fin)}` : '';

const izq = (doc: any) => doc.page.margins.left;
const anchoUtil = (doc: any) => doc.page.width - doc.page.margins.left - doc.page.margins.right;
/** Hasta dónde se puede dibujar contenido (deja sitio al pie). */
const limite = (doc: any) => doc.page.height - doc.page.margins.bottom - 18;

/** Encabezado completo de la primera página. Devuelve la y donde sigue el contenido. */
function encabezado(doc: any, ctx: Contexto, aviso?: string | null): number {
  const x = izq(doc);
  const w = anchoUtil(doc);
  const top = doc.page.margins.top;
  const logo = ctx.marca?.logo ?? logoGemeseg();
  let logoOk = false;
  if (logo) {
    try {
      doc.image(logo, x, top, { fit: [128, 34], valign: 'center' });
      logoOk = true;
    } catch {
      /* un logo ilegible no debe impedir el documento */
    }
  }
  if (!logoOk) doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(20).text(ctx.marca?.nombre || 'GEMESEG', x, top + 6, { lineBreak: false });

  const anchoDer = w - 150;
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(15).text(ctx.titulo, x + 150, top, { width: anchoDer, align: 'right', lineBreak: false });
  doc.fillColor(TEXTO).font('Helvetica').fontSize(8.5);
  if (ctx.periodo) {
    doc.text(`Período: ${textoPeriodo(ctx.periodo)}`, x + 150, top + 20, { width: anchoDer, align: 'right', lineBreak: false });
  }
  doc.fillColor(GRIS).fontSize(8).text(`Emitido: ${ctx.emitido}`, x + 150, top + 32, { width: anchoDer, align: 'right', lineBreak: false });

  let y = top + 46;
  // Con una sola empresa marcada: su nombre y RUC bajo el logo.
  const quien = [ctx.marca?.nombre, ctx.marca?.ruc ? `RUC ${ctx.marca.ruc}` : null].filter(Boolean).join('  ·  ');
  if (quien) {
    doc.fillColor(GRIS).font('Helvetica').fontSize(7.5).text(quien, x, top + 38, { width: 260, lineBreak: false });
    y = top + 50;
  }
  doc.moveTo(x, y).lineTo(x + w, y).lineWidth(1.5).strokeColor(ACENTO).stroke();
  y += 6;
  const nota = [ctx.empresas || null, 'Solo viajes que llegaron a destino'].filter(Boolean).join('  ·  ');
  doc.fillColor(GRIS).font('Helvetica').fontSize(7.5).text(nota, x, y, { width: w, lineBreak: false });
  y += 16;

  // Aviso de viajes sin tarifa (M5): recuadro rojo, el documento no debe parecer definitivo.
  if (aviso) {
    doc.font('Helvetica-Bold').fontSize(8);
    const alto = doc.heightOfString(aviso, { width: w - 20 }) + 12;
    doc.roundedRect(x, y, w, alto, 4).fillAndStroke('#fee2e2', ROJO);
    doc.fillColor(ROJO).text(aviso, x + 10, y + 6, { width: w - 20 });
    y += alto + 10;
  }
  return y;
}

/** Página nueva con una franja corta (título y período) en vez del encabezado completo. */
function nuevaPagina(doc: any, ctx: Contexto): number {
  doc.addPage();
  const x = izq(doc);
  const w = anchoUtil(doc);
  const top = doc.page.margins.top;
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(9).text(ctx.titulo, x, top, { width: w / 2, lineBreak: false });
  if (ctx.periodo) {
    doc.fillColor(GRIS).font('Helvetica').fontSize(8).text(`Período: ${textoPeriodo(ctx.periodo)}`, x + w / 2, top + 1, { width: w / 2, align: 'right', lineBreak: false });
  }
  doc.moveTo(x, top + 14).lineTo(x + w, top + 14).lineWidth(0.75).strokeColor(ACENTO).stroke();
  return top + 22;
}

/** Pie en todas las páginas: quién y qué a la izquierda, «Página N de M» a la derecha. */
function pies(doc: any, ctx: Contexto) {
  const rango = doc.bufferedPageRange();
  for (let i = 0; i < rango.count; i++) {
    doc.switchToPage(rango.start + i);
    const margen = doc.page.margins.bottom;
    doc.page.margins.bottom = 0; // escribir en el margen sin que pdfkit abra otra página
    const x = izq(doc);
    const w = anchoUtil(doc);
    const y = doc.page.height - margen + 6;
    doc.moveTo(x, y - 5).lineTo(x + w, y - 5).lineWidth(0.5).strokeColor(BORDE).stroke();
    doc.fillColor(GRIS).font('Helvetica').fontSize(7);
    doc.text(`${ctx.marca?.nombre || 'Gemeseg'}  ·  ${ctx.titulo}${ctx.periodo ? `  ·  ${textoPeriodo(ctx.periodo)}` : ''}`, x, y, { width: w * 0.7, lineBreak: false });
    doc.font('Helvetica-Bold').text(`Página ${i + 1} de ${rango.count}`, x + w * 0.7, y, { width: w * 0.3, align: 'right', lineBreak: false });
    doc.page.margins.bottom = margen;
  }
}

// ───────────────────────────── Piezas: tarjetas de resumen y tablas ─────────────────────────────

interface Tarjeta {
  etiqueta: string;
  valor: string;
  destacada?: boolean;
  nota?: string;
}

/** Fila de tarjetas de resumen (la primera, destacada en azul marino). Devuelve la y siguiente. */
function tarjetas(doc: any, items: Tarjeta[], y: number): number {
  const x0 = izq(doc);
  const gap = 8;
  const w = (anchoUtil(doc) - gap * (items.length - 1)) / items.length;
  const h = 46;
  items.forEach((t, i) => {
    const x = x0 + i * (w + gap);
    if (t.destacada) {
      doc.roundedRect(x, y, w, h, 5).fill(NAVY);
      doc.rect(x + 10, y, 28, 2.5).fill(ACENTO);
    }
    else doc.roundedRect(x, y, w, h, 5).fillAndStroke(SUAVE, BORDE);
    doc.fillColor(t.destacada ? '#c7d2e8' : GRIS).font('Helvetica-Bold').fontSize(6.8)
      .text(t.etiqueta.toUpperCase(), x + 10, y + 8, { width: w - 20, lineBreak: false, characterSpacing: 0.4 });
    doc.fillColor(t.destacada ? '#ffffff' : NAVY).font('Helvetica-Bold').fontSize(15)
      .text(recortar(doc, t.valor, w - 20), x + 10, y + 19, { width: w - 20, lineBreak: false });
    if (t.nota) {
      doc.fillColor(t.destacada ? '#c7d2e8' : GRIS).font('Helvetica').fontSize(6.5)
        .text(recortar(doc, t.nota, w - 20), x + 10, y + 36, { width: w - 20, lineBreak: false });
    }
  });
  return y + h + 14;
}

/** Título corto de sección con la barrita naranja de la orden de custodia. */
function seccion(doc: any, titulo: string, y: number, ctx: Contexto): number {
  if (y + 40 > limite(doc)) y = nuevaPagina(doc, ctx);
  const x = izq(doc);
  doc.rect(x, y, 3, 12).fill(ACENTO);
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(10).text(titulo, x + 9, y + 1.5, { lineBreak: false });
  return y + 18;
}

interface Columna {
  titulo: string;
  /** Peso del ancho: las columnas se reparten todo el ancho útil en proporción. */
  ancho: number;
  align?: 'left' | 'right' | 'center';
  /** El texto largo baja de línea (la fila crece) en vez de cortarse con «…». */
  ajustar?: boolean;
}

interface Fila {
  celdas: string[];
  tipo?: 'normal' | 'subtotal' | 'total';
  /** Texto que ocupa las primeras columnas vacías de una fila de subtotal o total. */
  etiqueta?: string;
  /** Las filas del mismo grupo comparten fondo (p. ej., los viajes de una misma persona). */
  grupo?: number;
}

/** Tabla con cabecera azul marino que se repite en cada página, filas alternadas y totales destacados. */
interface OpcionesTabla {
  /** Espacio que debe quedar libre después de la última fila (p. ej., el bloque de firma del rol de pago). */
  reserva?: number;
  /** Cuántas filas finales viajan juntas con esa reserva a la página siguiente si no caben. */
  arrastrar?: number;
  /** Título de sección: se dibuja ya en la página donde empieza la tabla (nunca queda solo al pie). */
  titulo?: string;
}

function tabla(doc: any, ctx: Contexto, columnas: Columna[], filas: Fila[], y: number, op: OpcionesTabla = {}): number {
  const x0 = izq(doc);
  const total = anchoUtil(doc);
  const peso = columnas.reduce((s, c) => s + c.ancho, 0);
  const anchos = columnas.map((c) => (c.ancho / peso) * total);
  const altoCab = 20;
  const altoFila = 16;
  const pad = 5;

  const cabecera = (yy: number) => {
    doc.rect(x0, yy, total, altoCab).fill(NAVY);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(7);
    let x = x0;
    columnas.forEach((c, i) => {
      doc.text(recortar(doc, c.titulo.toUpperCase(), anchos[i] - 2 * pad), x + pad, yy + 7, { width: anchos[i] - 2 * pad, align: c.align ?? 'left', lineBreak: false, characterSpacing: 0.3 });
      x += anchos[i];
    });
    return yy + altoCab;
  };

  // Alto de cada fila (las columnas «ajustar» pueden ocupar varias líneas). Una fila nunca se parte entre páginas.
  const alturas = filas.map((f) => {
    const tipo = f.tipo ?? 'normal';
    let alto = tipo === 'total' ? altoFila + 4 : altoFila;
    if (tipo === 'normal') {
      doc.font('Helvetica').fontSize(7.2);
      columnas.forEach((c, i) => {
        if (c.ajustar && f.celdas[i]) alto = Math.max(alto, doc.heightOfString(f.celdas[i], { width: anchos[i] - 2 * pad }) + 8);
      });
    }
    return alto;
  });
  const suma = (desde: number, hasta: number) => alturas.slice(desde, hasta + 1).reduce((s, a) => s + a, 0);
  const reserva = op.reserva ?? 0;
  const arrastrar = op.arrastrar ?? 0;

  // El título y la cabecera no quedan solos al pie: van con la primera fila (o con toda la tabla y la reserva, si es
  // tan corta que entera debe ir con la firma).
  const tituloAlto = op.titulo ? 18 : 0;
  const inicial = filas.length <= Math.max(arrastrar, 2) ? suma(0, filas.length - 1) + reserva : (alturas[0] ?? 0);
  if (y + tituloAlto + altoCab + inicial > limite(doc)) y = nuevaPagina(doc, ctx);
  if (op.titulo) y = seccion(doc, op.titulo, y, ctx);
  y = cabecera(y);
  let arriba = y; // y de la primera fila de la página: ahí ya no se salta de página (no serviría)
  filas.forEach((f, idx) => {
    const tipo = f.tipo ?? 'normal';
    const alto = alturas[idx];
    // Una fila va con los subtotales o el total que la siguen (nunca quedan solos), y las últimas «arrastrar» filas
    // van con la reserva final (la firma).
    let fin = idx;
    if (tipo === 'normal') while (fin + 1 < filas.length && (filas[fin + 1].tipo ?? 'normal') !== 'normal') fin++;
    let necesario = suma(idx, fin) + (fin === filas.length - 1 ? reserva : 0);
    if (idx >= filas.length - arrastrar && idx > 0) necesario = Math.max(necesario, suma(idx, filas.length - 1) + reserva);
    if (y > arriba && y + necesario > limite(doc)) {
      y = cabecera(nuevaPagina(doc, ctx));
      arriba = y;
    } else if (y + alto > limite(doc)) {
      y = cabecera(nuevaPagina(doc, ctx));
      arriba = y;
    }

    let fondo = '#ffffff';
    if (tipo === 'total') fondo = TOTAL_BG;
    else if (tipo === 'subtotal') fondo = SUAVE;
    else if ((f.grupo ?? idx) % 2 === 1) fondo = CEBRA;
    doc.rect(x0, y, total, alto).fill(fondo);
    if (tipo === 'total') doc.moveTo(x0, y).lineTo(x0 + total, y).lineWidth(1).strokeColor(NAVY).stroke();

    const negrita = tipo !== 'normal';
    const ty = y + ((tipo === 'total' ? altoFila + 4 : altoFila) - 7) / 2;
    // Etiqueta de subtotal/total: ocupa las columnas vacías del principio.
    let desde = 0;
    if (f.etiqueta) {
      while (desde < f.celdas.length && !f.celdas[desde]) desde++;
      const ancho = anchos.slice(0, desde).reduce((s, a) => s + a, 0);
      doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(tipo === 'total' ? 8 : 7.2);
      doc.text(recortar(doc, f.etiqueta, ancho - 2 * pad), x0 + pad, ty, { width: ancho - 2 * pad, lineBreak: false });
    }
    let x = x0 + anchos.slice(0, desde).reduce((s, a) => s + a, 0);
    for (let i = desde; i < columnas.length; i++) {
      const v = f.celdas[i] ?? '';
      const c = columnas[i];
      const sinTarifa = v === 'SIN TARIFA';
      doc.fillColor(sinTarifa ? ROJO : negrita ? NAVY : TEXTO)
        .font(negrita || sinTarifa ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(tipo === 'total' ? 8 : 7.2);
      if (c.ajustar && tipo === 'normal') doc.text(v, x + pad, ty, { width: anchos[i] - 2 * pad, align: c.align ?? 'left' });
      else doc.text(recortar(doc, v, anchos[i] - 2 * pad), x + pad, ty, { width: anchos[i] - 2 * pad, align: c.align ?? 'left', lineBreak: false });
      x += anchos[i];
    }
    doc.moveTo(x0, y + alto).lineTo(x0 + total, y + alto).lineWidth(0.5).strokeColor(BORDE).stroke();
    y += alto;
  });
  return y + 12;
}

// ───────────────────────────── Datos comunes ─────────────────────────────

function resumenPeriodo(nomina: any) {
  const empleados: any[] = nomina.empleados_detalle ?? [];
  const neto = empleados.reduce((s, e) => s + num(e.total_usd), 0);
  const ajustes = empleados.reduce((s, e) => s + num(e.ajustes_usd), 0);
  const viajes = num(nomina.resumen?.total_custodias ?? nomina.matriz?.filas?.length);
  return { neto, ajustes, subtotal: neto - ajustes, personas: empleados.length, viajes };
}

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

function tarjetasPeriodo(doc: any, nomina: any, y: number): number {
  const r = resumenPeriodo(nomina);
  return tarjetas(doc, [
    { etiqueta: 'Total a pagar', valor: usd(r.neto), destacada: true, nota: r.ajustes ? `Viajes ${usd(r.subtotal)}  ·  ajustes ${usdFirmado(r.ajustes)}` : 'Neto del período' },
    { etiqueta: 'Personas', valor: String(r.personas), nota: 'Con pagos en el período' },
    { etiqueta: 'Viajes', valor: String(r.viajes), nota: 'Llegados a destino' },
    { etiqueta: 'Extras y descuentos', valor: usdFirmado(r.ajustes), nota: r.ajustes ? 'Ya incluidos en el total' : 'Sin ajustes' },
  ], y);
}

/** Período sin nada que pagar: el PDF sale igual, con el encabezado y un recuadro que lo dice claro. */
function mensajeVacio(doc: any, y: number, detalle: string, titulo = 'No hay nada que pagar en este período') {
  const x = izq(doc);
  const w = anchoUtil(doc);
  doc.roundedRect(x, y + 10, w, 70, 6).fillAndStroke(SUAVE, BORDE);
  doc.rect(x, y + 10, 4, 70).fill(ACENTO);
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(13).text(titulo, x + 20, y + 28, { width: w - 40, lineBreak: false });
  doc.fillColor(GRIS).font('Helvetica').fontSize(9).text(detalle, x + 20, y + 49, { width: w - 40 });
}

/** Alto del bloque final del rol de pago: liquidación, declaración y firmas. */
const FIRMA_ALTO = 185; // las tablas reservan esto + 12 (el espacio que dejan debajo)

// ───────────────────────────── Servicio ─────────────────────────────

@Injectable()
export class NominaPdfService {
  private nuevoDoc(opts: any, titulo: string, nomina: any, marca?: MarcaPdf): { doc: any; ctx: Contexto; listo: Promise<Buffer> } {
    const doc = new (PDFDocument as any)({ bufferPages: true, ...opts, info: { Title: titulo, Author: marca?.nombre || 'Gemeseg' } });
    const chunks: Buffer[] = [];
    const listo = new Promise<Buffer>((resolve, reject) => {
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);
    });
    const ctx: Contexto = {
      titulo,
      periodo: nomina?.periodo,
      empresas: nomina?.empresas?.texto,
      marca,
      emitido: formatFechaHoraEC(new Date().toISOString()),
    };
    return { doc, ctx, listo };
  }

  private cerrar(doc: any, ctx: Contexto) {
    pies(doc, ctx);
    doc.end();
  }

  /** Matriz de todo el personal: una fila por persona (viajes, por tipo, subtotal, ajustes y neto). */
  async generarPdfResumen(nominaData: any, marca?: MarcaPdf): Promise<Buffer> {
    const empleados: any[] = nominaData.empleados_detalle ?? [];
    const { doc, ctx, listo } = this.nuevoDoc({ margin: 32, size: 'LETTER', layout: 'landscape' }, 'Matriz de todo el personal', nominaData, marca);
    let y = encabezado(doc, ctx, avisoDelPeriodo(nominaData));
    if (!empleados.length) {
      mensajeVacio(doc, y, 'Ningún viaje llegó a destino en estas fechas y no hay extras ni descuentos registrados. Revisa el rango de fechas o el filtro de empresas.');
      this.cerrar(doc, ctx);
      return listo;
    }
    y = tarjetasPeriodo(doc, nominaData, y);
    const suma = (f: (e: any) => unknown) => empleados.reduce((s, e) => s + num(f(e)), 0);
    tabla(doc, ctx, [
      { titulo: 'Persona', ancho: 170, ajustar: true },
      { titulo: 'Cédula', ancho: 72 },
      { titulo: 'Viajes', ancho: 44, align: 'right' },
      { titulo: 'Hacienda', ancho: 68, align: 'right' },
      { titulo: 'Contenedores', ancho: 78, align: 'right' },
      { titulo: 'VIP', ancho: 62, align: 'right' },
      { titulo: 'Subtotal', ancho: 72, align: 'right' },
      { titulo: 'Ajustes', ancho: 66, align: 'right' },
      { titulo: 'Neto a pagar', ancho: 80, align: 'right' },
    ], [
      ...empleados.map((e) => ({
        celdas: [
          e.nombre, e.cedula || '—', String(e.total_viajes ?? 0),
          usd(e.subtotales?.HACIENDA), usd(e.subtotales?.PUERTO), usd(e.subtotales?.VIP),
          usd(e.subtotal_viajes_usd ?? e.total_usd), usdFirmado(e.ajustes_usd), usd(e.total_usd),
        ],
      })),
      {
        tipo: 'total' as const,
        etiqueta: `TOTAL  ·  ${plural(empleados.length, 'persona', 'personas')}`,
        celdas: [
          '', '', String(suma((e) => e.total_viajes)),
          usd(suma((e) => e.subtotales?.HACIENDA)), usd(suma((e) => e.subtotales?.PUERTO)), usd(suma((e) => e.subtotales?.VIP)),
          usd(suma((e) => e.subtotal_viajes_usd ?? e.total_usd)), usdFirmado(suma((e) => e.ajustes_usd)), usd(suma((e) => e.total_usd)),
        ],
      },
    ], y, { titulo: 'Pago por persona' });
    this.cerrar(doc, ctx);
    return listo;
  }

  /** Detalle de viajes: una fila por persona y viaje, agrupado por persona con su subtotal. */
  async generarPdfDetalle(nominaData: any, marca?: MarcaPdf): Promise<Buffer> {
    const empleados: any[] = nominaData.empleados_detalle ?? [];
    // Con más de una empresa marcada, cada pago lleva su empresa (columna igual a la del Excel).
    const varias = !!nominaData.empresas?.varias;
    const filas: Fila[] = [];
    let total = 0;
    let lineas = 0;
    empleados.forEach((e) => {
      const detalle: any[] = e.detalle ?? [];
      if (!detalle.length && !(e.ajustes ?? []).length) return;
      let sub = 0;
      for (const v of detalle) {
        sub += num(v.monto);
        const celdas = [
          e.nombre, e.cedula || '—', diaDeViaje(v), v.numero_guia, v.rol, TIPOS[v.tipo_custodia] ?? v.tipo_custodia, v.cliente || '—', v.placa || '—',
        ];
        if (varias) celdas.push(v.empresa || 'Por asignar');
        celdas.push(v.sin_tarifa ? 'SIN TARIFA' : usd(v.monto));
        filas.push({ celdas });
      }
      // Extras y descuentos de la persona (2026-12-29): el subtotal es su neto, igual que el resumen y la matriz.
      for (const a of e.ajustes ?? []) {
        const monto = a.tipo === 'DESCUENTO' ? -Math.abs(num(a.monto)) : Math.abs(num(a.monto));
        sub += monto;
        const celdas = [e.nombre, e.cedula || '—', formatFechaEC(a.fecha), a.numeroGuia || '—', a.tipo === 'DESCUENTO' ? 'Descuento' : 'Extra', '—', a.concepto || '—', '—'];
        if (varias) celdas.push(a.emisorNombre || '—');
        celdas.push(usdFirmado(monto));
        filas.push({ celdas });
      }
      lineas += detalle.length;
      total += sub;
      filas.push({
        tipo: 'subtotal',
        etiqueta: `Neto ${e.nombre}  ·  ${plural(detalle.length, 'viaje', 'viajes')}${(e.ajustes ?? []).length ? ` y ${plural(e.ajustes.length, 'ajuste', 'ajustes')}` : ''}`,
        celdas: [...Array(varias ? 9 : 8).fill(''), usd(sub)],
      });
    });
    if (!filas.length) {
      const vacio = this.nuevoDoc({ margin: 32, size: 'LEGAL', layout: 'landscape' }, 'Detalle de viajes', nominaData, marca);
      mensajeVacio(vacio.doc, encabezado(vacio.doc, vacio.ctx, null), 'Ningún viaje llegó a destino en estas fechas y no hay extras ni descuentos registrados. Revisa el rango de fechas o el filtro de empresas.');
      this.cerrar(vacio.doc, vacio.ctx);
      return vacio.listo;
    }
    filas.push({ tipo: 'total', etiqueta: `TOTAL NETO A PAGAR  ·  ${plural(lineas, 'viaje', 'viajes')}`, celdas: [...Array(varias ? 9 : 8).fill(''), usd(total)] });

    const { doc, ctx, listo } = this.nuevoDoc({ margin: 32, size: 'LEGAL', layout: 'landscape' }, 'Detalle de viajes', nominaData, marca);
    let y = encabezado(doc, ctx, avisoDelPeriodo(nominaData));
    y = tarjetasPeriodo(doc, nominaData, y);
    tabla(doc, ctx, [
      { titulo: 'Persona', ancho: 150, ajustar: true },
      { titulo: 'Cédula', ancho: 70 },
      { titulo: 'Fecha', ancho: 58 },
      { titulo: 'Guía', ancho: 70 },
      { titulo: 'Rol', ancho: 62 },
      { titulo: 'Tipo', ancho: 70 },
      { titulo: 'Cliente', ancho: 200, ajustar: true },
      { titulo: 'Placa', ancho: 62 },
      ...(varias ? [{ titulo: 'Empresa', ancho: 90 }] : []),
      { titulo: 'Monto', ancho: 66, align: 'right' as const },
    ], filas, y, { titulo: 'Viajes por persona' });
    this.cerrar(doc, ctx);
    return listo;
  }

  /** Matriz cronológica: viaje por viaje (filas) y una columna por persona con lo que cobra en cada uno. */
  async generarPdfNomina(nominaData: any, marca?: MarcaPdf): Promise<Buffer> {
    const { doc, ctx, listo } = this.nuevoDoc({ margin: 30, size: 'LEGAL', layout: 'landscape' }, 'Matriz cronológica', nominaData, marca);
    let y = encabezado(doc, ctx, avisoDelPeriodo(nominaData));
    const matriz = nominaData.matriz;
    if (!matriz?.filas?.length) {
      const conAjustes = (nominaData.empleados_detalle ?? []).some((e: any) => (e.ajustes ?? []).length);
      if (conAjustes) {
        mensajeVacio(doc, y, 'Ningún viaje llegó a destino en estas fechas, así que la matriz no tiene filas. Sí hay extras o descuentos: míralos en «Matriz de todo el personal».', 'Sin viajes en este período');
      } else {
        mensajeVacio(doc, y, 'Ningún viaje llegó a destino en estas fechas y no hay extras ni descuentos registrados. Revisa el rango de fechas o el filtro de empresas.');
      }
      this.cerrar(doc, ctx);
      return listo;
    }
    const r = resumenPeriodo(nominaData);
    // gran_total ya es el neto (viajes + extras y descuentos): cuadra con «Matriz de todo el personal».
    const granTotal = num(matriz.gran_total);
    const ajustes = num(matriz.ajustes_usd);
    y = tarjetas(doc, [
      { etiqueta: 'Total a pagar', valor: usd(granTotal), destacada: true, nota: ajustes ? `Viajes ${usd(granTotal - ajustes)}  ·  ajustes ${usdFirmado(ajustes)}` : 'Neto del período' },
      { etiqueta: 'Personas', valor: String(matriz.columnas_trabajadores.length), nota: 'Con pagos en el período' },
      { etiqueta: 'Viajes', valor: String(matriz.filas.length || r.viajes), nota: 'Llegados a destino' },
      { etiqueta: 'Extras y descuentos', valor: usdFirmado(ajustes), nota: ajustes ? 'Ya incluidos en cada persona' : 'Sin ajustes' },
    ], y);
    this.matrizCronologica(doc, ctx, matriz, y);
    this.cerrar(doc, ctx);
    return listo;
  }

  /** Dibuja la matriz; si las personas no caben en una hoja, se parte en bloques de columnas. */
  private matrizCronologica(doc: any, ctx: Contexto, matriz: any, y: number): number {
    const x0 = izq(doc);
    const w = anchoUtil(doc);
    const fechaW = 54;
    const guiaW = 58;
    const totalW = 56;
    const minPersona = 46;
    const personas: string[] = matriz.columnas_trabajadores;
    const maximo = Math.max(1, Math.floor((w - fechaW - guiaW - totalW) / minPersona));
    // Bloques parejos (22 personas → 11 y 11, no 16 y 6).
    const caben = Math.ceil(personas.length / Math.ceil(personas.length / maximo));
    const bloques: string[][] = [];
    for (let i = 0; i < personas.length; i += caben) bloques.push(personas.slice(i, i + caben));

    bloques.forEach((bloque, b) => {
      const ultimo = b === bloques.length - 1;
      const conTotal = ultimo;
      const personaW = (w - fechaW - guiaW - (conTotal ? totalW : 0)) / bloque.length;
      if (b > 0) y = nuevaPagina(doc, ctx);
      const desde = b * caben + 1;
      if (b === 0) this.leyenda(doc, y);
      y = seccion(doc, bloques.length > 1 ? `Viajes por fecha  ·  personas ${desde} a ${desde + bloque.length - 1} de ${personas.length}` : 'Viajes por fecha', y, ctx);
      const altoCab = 38;
      const altoFila = 19;
      const cabecera = (yy: number) => {
        doc.rect(x0, yy, w, altoCab).fill(NAVY);
        doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(7);
        doc.text('FECHA', x0 + 5, yy + 16, { width: fechaW - 8, lineBreak: false });
        doc.text('GUÍA', x0 + fechaW + 4, yy + 16, { width: guiaW - 8, lineBreak: false });
        doc.fontSize(6.4);
        let x = x0 + fechaW + guiaW;
        for (const nombre of bloque) {
          const alto = doc.heightOfString(nombre, { width: personaW - 6 });
          doc.text(nombre, x + 3, yy + Math.max(3, (altoCab - Math.min(alto, 33)) / 2), { width: personaW - 6, height: 33, align: 'center', ellipsis: true });
          x += personaW;
        }
        if (conTotal) doc.fontSize(7).text('TOTAL', x + 3, yy + 16, { width: totalW - 8, align: 'right', lineBreak: false });
        return yy + altoCab;
      };

      y = cabecera(y);
      const sueltos: Record<string, number> = matriz.ajustes_sueltos ?? {};
      const haySueltos = Object.values(sueltos).some((v) => num(v));
      matriz.filas.forEach((fila: any, idx: number) => {
        // La última fila va con «Extras y descuentos» y el total: nunca quedan solos en una página.
        const reserva = idx === matriz.filas.length - 1 ? (haySueltos ? altoFila : 0) + 20 : 0;
        if (y + altoFila + reserva > limite(doc)) y = cabecera(nuevaPagina(doc, ctx));
        doc.rect(x0, y, w, altoFila).fill(idx % 2 ? CEBRA : '#ffffff');
        doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(7).text(fila.fecha, x0 + 5, y + 7, { width: fechaW - 8, lineBreak: false });
        doc.fillColor(TEXTO).font('Helvetica').fontSize(7).text(recortar(doc, fila.numero_guia || '—', guiaW - 8), x0 + fechaW + 4, y + 7, { width: guiaW - 8, lineBreak: false });
        let x = x0 + fechaW + guiaW;
        let totalFila = 0;
        for (const nombre of personas) {
          const c = fila.celdas?.[nombre];
          if (c) totalFila += num(c.total ?? c.monto);
        }
        for (const nombre of bloque) {
          const c = fila.celdas?.[nombre];
          if (c) this.celda(doc, x + 2, y + 2, personaW - 4, altoFila - 4, c);
          x += personaW;
        }
        if (conTotal) doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(7.2).text(usd(totalFila), x + 3, y + 7, { width: totalW - 8, align: 'right', lineBreak: false });
        doc.moveTo(x0, y + altoFila).lineTo(x0 + w, y + altoFila).lineWidth(0.5).strokeColor(BORDE).stroke();
        y += altoFila;
      });

      // Extras y descuentos que no son de un viaje de la persona: fila aparte antes del total.
      if (haySueltos) {
        if (y + altoFila + 20 > limite(doc)) y = cabecera(nuevaPagina(doc, ctx));
        doc.rect(x0, y, w, altoFila).fill(SUAVE);
        doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(7).text('Extras y descuentos', x0 + 5, y + 7, { width: fechaW + guiaW - 8, lineBreak: false });
        let xs = x0 + fechaW + guiaW;
        let t = 0;
        for (const nombre of bloque) {
          const v = num(sueltos[nombre]);
          if (v) {
            doc.fillColor(v < 0 ? ROJO : VERDE).font('Helvetica-Bold').fontSize(7).text(usdFirmado(v), xs + 2, y + 7, { width: personaW - 4, align: 'center', lineBreak: false });
          }
          xs += personaW;
        }
        for (const nombre of personas) t += num(sueltos[nombre]);
        if (conTotal) doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(7.2).text(usdFirmado(t), xs + 3, y + 7, { width: totalW - 8, align: 'right', lineBreak: false });
        doc.moveTo(x0, y + altoFila).lineTo(x0 + w, y + altoFila).lineWidth(0.5).strokeColor(BORDE).stroke();
        y += altoFila;
      }

      // Fila de totales por persona: su neto a pagar.
      const altoTot = 20;
      if (y + altoTot > limite(doc)) y = cabecera(nuevaPagina(doc, ctx));
      doc.rect(x0, y, w, altoTot).fill(TOTAL_BG);
      doc.moveTo(x0, y).lineTo(x0 + w, y).lineWidth(1).strokeColor(NAVY).stroke();
      doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(7.5).text('TOTAL', x0 + 5, y + 7, { width: fechaW + guiaW - 8, lineBreak: false });
      let x = x0 + fechaW + guiaW;
      doc.fontSize(7);
      for (const nombre of bloque) {
        const t = num(matriz.totales_por_trabajador?.[nombre]);
        doc.text(recortar(doc, usd(t), personaW - 4), x + 2, y + 7, { width: personaW - 4, align: 'center', lineBreak: false });
        x += personaW;
      }
      if (conTotal) doc.fontSize(7.5).text(usd(matriz.gran_total), x + 2, y + 7, { width: totalW - 6, align: 'right', lineBreak: false });
      y += altoTot + 10;
    });
    return y;
  }

  /** Celda de la matriz: monto arriba y rol y tipo abajo, con el color del rol. */
  private celda(doc: any, x: number, y: number, w: number, h: number, c: any) {
    const esChofer = c.rol === 'Chofer';
    doc.roundedRect(x, y, w, h, 3).fillAndStroke(esChofer ? CHOFER_BG : CUSTODIO_BG, esChofer ? CHOFER_BORDE : CUSTODIO_BORDE);
    doc.fillColor(c.sin_tarifa ? ROJO : NAVY).font('Helvetica-Bold').fontSize(c.sin_tarifa ? 6 : 7.2);
    const ajuste = num(c.ajuste);
    doc.text(c.sin_tarifa && !ajuste ? 'SIN TARIFA' : usd(c.total ?? c.monto), x + 2, y + 1.8, { width: w - 4, align: 'center', lineBreak: false });
    // Con extra o descuento en ese viaje: «$25.00 +$10.00» (tarifa y ajuste) en verde o rojo; si no, rol y tipo.
    doc.fillColor(ajuste ? (ajuste < 0 ? ROJO : VERDE) : GRIS).font(ajuste ? 'Helvetica-Bold' : 'Helvetica').fontSize(5.4);
    const largo = `${rolCorto(c.rol)} · ${TIPOS[c.tipo] ?? c.tipo ?? ''}`;
    const detalle = ajuste
      ? `${c.sin_tarifa ? 'Sin tarifa' : usd(c.monto)} ${usdFirmado(ajuste)}`
      : doc.widthOfString(largo) <= w - 4 ? largo : `${rolCorto(c.rol)} · ${TIPOS_CORTOS[c.tipo] ?? c.tipo ?? ''}`;
    doc.text(recortar(doc, detalle, w - 4), x + 2, y + 9.4, { width: w - 4, align: 'center', lineBreak: false });
  }

  /** Leyenda de colores, a la derecha de la línea del título «Viajes por fecha». */
  private leyenda(doc: any, y: number) {
    const x = izq(doc) + anchoUtil(doc) - 470;
    y += 2;
    doc.roundedRect(x, y, 12, 8, 2).fillAndStroke(CHOFER_BG, CHOFER_BORDE);
    doc.fillColor(GRIS).font('Helvetica').fontSize(7).text('Chofer', x + 16, y + 1, { lineBreak: false });
    doc.roundedRect(x + 60, y, 12, 8, 2).fillAndStroke(CUSTODIO_BG, CUSTODIO_BORDE);
    doc.fillColor(GRIS).text('Custodio', x + 76, y + 1, { lineBreak: false });
    doc.text('Cada celda: lo que cobra en ese viaje (tarifa del día más su extra o descuento).', x + 130, y + 1, { width: 340, align: 'right', lineBreak: false });
  }

  /** Rol de pago de una persona; `clave` es su cédula o, si no tiene, su nombre en minúsculas (ver `clavePersona`). */
  async generarPdfIndividual(nominaData: any, clave: string, marca?: MarcaPdf): Promise<Buffer> {
    const emp = nominaData.empleados_detalle?.find((e: any) => e.clave === clave);
    if (!emp) throw new Error('Empleado no encontrado en la nómina del período.');
    const { doc, ctx, listo } = this.nuevoDoc({ margin: 40, size: 'LETTER' }, 'Rol de pago', nominaData, marca);
    let y = encabezado(doc, ctx, avisoDePersona(emp));
    const x0 = izq(doc);
    const w = anchoUtil(doc);

    // Datos de la persona.
    // Nombre largo: baja de línea (a 11 pt) y el recuadro crece lo necesario.
    const anchoNombre = w * 0.5 - 20;
    const tam = doc.font('Helvetica-Bold').fontSize(12).widthOfString(emp.nombre) > anchoNombre ? 11 : 12;
    const altoNombre = doc.fontSize(tam).heightOfString(emp.nombre, { width: anchoNombre });
    const altoDatos = Math.max(50, 20 + altoNombre + 16);
    doc.roundedRect(x0, y, w, altoDatos, 5).fillAndStroke(SUAVE, BORDE);
    const etiqueta = (t: string, xx: number, yy: number) =>
      doc.fillColor(GRIS).font('Helvetica-Bold').fontSize(6.8).text(t.toUpperCase(), xx, yy, { lineBreak: false, characterSpacing: 0.4 });
    etiqueta('Trabajador', x0 + 12, y + 9);
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(tam).text(emp.nombre, x0 + 12, y + 20, { width: anchoNombre });
    doc.fillColor(TEXTO).font('Helvetica').fontSize(8.5).text(`C.I. ${emp.cedula || '—'}`, x0 + 12, y + 21 + altoNombre, { lineBreak: false });
    const xd = x0 + w * 0.55;
    etiqueta('Viajes por tipo', xd, y + 9);
    doc.fillColor(TEXTO).font('Helvetica').fontSize(8);
    ['HACIENDA', 'PUERTO', 'VIP'].forEach((t, i) => {
      const n = num(emp.por_tipo?.[t]);
      doc.fillColor(n ? TEXTO : GRIS).text(`${TIPOS[t]}: ${n}`, xd, y + 20 + i * 9.5, { width: 90, lineBreak: false });
      doc.text(usd(emp.subtotales?.[t]), xd + 90, y + 20 + i * 9.5, { width: w * 0.45 - 102, align: 'right', lineBreak: false });
    });
    y += altoDatos + 12;

    const subtotal = num(emp.subtotal_viajes_usd ?? emp.total_usd);
    const ajustesUsd = num(emp.ajustes_usd);
    y = tarjetas(doc, [
      { etiqueta: 'Total neto a pagar', valor: usd(emp.total_usd), destacada: true },
      { etiqueta: 'Viajes', valor: String(emp.total_viajes ?? (emp.detalle || []).length) },
      { etiqueta: 'Subtotal de viajes', valor: usd(subtotal) },
      { etiqueta: 'Extras y descuentos', valor: usdFirmado(ajustesUsd) },
    ], y);

    // Mismas columnas y orden que la hoja «Rol de pago» del Excel: viajes, subtotal, extras y descuentos, total neto.
    const varias = !!nominaData.empresas?.varias;
    const detalle: any[] = emp.detalle || [];
    y = tabla(doc, ctx, [
      { titulo: 'Fecha', ancho: 58 },
      { titulo: 'Guía', ancho: 64 },
      { titulo: 'Rol', ancho: 58 },
      { titulo: 'Tipo', ancho: 70 },
      { titulo: 'Cliente', ancho: varias ? 110 : 150, ajustar: true },
      { titulo: 'Placa', ancho: 56 },
      ...(varias ? [{ titulo: 'Empresa', ancho: 76 }] : []),
      { titulo: 'Monto', ancho: 60, align: 'right' as const },
    ], [
      ...detalle.map((v: any) => ({
        celdas: [
          diaDeViaje(v), v.numero_guia, v.rol, TIPOS[v.tipo_custodia] ?? v.tipo_custodia, v.cliente || '—', v.placa || '—',
          ...(varias ? [v.empresa || 'Por asignar'] : []),
          v.sin_tarifa ? 'SIN TARIFA' : usd(v.monto),
        ],
      })),
      { tipo: 'subtotal' as const, etiqueta: `Subtotal de viajes  ·  ${plural(detalle.length, 'viaje', 'viajes')}`, celdas: [...Array(varias ? 7 : 6).fill(''), usd(subtotal)] },
    ], y, (emp.ajustes || []).length ? { titulo: 'Detalle de viajes' } : { titulo: 'Detalle de viajes', reserva: FIRMA_ALTO + 12, arrastrar: 3 });

    // Extras y descuentos de la liquidación (no son tarifa): uno por uno, y se suman al total.
    const ajustes: any[] = emp.ajustes || [];
    if (ajustes.length) {
      y = tabla(doc, ctx, [
        { titulo: 'Fecha', ancho: 58 },
        { titulo: 'Tipo', ancho: 64 },
        { titulo: 'Concepto', ancho: varias ? 190 : 260, ajustar: true },
        { titulo: 'Guía', ancho: 70 },
        ...(varias ? [{ titulo: 'Empresa', ancho: 76 }] : []),
        { titulo: 'Monto', ancho: 64, align: 'right' as const },
      ], [
        ...ajustes.map((a) => ({
          celdas: [
            formatFechaEC(a.fecha), a.tipo === 'DESCUENTO' ? 'Descuento' : 'Extra', a.concepto || '—', a.numeroGuia || '—',
            ...(varias ? [a.emisorNombre || '—'] : []),
            usdFirmado(a.tipo === 'DESCUENTO' ? -Math.abs(num(a.monto)) : Math.abs(num(a.monto))),
          ],
        })),
        { tipo: 'subtotal' as const, etiqueta: 'Extras menos descuentos', celdas: [...Array(varias ? 5 : 4).fill(''), usdFirmado(ajustesUsd)] },
      ], y, { titulo: 'Extras y descuentos', reserva: FIRMA_ALTO + 12, arrastrar: 2 });
    }

    // Liquidación y firma (siempre juntas en la misma página).
    if (y + FIRMA_ALTO > limite(doc)) y = nuevaPagina(doc, ctx); // solo pasa si las tablas no pudieron reservarlo
    const anchoLiq = 250;
    const xl = x0 + w - anchoLiq;
    const lineaLiq = (t: string, v: string, yy: number) => {
      doc.fillColor(TEXTO).font('Helvetica').fontSize(8.5).text(t, xl + 10, yy, { width: 150, lineBreak: false });
      doc.font('Helvetica-Bold').text(v, xl + 160, yy, { width: anchoLiq - 170, align: 'right', lineBreak: false });
      doc.moveTo(xl, yy + 13).lineTo(xl + anchoLiq, yy + 13).lineWidth(0.5).strokeColor(BORDE).stroke();
    };
    lineaLiq('Subtotal de viajes', usd(subtotal), y);
    lineaLiq('Extras y descuentos', usdFirmado(ajustesUsd), y + 18);
    doc.roundedRect(xl, y + 38, anchoLiq, 30, 5).fill(NAVY);
    doc.rect(xl, y + 44, 3, 18).fill(ACENTO);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9).text('TOTAL NETO A PAGAR', xl + 12, y + 49, { lineBreak: false });
    doc.fontSize(14).text(usd(emp.total_usd), xl + 130, y + 46, { width: anchoLiq - 142, align: 'right', lineBreak: false });

    // «Recibí conforme» con nombre y cédula, listo para firmar.
    const yf = y + 100;
    doc.fillColor(GRIS).font('Helvetica').fontSize(7.5).text(
      `Declaro haber recibido ${usd(emp.total_usd)} por los servicios de custodia detallados en este documento, correspondientes al período ${textoPeriodo(nominaData.periodo)}.`,
      x0, yf - 26, { width: w },
    );
    const anchoFirma = 220;
    doc.moveTo(x0, yf + 40).lineTo(x0 + anchoFirma, yf + 40).lineWidth(0.8).strokeColor(TEXTO).stroke();
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(8.5).text('Recibí conforme', x0, yf + 45, { width: anchoFirma, align: 'center', lineBreak: false });
    // El nombre baja de línea si es largo; la cédula va debajo.
    doc.fillColor(TEXTO).font('Helvetica').fontSize(8).text(emp.nombre, x0, yf + 57, { width: anchoFirma, align: 'center', height: 20, ellipsis: true });
    doc.text(`C.I. ${emp.cedula || '________________'}`, x0, Math.min(doc.y + 1, yf + 79), { width: anchoFirma, align: 'center', lineBreak: false });
    const xf2 = x0 + w - anchoFirma;
    doc.moveTo(xf2, yf + 40).lineTo(xf2 + anchoFirma, yf + 40).lineWidth(0.8).strokeColor(TEXTO).stroke();
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(8.5).text('Fecha de recepción', xf2, yf + 45, { width: anchoFirma, align: 'center', lineBreak: false });

    this.cerrar(doc, ctx);
    return listo;
  }

  async generarPdfTodosTrabajadores(nominaData: any, marca?: MarcaPdf): Promise<Buffer> {
    return this.generarPdfNomina(nominaData, marca);
  }
}
