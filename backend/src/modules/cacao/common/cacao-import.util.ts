import { BadRequestException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { esFilaDeCierre } from '../../../common/utils/listas-excel.util';

/**
 * Lectura segura de tablas (Excel .xlsx o CSV) y plantillas descargables para las importaciones de
 * Cacao (proveedores y tickets de pesaje). Solo LEE valores: una celda con fórmula no se ejecuta ni se
 * toma, se avisa en esa fila. Nada de aquí escribe en la base.
 */

/** Tamaño máximo del archivo que se sube. */
export const MAX_BYTES_IMPORTACION = 2 * 1024 * 1024;
/** Lo máximo que puede ocupar el .xlsx una vez descomprimido (protege de «bombas» de compresión). */
const MAX_BYTES_DESCOMPRIMIDO = 40 * 1024 * 1024;
const MAX_COLUMNAS = 60;
/** Cuántas filas arriba se miran buscando los encabezados. */
const FILAS_PARA_ENCABEZADO = 10;

export type Celda = string | number | Date | boolean | null;

export interface ColumnaImportacion {
  /** Nombre interno; es la clave de `FilaLeida.celdas`. */
  clave: string;
  /** Título que lleva la plantilla (sin el asterisco). */
  titulo: string;
  requerida?: boolean;
  /** Otros títulos que se aceptan para esta columna. */
  alias?: string[];
  /** Ancho en la plantilla. */
  ancho?: number;
  /** Explicación corta que sale como nota en el encabezado y en la hoja de instrucciones. */
  nota?: string;
  /** Valores permitidos (sale como lista desplegable en la plantilla). */
  lista?: string[];
  /** Ejemplo para la hoja de instrucciones. */
  ejemplo?: string;
}

export interface FilaLeida {
  /** Número de fila en el archivo (empieza en 1; los datos arrancan en la 2). */
  fila: number;
  celdas: Record<string, Celda>;
  /** Columnas cuya celda tiene una fórmula (no se toman). */
  conFormula: string[];
}

export interface TablaLeida {
  filas: FilaLeida[];
  /** Encabezados del archivo que no son de la plantilla (se ignoran). */
  ignoradas: string[];
}

/** Minúsculas, sin tildes ni signos: «Número de identificación *» → «numerodeidentificacion». */
export const normalizar = (t: string): string =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

/** Para comparar nombres: sin tildes, en minúsculas y con un solo espacio entre palabras. */
export const normalizarNombre = (t: string): string =>
  t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

// ───────────────────────────── lectura ─────────────────────────────

/** Suma lo que declara el directorio central del zip: si es enorme, el archivo es una bomba de compresión. */
function tamanoDescomprimidoDeclarado(buf: Buffer): number {
  const minimo = Math.max(0, buf.length - 65557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= minimo; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return 0;
  const entradas = buf.readUInt16LE(eocd + 10);
  let pos = buf.readUInt32LE(eocd + 16);
  let total = 0;
  for (let n = 0; n < entradas && pos + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    total += buf.readUInt32LE(pos + 24);
    pos += 46 + buf.readUInt16LE(pos + 28) + buf.readUInt16LE(pos + 30) + buf.readUInt16LE(pos + 32);
  }
  return total;
}

const esZip = (buf: Buffer) => buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b;

/** Una celda de Excel como valor simple, o `formula: true` si trae una fórmula. */
function valorDeCelda(v: ExcelJS.CellValue): { valor: Celda; formula: boolean } {
  if (v === null || v === undefined) return { valor: null, formula: false };
  if (v instanceof Date) return { valor: v, formula: false };
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
    return { valor: v, formula: false };
  }
  const o = v as unknown as Record<string, unknown>;
  if ('formula' in o || 'sharedFormula' in o) return { valor: null, formula: true };
  if (Array.isArray(o.richText)) {
    return { valor: (o.richText as { text?: string }[]).map((t) => t.text ?? '').join(''), formula: false };
  }
  if (typeof o.text === 'string') return { valor: o.text, formula: false }; // hipervínculo
  if ('error' in o) return { valor: null, formula: false };
  return { valor: null, formula: false };
}

/** CSV simple: comillas dobles, separador `;`, `,` o tabulador (el que más aparezca en la primera línea). */
function filasDeCsv(texto: string): string[][] {
  const limpio = texto.replace(/^﻿/, '');
  const primera = limpio.split(/\r?\n/, 1)[0] ?? '';
  const conteo = (c: string) => primera.split(c).length - 1;
  const sep = conteo(';') >= conteo(',') && conteo(';') >= conteo('\t') ? ';' : conteo(',') >= conteo('\t') ? ',' : '\t';
  const filas: string[][] = [];
  let fila: string[] = [];
  let campo = '';
  let comillas = false;
  for (let i = 0; i < limpio.length; i++) {
    const c = limpio[i];
    if (comillas) {
      if (c === '"' && limpio[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (c === '"') comillas = false;
      else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) {
      fila.push(campo);
      campo = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && limpio[i + 1] === '\n') i++;
      fila.push(campo);
      campo = '';
      filas.push(fila);
      fila = [];
    } else campo += c;
  }
  if (campo !== '' || fila.length > 0) {
    fila.push(campo);
    filas.push(fila);
  }
  return filas;
}

/**
 * Lee el archivo y devuelve una fila por cada fila con datos. Acepta .xlsx (primera hoja con datos) o .csv.
 * Falla con un mensaje claro si no se puede leer, supera `maxFilas` o le faltan columnas obligatorias.
 */
export async function leerTabla(
  buffer: Buffer,
  columnas: ColumnaImportacion[],
  maxFilas: number,
): Promise<TablaLeida> {
  if (!buffer?.length) throw new BadRequestException('Elige el archivo que quieres importar.');
  if (buffer.length > MAX_BYTES_IMPORTACION) {
    throw new BadRequestException(
      `El archivo pesa demasiado: el máximo es ${MAX_BYTES_IMPORTACION / 1024 / 1024} MB. Divídelo en partes más chicas.`,
    );
  }

  // 1) Todo el archivo como una matriz de celdas (con la marca de fórmula).
  const matriz: { fila: number; celdas: { valor: Celda; formula: boolean }[] }[] = [];
  if (esZip(buffer)) {
    if (tamanoDescomprimidoDeclarado(buffer) > MAX_BYTES_DESCOMPRIMIDO) {
      throw new BadRequestException('El archivo es demasiado grande una vez abierto. Revisa que sea el Excel correcto.');
    }
    const libro = new ExcelJS.Workbook();
    try {
      await libro.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    } catch {
      throw new BadRequestException('No se pudo leer el archivo. Sube un Excel en formato .xlsx (o un CSV).');
    }
    const hoja = libro.worksheets.find((h) => h.state === 'visible' && h.actualRowCount > 0);
    if (!hoja) throw new BadRequestException('El archivo no tiene ninguna hoja con datos.');
    if (hoja.columnCount > MAX_COLUMNAS * 3) {
      throw new BadRequestException('El archivo tiene demasiadas columnas. Usa la plantilla.');
    }
    // Un tope más amplio que `maxFilas`: hay filas vacías con formato que no cuentan.
    if (hoja.actualRowCount > maxFilas + 50) {
      throw new BadRequestException(
        `El archivo tiene más de ${maxFilas} filas. Divídelo en archivos de hasta ${maxFilas} filas.`,
      );
    }
    const ultima = Math.min(hoja.rowCount, maxFilas + 2000);
    for (let r = 1; r <= ultima; r++) {
      const row = hoja.getRow(r);
      if (!row.hasValues) continue;
      const celdas: { valor: Celda; formula: boolean }[] = [];
      const columnasFila = Math.min(Math.max(row.cellCount, row.actualCellCount), MAX_COLUMNAS);
      for (let c = 1; c <= columnasFila; c++) celdas.push(valorDeCelda(row.getCell(c).value));
      matriz.push({ fila: r, celdas });
    }
  } else {
    let texto: string;
    try {
      texto = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      // CSV guardado desde Excel en español (Windows-1252).
      texto = new TextDecoder('windows-1252').decode(buffer);
    }
    if (texto.includes('\u0000')) {
      throw new BadRequestException('No se pudo leer el archivo. Sube un Excel en formato .xlsx (o un CSV).');
    }
    filasDeCsv(texto).forEach((f, i) => {
      if (f.every((x) => x.trim() === '')) return;
      matriz.push({
        fila: i + 1,
        celdas: f.slice(0, MAX_COLUMNAS).map((x) => ({ valor: x === '' ? null : x, formula: false })),
      });
    });
  }

  // 2) Encabezados: la primera fila (de las primeras) que traiga alguna columna conocida.
  const porTitulo = new Map<string, ColumnaImportacion>();
  for (const col of columnas) {
    porTitulo.set(normalizar(col.titulo), col);
    for (const a of col.alias ?? []) porTitulo.set(normalizar(a), col);
  }
  let indiceEncabezado = -1;
  for (let i = 0; i < Math.min(matriz.length, FILAS_PARA_ENCABEZADO); i++) {
    const reconocidas = matriz[i].celdas.filter((c) => typeof c.valor === 'string' && porTitulo.has(normalizar(c.valor))).length;
    if (reconocidas >= 2) {
      indiceEncabezado = i;
      break;
    }
  }
  if (indiceEncabezado < 0) {
    throw new BadRequestException(
      'No se encontraron los encabezados de la plantilla en la primera hoja. Descarga la plantilla y copia tus datos en ella.',
    );
  }
  const posiciones = new Map<string, number>(); // clave → índice de columna
  const ignoradas: string[] = [];
  matriz[indiceEncabezado].celdas.forEach((c, idx) => {
    if (typeof c.valor !== 'string' || c.valor.trim() === '') return;
    const col = porTitulo.get(normalizar(c.valor));
    if (col && !posiciones.has(col.clave)) posiciones.set(col.clave, idx);
    else ignoradas.push(c.valor.trim());
  });
  const faltan = columnas.filter((c) => c.requerida && !posiciones.has(c.clave)).map((c) => `«${c.titulo}»`);
  if (faltan.length > 0) {
    throw new BadRequestException(
      `Al archivo le faltan columnas obligatorias: ${faltan.join(', ')}. Usa la plantilla sin cambiar los títulos.`,
    );
  }

  // 3) Una fila por cada fila con datos.
  const filas: FilaLeida[] = [];
  for (const m of matriz.slice(indiceEncabezado + 1)) {
    // Listas pegadas por bloques: los títulos repetidos y las filas de total, nota o firma no son datos.
    const textos = m.celdas.map((c) => c.valor).filter((v) => v !== null && String(v).trim() !== '');
    const titulos = textos.filter((v) => typeof v === 'string' && porTitulo.has(normalizar(v))).length;
    if (titulos >= 2 && titulos === textos.length) continue;
    // Un cierre trae a lo sumo la etiqueta y una cifra o dos; una fila de datos llena más columnas.
    if (textos.length <= 3 && esFilaDeCierre(textos[0])) continue;
    // Toda columna de la plantilla existe en la fila, aunque el archivo no la traiga (queda vacía).
    const celdas: Record<string, Celda> = Object.fromEntries(columnas.map((c) => [c.clave, null]));
    const conFormula: string[] = [];
    let hayDatos = false;
    for (const [clave, idx] of posiciones) {
      const c = m.celdas[idx];
      if (!c) {
        celdas[clave] = null;
        continue;
      }
      if (c.formula) {
        conFormula.push(clave);
        hayDatos = true;
      }
      let v = c.valor;
      if (typeof v === 'string') {
        v = v.trim();
        if (v === '') v = null;
      }
      if (v !== null) hayDatos = true;
      celdas[clave] = v;
    }
    if (hayDatos) filas.push({ fila: m.fila, celdas, conFormula });
  }
  if (filas.length === 0) {
    throw new BadRequestException('El archivo no tiene filas con datos debajo de los encabezados.');
  }
  if (filas.length > maxFilas) {
    throw new BadRequestException(
      `El archivo tiene ${filas.length} filas y el máximo es ${maxFilas} por importación. Divídelo en partes.`,
    );
  }
  return { filas, ignoradas };
}

// ───────────────────────── conversión de celdas ─────────────────────────

/** Texto de una celda (los números sin decimales de más); `null` si está vacía. */
export function aTexto(v: Celda): string | null {
  if (v === null) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  const t = v.trim();
  return t === '' ? null : t;
}

/** Los textos que empiezan con = o @ se rechazan: así no entran fórmulas escondidas como texto. */
export const empiezaComoFormula = (t: string) => /^[=@]/.test(t);

/** Número de una celda: acepta «12,5» y «1.234,56» (coma decimal). `undefined` si no es un número. */
export function aNumero(v: Celda): number | null | undefined {
  if (v === null) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (typeof v !== 'string') return undefined;
  let t = v.trim().replace(/\s/g, '').replace(/[%$]$/, '').replace(/^\$/, '');
  if (t === '') return null;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d+(,\d+)?$/.test(t)) t = t.replace(',', '.');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

/** Fecha de una celda (día, sin hora): fecha de Excel, `dd/mm/aaaa` o `aaaa-mm-dd`. `undefined` si no es válida. */
export function aFecha(v: Celda): Date | null | undefined {
  if (v === null) return null;
  const crear = (a: number, m: number, d: number): Date | undefined => {
    const f = new Date(Date.UTC(a, m - 1, d));
    return f.getUTCFullYear() === a && f.getUTCMonth() === m - 1 && f.getUTCDate() === d && a >= 2000 && a <= 2100
      ? f
      : undefined;
  };
  if (v instanceof Date) {
    return Number.isNaN(v.getTime()) ? undefined : crear(v.getUTCFullYear(), v.getUTCMonth() + 1, v.getUTCDate());
  }
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  let m = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/.exec(t);
  if (m) return crear(Number(m[3]), Number(m[2]), Number(m[1]));
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(t);
  if (m) return crear(Number(m[1]), Number(m[2]), Number(m[3]));
  return undefined;
}

// ───────────────────────────── plantilla ─────────────────────────────

/**
 * Plantilla descargable: una hoja con los encabezados (los obligatorios llevan *) y listas desplegables, y
 * una hoja «Instrucciones» con qué lleva cada columna y una fila de ejemplo. Los ejemplos NO van en la
 * hoja de datos, para que no se importen por accidente.
 */
export async function crearPlantilla(opciones: {
  hoja: string;
  columnas: ColumnaImportacion[];
  instrucciones: string[];
  /** Cuántas filas llevan lista desplegable. */
  filasConLista?: number;
}): Promise<Buffer> {
  const libro = new ExcelJS.Workbook();
  libro.creator = 'Cacao';
  libro.created = new Date();
  const hoja = libro.addWorksheet(opciones.hoja, { views: [{ state: 'frozen', ySplit: 1 }] });
  hoja.columns = opciones.columnas.map((c) => ({
    header: c.requerida ? `${c.titulo} *` : c.titulo,
    key: c.clave,
    width: c.ancho ?? 22,
  }));
  const encabezado = hoja.getRow(1);
  encabezado.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  encabezado.alignment = { vertical: 'middle', wrapText: true };
  encabezado.height = 30;
  encabezado.eachCell((celda, n) => {
    const col = opciones.columnas[n - 1];
    celda.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: col?.requerida ? 'FF2C5282' : 'FF718096' } };
    if (col?.nota) celda.note = col.nota;
  });
  const filasLista = opciones.filasConLista ?? 1000;
  opciones.columnas.forEach((c, i) => {
    if (!c.lista) return;
    for (let r = 2; r <= filasLista + 1; r++) {
      hoja.getCell(r, i + 1).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`"${c.lista.join(',')}"`],
        showErrorMessage: false,
      };
    }
  });

  const ayuda = libro.addWorksheet('Instrucciones');
  ayuda.getColumn(1).width = 34;
  ayuda.getColumn(2).width = 14;
  ayuda.getColumn(3).width = 70;
  ayuda.getColumn(4).width = 28;
  opciones.instrucciones.forEach((linea, i) => {
    const celda = ayuda.getCell(i + 1, 1);
    celda.value = linea;
    if (i === 0) celda.font = { bold: true, size: 13 };
  });
  const inicio = opciones.instrucciones.length + 2;
  ['Columna', 'Obligatoria', 'Qué escribir', 'Ejemplo'].forEach((t, i) => {
    const celda = ayuda.getCell(inicio, i + 1);
    celda.value = t;
    celda.font = { bold: true };
    celda.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEDF2F7' } };
  });
  opciones.columnas.forEach((c, i) => {
    ayuda.getCell(inicio + 1 + i, 1).value = c.titulo;
    ayuda.getCell(inicio + 1 + i, 2).value = c.requerida ? 'Sí' : 'No';
    const detalle = ayuda.getCell(inicio + 1 + i, 3);
    detalle.value = [c.nota, c.lista ? `Opciones: ${c.lista.join(', ')}.` : null].filter(Boolean).join(' ');
    detalle.alignment = { wrapText: true, vertical: 'top' };
    ayuda.getCell(inicio + 1 + i, 4).value = c.ejemplo ?? '';
  });

  return Buffer.from(await libro.xlsx.writeBuffer());
}
