import { BadRequestException } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { createHash } from 'crypto';

/**
 * Conciliación bancaria (2026-12-09): lectura del estado de cuenta (Excel .xlsx o CSV) y reglas para proponer con qué cobro
 * o pago se corresponde cada movimiento. Es código puro: no toca la base. Solo LEE valores (una celda con fórmula usa
 * el resultado guardado; nada se ejecuta).
 */

export const MAX_BYTES_EXTRACTO = 3 * 1024 * 1024;
export const MAX_FILAS_EXTRACTO = 5000;
const MAX_COLUMNAS = 40;
const MAX_BYTES_DESCOMPRIMIDO = 40 * 1024 * 1024;

export type Celda = string | number | Date | null;

// ───────────────────────────── Lectura ─────────────────────────────

export const esZip = (b: Buffer) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b;

/** Suma lo que declara el directorio central del zip: si es enorme, es una «bomba» de compresión. */
export function tamanoDescomprimidoDeclarado(buf: Buffer): number {
  const minimo = Math.max(0, buf.length - 65557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= minimo; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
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

export function valorCelda(v: ExcelJS.CellValue): Celda {
  if (v === null || v === undefined) return null;
  if (v instanceof Date || typeof v === 'string' || typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  const o = v as unknown as Record<string, unknown>;
  if ('result' in o) return valorCelda(o.result as ExcelJS.CellValue);
  if (Array.isArray(o.richText)) return (o.richText as { text?: string }[]).map((t) => t.text ?? '').join('');
  if (typeof o.text === 'string') return o.text;
  return null;
}

/** CSV simple: comillas dobles y separador `;`, `,` o tabulador (el que más aparezca en la primera línea). */
export function filasDeCsv(texto: string): string[][] {
  const limpio = texto.replace(/^﻿/, '');
  const primera = limpio.split(/\r?\n/, 1)[0] ?? '';
  const n = (c: string) => primera.split(c).length - 1;
  const sep = n(';') >= n(',') && n(';') >= n('\t') ? ';' : n(',') >= n('\t') ? ',' : '\t';
  const filas: string[][] = [];
  let fila: string[] = [];
  let campo = '';
  let comillas = false;
  for (let i = 0; i < limpio.length; i++) {
    const c = limpio[i];
    if (comillas) {
      if (c === '"' && limpio[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') comillas = false;
      else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) { fila.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && limpio[i + 1] === '\n') i++;
      fila.push(campo); campo = ''; filas.push(fila); fila = [];
    } else campo += c;
  }
  if (campo !== '' || fila.length > 0) { fila.push(campo); filas.push(fila); }
  return filas;
}

/** Todo el archivo como una matriz de celdas (las filas vacías se descartan). Acepta .xlsx (primera hoja con datos) o .csv. */
export async function leerMatriz(buffer: Buffer): Promise<Celda[][]> {
  if (!buffer?.length) throw new BadRequestException('Elige el archivo del estado de cuenta.');
  if (buffer.length > MAX_BYTES_EXTRACTO) {
    throw new BadRequestException(`El archivo pesa demasiado: el máximo es ${MAX_BYTES_EXTRACTO / 1024 / 1024} MB. Súbelo por partes (por mes).`);
  }
  let matriz: Celda[][] = [];
  if (esZip(buffer)) {
    if (tamanoDescomprimidoDeclarado(buffer) > MAX_BYTES_DESCOMPRIMIDO) {
      throw new BadRequestException('El archivo es demasiado grande una vez abierto. Revisa que sea el estado de cuenta correcto.');
    }
    const libro = new ExcelJS.Workbook();
    try {
      await libro.xlsx.load(buffer as unknown as ExcelJS.Buffer);
    } catch {
      throw new BadRequestException('No se pudo leer el archivo. Sube un Excel en formato .xlsx o un CSV.');
    }
    const hoja = libro.worksheets.find((h) => h.state === 'visible' && h.actualRowCount > 0);
    if (!hoja) throw new BadRequestException('El archivo no tiene ninguna hoja con datos.');
    if (hoja.actualRowCount > MAX_FILAS_EXTRACTO + 60) {
      throw new BadRequestException(`El archivo tiene más de ${MAX_FILAS_EXTRACTO} movimientos. Súbelo por partes (por mes).`);
    }
    const ultima = Math.min(hoja.rowCount, MAX_FILAS_EXTRACTO + 2000);
    for (let r = 1; r <= ultima; r++) {
      const row = hoja.getRow(r);
      if (!row.hasValues) continue;
      const columnas = Math.min(Math.max(row.cellCount, row.actualCellCount), MAX_COLUMNAS);
      const celdas: Celda[] = [];
      for (let c = 1; c <= columnas; c++) celdas.push(valorCelda(row.getCell(c).value));
      matriz.push(celdas);
    }
  } else {
    let texto: string;
    try {
      texto = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      texto = new TextDecoder('latin1').decode(buffer); // CSV de bancos guardado en Windows
    }
    matriz = filasDeCsv(texto).map((f) => f.slice(0, MAX_COLUMNAS));
    if (matriz.length > MAX_FILAS_EXTRACTO + 60) {
      throw new BadRequestException(`El archivo tiene más de ${MAX_FILAS_EXTRACTO} movimientos. Súbelo por partes (por mes).`);
    }
  }
  matriz = matriz.filter((f) => f.some((c) => c !== null && String(c).trim() !== ''));
  if (!matriz.length) throw new BadRequestException('El archivo está vacío.');
  return matriz;
}

// ───────────────────────────── Conversión de celdas ─────────────────────────────

export const aTexto = (c: Celda): string => {
  if (c === null || c === undefined) return '';
  if (c instanceof Date) return fechaDeDate(c);
  return String(c).trim();
};

const fechaDeDate = (d: Date) => d.toISOString().slice(0, 10);

/** Fecha en YYYY-MM-DD, o null si no se entiende. Acepta dd/mm/aaaa, dd-mm-aa, aaaa-mm-dd, fecha de Excel y el número de serie. */
export function aFecha(c: Celda): string | null {
  if (c === null || c === undefined) return null;
  if (c instanceof Date) return Number.isNaN(c.getTime()) ? null : fechaDeDate(c);
  if (typeof c === 'number') {
    if (c > 20000 && c < 80000) return fechaDeDate(new Date(Date.UTC(1899, 11, 30) + Math.round(c) * 86400000)); // serie de Excel
    return null;
  }
  const t = c.trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(t);
  let y: number, mo: number, d: number;
  if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else {
    m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(t);
    if (!m) return null;
    d = +m[1]; mo = +m[2]; y = +m[3];
    if (y < 100) y += 2000;
  }
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2000 || y > 2100) return null;
  const iso = `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso ? iso : null;
}

/** Número con formato de banco: «$ 1.234,56», «1,234.56», «(120.00)» → -120, «120.00-» → -120. null si no es un número. */
export function aNumero(c: Celda): number | null {
  if (c === null || c === undefined) return null;
  if (typeof c === 'number') return Number.isFinite(c) ? c : null;
  if (c instanceof Date) return null;
  let t = c.trim().replace(/[$\sUSD]/gi, '');
  if (!t) return null;
  let negativo = false;
  if (/^\(.*\)$/.test(t)) { negativo = true; t = t.slice(1, -1); }
  if (t.endsWith('-')) { negativo = true; t = t.slice(0, -1); }
  if (t.startsWith('-')) { negativo = !negativo; t = t.slice(1); }
  else if (t.startsWith('+')) t = t.slice(1);
  if (!/^[\d.,]+$/.test(t)) return null;
  const punto = t.lastIndexOf('.');
  const coma = t.lastIndexOf(',');
  if (punto >= 0 && coma >= 0) {
    t = punto > coma ? t.replace(/,/g, '') : t.replace(/\./g, '').replace(',', '.');
  } else if (coma >= 0) {
    t = /,\d{1,2}$/.test(t) && t.split(',').length === 2 ? t.replace(',', '.') : t.replace(/,/g, '');
  } else if (punto >= 0 && /^\d{1,3}(\.\d{3})+$/.test(t)) {
    t = t.replace(/\./g, '');
  }
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return negativo ? -n : n;
}

// ───────────────────────────── Mapeo de columnas ─────────────────────────────

export type ModoMonto = 'MONTO' | 'DEBITO_CREDITO' | 'MONTO_TIPO';

export interface Mapeo {
  /** Fila (1 = la primera del archivo) donde están los títulos; los movimientos empiezan en la siguiente. */
  filaEncabezado: number;
  fecha: number;
  descripcion: number;
  /** -1 = el archivo no trae referencia. */
  referencia: number;
  modo: ModoMonto;
  /** Con MONTO y MONTO_TIPO: columna del valor. */
  monto: number;
  /** Con DEBITO_CREDITO. */
  debito: number;
  credito: number;
  /** Con MONTO_TIPO: columna que dice si es débito o crédito. */
  tipo: number;
}

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Adivina la fila de títulos y qué columna es cada cosa mirando los nombres. La persona lo puede corregir. */
export function sugerirMapeo(matriz: Celda[][]): Mapeo {
  const claves = ['fecha', 'descrip', 'detalle', 'concepto', 'monto', 'valor', 'debito', 'credito', 'referencia', 'documento', 'saldo', 'comprobante'];
  let mejor = 0;
  let puntos = -1;
  for (let i = 0; i < Math.min(matriz.length, 20); i++) {
    const p = matriz[i].filter((c) => { const t = sinTildes(aTexto(c)); return t && claves.some((k) => t.includes(k)); }).length;
    if (p > puntos) { puntos = p; mejor = i; }
  }
  const enc = matriz[mejor].map((c) => sinTildes(aTexto(c)));
  const buscar = (...ks: string[]) => enc.findIndex((t) => t && ks.some((k) => t.includes(k)));
  const fecha = buscar('fecha', 'date');
  const debito = buscar('debito', 'debe', 'retiro', 'egreso');
  const credito = buscar('credito', 'haber', 'deposito', 'ingreso', 'abono');
  const monto = buscar('monto', 'valor', 'importe');
  const tipo = buscar('tipo', 'dc', 'naturaleza');
  const modo: ModoMonto = debito >= 0 && credito >= 0 ? 'DEBITO_CREDITO' : monto >= 0 && tipo >= 0 ? 'MONTO_TIPO' : 'MONTO';
  return {
    filaEncabezado: mejor + 1,
    fecha: fecha >= 0 ? fecha : 0,
    descripcion: (() => { const i = buscar('descrip', 'detalle', 'concepto', 'glosa', 'transaccion'); return i >= 0 ? i : 1; })(),
    referencia: buscar('referencia', 'documento', 'comprobante', 'nro', 'numero'),
    modo,
    monto: monto >= 0 ? monto : 2,
    debito: debito >= 0 ? debito : -1,
    credito: credito >= 0 ? credito : -1,
    tipo: tipo >= 0 ? tipo : -1,
  };
}

export interface MovimientoLeido {
  fila: number;
  fecha: string;
  descripcion: string;
  referencia: string;
  /** Con signo: crédito (entra dinero) positivo, débito (sale) negativo. */
  monto: number;
}

export function normalizarMapeo(m: Partial<Mapeo> | undefined, columnas: number): Mapeo {
  const entero = (v: unknown, min: number, max: number, nombre: string) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < min || n > max) throw new BadRequestException(`Elige la columna de ${nombre}.`);
    return n;
  };
  const modo = m?.modo;
  if (modo !== 'MONTO' && modo !== 'DEBITO_CREDITO' && modo !== 'MONTO_TIPO') throw new BadRequestException('Indica cómo viene el monto en el archivo.');
  const base: Mapeo = {
    filaEncabezado: entero(m?.filaEncabezado, 0, 200, 'la fila de títulos'),
    fecha: entero(m?.fecha, 0, columnas - 1, 'la fecha'),
    descripcion: entero(m?.descripcion, 0, columnas - 1, 'la descripción'),
    referencia: m?.referencia === -1 || m?.referencia === undefined || m?.referencia === null ? -1 : entero(m.referencia, 0, columnas - 1, 'la referencia'),
    modo, monto: -1, debito: -1, credito: -1, tipo: -1,
  };
  if (modo === 'DEBITO_CREDITO') {
    base.debito = entero(m?.debito, 0, columnas - 1, 'los débitos');
    base.credito = entero(m?.credito, 0, columnas - 1, 'los créditos');
  } else {
    base.monto = entero(m?.monto, 0, columnas - 1, 'el monto');
    if (modo === 'MONTO_TIPO') base.tipo = entero(m?.tipo, 0, columnas - 1, 'el tipo (débito o crédito)');
  }
  return base;
}

/** Convierte las filas de datos en movimientos con signo. Lo que no se entiende (totales, saldos, títulos repetidos) se cuenta aparte. */
export function extraerMovimientos(matriz: Celda[][], mapeo: Mapeo): { movimientos: MovimientoLeido[]; ignoradas: { fila: number; motivo: string }[] } {
  const movimientos: MovimientoLeido[] = [];
  const ignoradas: { fila: number; motivo: string }[] = [];
  for (let i = mapeo.filaEncabezado; i < matriz.length; i++) {
    const f = matriz[i];
    const fila = i + 1;
    const fecha = aFecha(f[mapeo.fecha] ?? null);
    if (!fecha) { ignoradas.push({ fila, motivo: 'La fecha no se entiende (puede ser un total o un título).' }); continue; }
    let monto: number | null = null;
    if (mapeo.modo === 'DEBITO_CREDITO') {
      const d = aNumero(f[mapeo.debito] ?? null);
      const c = aNumero(f[mapeo.credito] ?? null);
      if (c && c !== 0) monto = Math.abs(c);
      else if (d && d !== 0) monto = -Math.abs(d);
    } else {
      const v = aNumero(f[mapeo.monto] ?? null);
      if (v !== null && v !== 0) {
        if (mapeo.modo === 'MONTO_TIPO') {
          const t = sinTildes(aTexto(f[mapeo.tipo] ?? null));
          if (/^(d|deb|db|-)|debito|retiro|egreso|cargo/.test(t)) monto = -Math.abs(v);
          else if (/^(c|cr|cre|\+)|credito|deposito|ingreso|abono/.test(t)) monto = Math.abs(v);
        } else monto = v;
      }
    }
    if (monto === null || monto === 0) { ignoradas.push({ fila, motivo: 'No tiene monto.' }); continue; }
    movimientos.push({
      fila, fecha,
      descripcion: aTexto(f[mapeo.descripcion] ?? null).slice(0, 500),
      referencia: mapeo.referencia >= 0 ? aTexto(f[mapeo.referencia] ?? null).slice(0, 200) : '',
      monto: Math.round(monto * 100) / 100,
    });
  }
  return { movimientos, ignoradas };
}

/**
 * Huella de un movimiento para no importarlo dos veces si se sube de nuevo el mismo archivo (o uno que se traslapa).
 * `ordinal` distingue dos movimientos idénticos del mismo día (dos transferencias iguales).
 */
export function huellaMovimiento(m: { fecha: string; monto: number; descripcion: string; referencia: string }, ordinal: number): string {
  const norm = (s: string) => sinTildes(s).replace(/\s+/g, ' ');
  return createHash('sha1').update(`${m.fecha}|${m.monto.toFixed(2)}|${norm(m.referencia)}|${norm(m.descripcion)}|${ordinal}`).digest('hex');
}

// ───────────────────────────── Coincidencias ─────────────────────────────

export type TipoPareja = 'COBRO' | 'PAGO_GASTO' | 'PAGO_CUSTODIA' | 'REPOSICION_CAJA';
export const TIPOS_PAREJA: readonly TipoPareja[] = ['COBRO', 'PAGO_GASTO', 'PAGO_CUSTODIA', 'REPOSICION_CAJA'];
/** Los cobros entran al banco (crédito); lo demás es plata que sale (débito). */
export const esEntrada = (t: TipoPareja) => t === 'COBRO';

export interface UnidadPareja {
  /** Identificador estable para comparar: «COBRO:12» o «PAGO_CUSTODIA:5+6+7». */
  clave: string;
  tipo: TipoPareja;
  /** Ids de las filas que la forman (un pago de custodia agrupa varios viajes). */
  ids: number[];
  /** Siempre positivo. */
  monto: number;
  fecha: string;
  referencia: string;
  /** Lo que se ve en la pantalla: «Factura 001-900-000000012 · Cliente». */
  etiqueta: string;
  /** Palabras que se buscan en la descripción del banco (nombre del cliente o proveedor). */
  nombres: string[];
}

export interface MovimientoParaPareja {
  id: number;
  fecha: string;
  monto: number;
  descripcion: string;
  referencia: string;
}

export interface Propuesta {
  unidad: UnidadPareja;
  puntos: number;
  confianza: 'ALTA' | 'MEDIA' | 'BAJA';
  razones: string[];
}

const TOLERANCIA_MONTO = 0.005;
export const montoIgual = (a: number, b: number) => Math.abs(a - b) <= TOLERANCIA_MONTO;

const dias = (a: string, b: string) => Math.abs(Math.round((new Date(`${a}T00:00:00Z`).getTime() - new Date(`${b}T00:00:00Z`).getTime()) / 86400000));
const soloAlfanum = (s: string) => sinTildes(s).replace(/[^a-z0-9]/g, '');

/** ¿La referencia de la pareja aparece en la referencia o la descripción del banco (o al revés)? Mínimo 4 caracteres. */
function coincideReferencia(mov: MovimientoParaPareja, u: UnidadPareja): boolean {
  const r = soloAlfanum(u.referencia);
  if (r.length < 4) return false;
  const rb = soloAlfanum(mov.referencia);
  const db = soloAlfanum(mov.descripcion);
  return (rb.length >= 4 && (rb.includes(r) || r.includes(rb))) || db.includes(r);
}

/** Palabras que aparecen en muchos nombres y no identifican a nadie (tipo de sociedad, «ejemplo» de los datos de prueba…). */
const PALABRAS_COMUNES = new Set(['ejemplo', 'compania', 'sociedad', 'anonima', 'ltda', 'corp', 'empresa', 'cliente', 'servicios', 'cuenta']);

function coincideNombre(mov: MovimientoParaPareja, u: UnidadPareja): boolean {
  const texto = sinTildes(`${mov.descripcion} ${mov.referencia}`);
  return u.nombres.some((n) => sinTildes(n).split(/[^a-z0-9ñ]+/).filter((p) => p.length >= 4 && !PALABRAS_COMUNES.has(p)).some((p) => texto.includes(p)));
}

/**
 * Puntúa una pareja posible para un movimiento. Sin el mismo monto no hay propuesta (null). Con el mismo monto: base 50;
 * +25 si es del mismo día (hasta +5 a 10 días); +30 si la referencia coincide; +10 si el nombre aparece en la descripción.
 * Una referencia que coincide admite hasta 45 días de diferencia; sin ella, 10.
 */
export function puntuar(mov: MovimientoParaPareja, u: UnidadPareja): Propuesta | null {
  if ((mov.monto > 0) !== esEntrada(u.tipo)) return null;
  if (!montoIgual(Math.abs(mov.monto), u.monto)) return null;
  const d = dias(mov.fecha, u.fecha);
  const ref = coincideReferencia(mov, u);
  if (d > (ref ? 45 : 10)) return null;
  const razones = ['Mismo monto'];
  let puntos = 50;
  if (d === 0) { puntos += 25; razones.push('mismo día'); }
  else if (d <= 2) { puntos += 20; razones.push(`${d} ${d === 1 ? 'día' : 'días'} de diferencia`); }
  else if (d <= 5) { puntos += 12; razones.push(`${d} días de diferencia`); }
  else if (d <= 10) { puntos += 5; razones.push(`${d} días de diferencia`); }
  else razones.push(`${d} días de diferencia`);
  if (ref) { puntos += 30; razones.push('la referencia coincide'); }
  if (coincideNombre(mov, u)) { puntos += 10; razones.push('el nombre aparece en la descripción'); }
  return { unidad: u, puntos, confianza: puntos >= 85 ? 'ALTA' : puntos >= 65 ? 'MEDIA' : 'BAJA', razones };
}

/**
 * Para cada movimiento pendiente, su mejor pareja y otras opciones. Una pareja no se ofrece como «mejor» a dos
 * movimientos a la vez: se asignan primero los pares más seguros.
 */
export function proponerCoincidencias(movs: MovimientoParaPareja[], unidades: UnidadPareja[]): Map<number, { mejor: Propuesta | null; otras: Propuesta[] }> {
  const candidatos = new Map<number, Propuesta[]>();
  const pares: { movId: number; p: Propuesta }[] = [];
  for (const m of movs) {
    const lista: Propuesta[] = [];
    for (const u of unidades) {
      const p = puntuar(m, u);
      if (p) { lista.push(p); pares.push({ movId: m.id, p }); }
    }
    candidatos.set(m.id, lista.sort((a, b) => b.puntos - a.puntos));
  }
  pares.sort((a, b) => b.p.puntos - a.p.puntos || a.movId - b.movId);
  const movAsignado = new Set<number>();
  const claveUsada = new Set<string>();
  const mejor = new Map<number, Propuesta>();
  for (const { movId, p } of pares) {
    if (movAsignado.has(movId) || claveUsada.has(p.unidad.clave)) continue;
    movAsignado.add(movId);
    claveUsada.add(p.unidad.clave);
    mejor.set(movId, p);
  }
  const salida = new Map<number, { mejor: Propuesta | null; otras: Propuesta[] }>();
  for (const m of movs) {
    const elegida = mejor.get(m.id) ?? null;
    const otras = (candidatos.get(m.id) ?? []).filter((p) => p.unidad.clave !== elegida?.unidad.clave).slice(0, 4);
    salida.set(m.id, { mejor: elegida, otras });
  }
  return salida;
}
