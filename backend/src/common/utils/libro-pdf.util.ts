import { BadRequestException } from '@nestjs/common';
import { leerLibroExcel, type EstiloCelda, type HojaVista, type LibroVista } from './excel-hojas.util';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const htmlPdfNode = require('html-pdf-node');

/** Filas por hoja que entran en el PDF; más que esto no es un documento para imprimir. */
const MAX_FILAS_PDF = 5000;

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapar = (v: string) => v.replace(/[&<>"']/g, (c) => ESCAPES[c]);

function css(e: EstiloCelda): string {
  return [
    e.f && `background:${e.f}`,
    e.c && `color:${e.c}`,
    e.b && 'font-weight:700',
    e.i && 'font-style:italic',
    e.h && `text-align:${e.h}`,
    e.v && `vertical-align:${e.v}`,
    e.bt && `border-top:${e.bt}`,
    e.bl && `border-left:${e.bl}`,
    e.bb && `border-bottom:${e.bb}`,
    e.br && `border-right:${e.br}`,
  ]
    .filter(Boolean)
    .join(';');
}

function tablaDeHoja(hoja: HojaVista, estilos: EstiloCelda[]): string {
  const celdas = new Map(hoja.celdas.map(([f, c, texto, estilo]) => [`${f}:${c}`, { texto, estilo }]));
  const ocultasF = new Set(hoja.filasOcultas);
  const ocultasC = new Set(hoja.columnasOcultas);
  const columnas = [...Array(hoja.columnas).keys()].filter((c) => !ocultasC.has(c));
  const anchoTotal = columnas.reduce((s, c) => s + hoja.anchos[c], 0) || 1;

  const cubiertas = new Set<string>();
  const tramos = new Map<string, { filas: number; columnas: number }>();
  for (const [f1, c1, f2, c2] of hoja.combinadas) {
    const filas = [...Array(f2 - f1 + 1).keys()].filter((i) => !ocultasF.has(f1 + i)).length;
    const cols = columnas.filter((c) => c >= c1 && c <= c2).length;
    tramos.set(`${f1}:${c1}`, { filas, columnas: cols });
    for (let f = f1; f <= f2; f++) for (let c = c1; c <= c2; c++) if (f !== f1 || c !== c1) cubiertas.add(`${f}:${c}`);
  }

  const filas: string[] = [];
  for (let f = 0; f < hoja.filas; f++) {
    if (ocultasF.has(f)) continue;
    const tds = columnas
      .filter((c) => !cubiertas.has(`${f}:${c}`))
      .map((c) => {
        const celda = celdas.get(`${f}:${c}`);
        const t = tramos.get(`${f}:${c}`);
        const span = t ? ` rowspan="${Math.max(t.filas, 1)}" colspan="${Math.max(t.columnas, 1)}"` : '';
        return `<td${span} style="${escapar(css(estilos[celda?.estilo ?? 0] ?? {}))}">${escapar(celda?.texto ?? '')}</td>`;
      });
    filas.push(`<tr>${tds.join('')}</tr>`);
  }
  const cols = columnas.map((c) => `<col style="width:${((hoja.anchos[c] / anchoTotal) * 100).toFixed(2)}%">`).join('');
  const aviso = hoja.filas < hoja.filasTotales ? `<p class="meta">Se muestran las primeras ${hoja.filas} filas; el Excel las trae todas.</p>` : '';
  // Las hojas angostas no se estiran a todo el ancho del papel.
  const ancho = anchoTotal < 1000 ? `${Math.max(Math.round(anchoTotal), 300)}px` : '100%';
  return `<table style="width:${ancho}"><colgroup>${cols}</colgroup><tbody>${filas.join('')}</tbody></table>${aviso}`;
}

export function htmlDeLibro(titulo: string, libro: LibroVista): string {
  // Cuantas más columnas, más chica la letra, para que quepan en la hoja apaisada.
  const columnas = Math.max(...libro.hojas.map((h) => h.columnas));
  const letra = columnas > 30 ? 5.5 : columnas > 20 ? 6.5 : columnas > 12 ? 7.5 : 9;
  const hojas = libro.hojas
    .map((h) => `<section><h2>${escapar(h.nombre)}</h2>${tablaDeHoja(h, libro.estilos)}</section>`)
    .join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
      body { font-family: Arial, sans-serif; color: #1a202c; margin: 0; }
      h1 { font-size: 13pt; margin: 0 0 8px; }
      h2 { font-size: 10pt; margin: 0 0 6px; }
      section + section { page-break-before: always; }
      p.meta { font-size: 8pt; color: #666; }
      table { border-collapse: collapse; table-layout: fixed; }
      td { border: 1px solid #ccc; padding: 2px 3px; font-size: ${letra}pt; overflow-wrap: anywhere; white-space: pre-line; }
    </style></head><body><h1>${escapar(titulo)}</h1>${hojas}</body></html>`;
}

export async function libroExcelAPdf(titulo: string, archivo: Buffer): Promise<Buffer> {
  let libro: LibroVista;
  try {
    libro = await leerLibroExcel(archivo, MAX_FILAS_PDF);
  } catch {
    throw new BadRequestException('No se pudo leer el archivo para convertirlo a PDF.');
  }
  return htmlPdfNode.generatePdf(
    { content: htmlDeLibro(titulo, libro) },
    { format: 'A4', landscape: true, margin: { top: '10mm', bottom: '10mm', left: '8mm', right: '8mm' }, printBackground: true },
  );
}
