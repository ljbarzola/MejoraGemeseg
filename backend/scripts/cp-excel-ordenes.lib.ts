/**
 * Lectura del Excel del área de Contratación Pública («BASE - REPORTE ECONOMISTA», hoja de órdenes). El archivo NO va en el
 * repositorio: se pasa por argumento. Copiado del cargador original (rama claude/cp-recarga-ordenes-excel), solo la hoja de órdenes.
 * Lo usan cargar-cp-ordenes-pasadas.ts y cp-puestos-24h.ts.
 */
import * as fs from 'fs';
import * as path from 'path';
import ExcelJS from 'exceljs';

// Días entre dos fechas ISO (inclusivo): la misma cuenta del informe del área.
export const diasEntre = (a: string, b: string) => {
  const t = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
  return Math.round((t(b) - t(a)) / 86_400_000) + 1;
};

export function urlBase(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const env = fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').replace(/^\uFEFF/, '');
  const m = /^DATABASE_URL=(.+)$/m.exec(env);
  if (!m) throw new Error('Falta DATABASE_URL');
  return m[1].trim();
}
export const enmascarar = (s: string) => s.replace(/:\/\/[^@]*@/, '://***@');

// ---------------------------------------------------------------- utilidades
export const sinTildes = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
export const limpiar = (v: unknown): string | null => {
  if (v == null) return null;
  const t = String(v).replace(/[\t\r\n]+/g, ' ').replace(/\s+/g, ' ').replace(/^\*+\s*/, '').trim();
  return t && t !== '-' ? t : null;
};
export const num = (v: unknown): number | null => {
  if (v == null || v === '' || v === '-') return null;
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
export const cached = (v: any): any => (v && typeof v === 'object' && !(v instanceof Date) ? ('result' in v ? v.result : null) : v);
export const ymd = (d: Date) => d.toISOString().slice(0, 10);
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Clave para comparar nombres de entidad: sin tildes, sin signos y con un solo espacio. */
export const claveNombre = (s: string) => sinTildes(s).replace(/[^A-Z0-9]+/g, ' ').trim();
// ---------------------------------------------------------------- lectura del Excel
export interface Orden {
  fila: number;
  entidadExcel: string;
  numero: string;
  descripcion: string | null;
  puestos: number | null;
  valorTotal: number | null;
  lugar: string | null;
  regionExcel: string | null;
  inicio: string | null;
  fin: string | null;
  duracion: number | null;
  supervisor: string | null;
  curDevengado: number | null;
  observacion: string | null;
  estadoExcel: string | null;
  facturaMensual: number | null;
  variacionEmision: number | null;
  variacionDesembolso: number | null;
  armasColumnas: Record<string, number>;
  correcciones: string[]; // lo que el script arregló del Excel (para confirmar con el área)
}

function fecha(v: any, orden: { correcciones: string[] }, campo: string): string | null {
  const x = cached(v);
  if (x == null || x === '' || x === 'N/A') return null;
  if (x instanceof Date) return ymd(x);
  const s = String(x).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4,5})$/.exec(s);
  if (m) {
    let anio = m[3];
    if (anio.length === 5) {
      anio = anio.replace(/^1(\d{4})$/, '$1');
      orden.correcciones.push(`${campo} «${s}» tenía el año con 5 cifras; se leyó como ${m[1].padStart(2, '0')}/${m[2].padStart(2, '0')}/${anio}`);
    }
    return `${anio}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  orden.correcciones.push(`${campo} «${s}» no se entiende como fecha; se dejó vacía`);
  return null;
}

export async function leerExcel(ruta: string): Promise<Orden[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(ruta);
  const ws = wb.worksheets[0];
  const cab: Record<string, number> = {};
  ws.getRow(2).eachCell((c, i) => {
    cab[sinTildes(String(c.value ?? ''))] = i;
  });
  const col = (r: ExcelJS.Row, nombre: string) => (cab[nombre] ? r.getCell(cab[nombre]).value : null);
  const ordenes: Orden[] = [];
  for (let n = 3; n <= ws.rowCount; n++) {
    const r = ws.getRow(n);
    if (!limpiar(col(r, 'ENTIDAD')) && !limpiar(col(r, '#ORDEN'))) continue;
    const o: Orden = {
      fila: n,
      entidadExcel: limpiar(col(r, 'ENTIDAD')) ?? '',
      numero: '',
      descripcion: limpiar(col(r, 'DESCRIPCION ORDEN DE COMPRA')),
      puestos: null,
      valorTotal: num(cached(col(r, 'MONTO TOTAL SIN IVA'))),
      lugar: limpiar(col(r, 'LUGAR DE SERVICIO')),
      regionExcel: limpiar(col(r, 'REGION')),
      inicio: null,
      fin: null,
      duracion: num(cached(col(r, 'DURACION (MESES)'))),
      supervisor: limpiar(col(r, 'SUPERVISOR')),
      curDevengado: num(cached(col(r, 'CUR DEVENGADO'))),
      observacion: limpiar(col(r, 'OBSERVACION')),
      estadoExcel: limpiar(cached(col(r, 'ESTADO'))),
      facturaMensual: num(cached(col(r, 'FACTURA MENSUAL'))),
      variacionEmision: num(cached(col(r, 'VARIACION EMISION CUR'))),
      variacionDesembolso: num(cached(col(r, 'VARIACION DESEMBOLSO'))),
      armasColumnas: {},
      correcciones: [],
    };
    let numero = (limpiar(col(r, '#ORDEN')) ?? '').replace(/\s+/g, '');
    if (/^E-\d/.test(numero)) {
      o.correcciones.push(`Número de orden «${numero}» sin la «C» inicial; se leyó como CE-${numero.slice(2)}`);
      numero = 'C' + numero;
    }
    o.numero = numero;
    const p = num(cached(col(r, 'CANT. PUESTOS')));
    o.puestos = p != null && p > 0 ? Math.round(p) : null;
    // Se guarda también el 0 explícito (el área anotó «0»); lo vacío o «-» queda sin dato.
    for (const [k, nombre] of [['LETAL', 'ARMA LETAL'], ['MOVIL', 'ARMA MOVIL'], ['FOGUEO', 'ARMA FOGUEO'], ['TRAUMATICA', 'ARMA TRAUMATICA'], ['SIN_ARMA', 'NO HAY ARMA'], ['DECOMISO', 'DECOMISO']] as const) {
      const v = num(cached(col(r, nombre)));
      if (v != null) o.armasColumnas[k] = Math.round(v);
    }
    o.inicio = fecha(col(r, 'INCIO DE SERVICIO'), o, 'Inicio');
    o.fin = fecha(col(r, 'FINALIZACION DE SERVICIO'), o, 'Fin');
    if (o.inicio && o.fin && o.inicio > o.fin) {
      // Pasó con una orden de 3 meses: inicio 01/12/2026 y fin 28/02/2026. La duración (3 meses) confirma que el inicio es de 2025.
      const ini = `${+o.inicio.slice(0, 4) - 1}${o.inicio.slice(4)}`;
      if (o.duracion && Math.abs(diasEntre(ini, o.fin) / 30.4375 - o.duracion) < 1) {
        o.correcciones.push(`El inicio (${o.inicio}) era posterior al fin (${o.fin}); por la duración de ${o.duracion} meses se leyó como ${ini}`);
        o.inicio = ini;
      } else {
        o.correcciones.push(`El inicio (${o.inicio}) es posterior al fin (${o.fin}); se dejaron las dos fechas vacías`);
        o.inicio = null;
        o.fin = null;
      }
    }
    ordenes.push(o);
  }
  return ordenes;
}

/** Nombre del Excel → nombre con que el área creó la entidad, cuando no son iguales letra a letra. */
const ALIAS: Record<string, string> = { 'ARCHIVO HISTORICO QUITO': 'ARCHIVO HISTORICO NACIONAL QUITO' };
export const claveEntidad = (nombre: string) => {
  const k = claveNombre(nombre);
  return ALIAS[k] ?? k;
};
