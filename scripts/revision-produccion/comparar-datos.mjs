// Foto de una copia de la base (tablas, columnas, filas y huella del contenido) y comparación rama vs main.
import { psql, ident, literal } from './lib.mjs';

/**
 * Tablas cuyo CONTENIDO cambia solo por usar la app: no se avisa por su huella (las filas y columnas sí se comparan).
 * Lista corta a propósito; cada entrada dice por qué.
 */
export const SIN_HUELLA = new Map([
  ['public.IaLlamada', 'registro de cada llamada a la IA, con purga por fecha'],
  ['public.AuthAttempt', 'contador de intentos de inicio de sesión'],
]);
/** Columnas de auditoría: el arranque de cada servidor las pone con la hora de ese momento. */
const COLUMNA_DE_HORA = /^(created|updated)_?at$/i;

export function fotoEsquema(contenedor, base) {
  const tablas = new Map();
  const filas = psql(contenedor, base, `
    SELECT n.nspname || '.' || c.relname, a.attname, format_type(a.atttypid, a.atttypmod), a.attnotnull::int,
           (a.atthasdef OR a.attidentity <> '' OR a.attgenerated <> '')::int
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE c.relkind IN ('r','p') AND n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg\\_%'
    ORDER BY 1, 2;`);
  for (const [tabla, col, tipo, noNulo, conDefecto] of filas) {
    if (!tablas.has(tabla)) tablas.set(tabla, new Map());
    if (col) tablas.get(tabla).set(col, { tipo, noNulo: noNulo === '1', conDefecto: conDefecto === '1' });
  }
  return tablas;
}

const nombreSql = (tabla) => tabla.split(/\.(.*)/s).filter(Boolean).map(ident).join('.');

/** Filas, huella ordenada de las columnas pedidas y cuántos valores no nulos tiene cada una. */
function consultaContenido(tabla, columnas) {
  const fila = `md5(ROW(${columnas.map(ident).join(',')})::text)`;
  const huella = columnas.length ? `coalesce(md5(string_agg(${fila}, '' ORDER BY ${fila})), '')` : `''`;
  const cuentas = columnas.length ? `ARRAY[${columnas.map((c) => `count(${ident(c)})`).join(',')}]::text` : `'{}'`;
  return `SELECT ${literal(tabla)}, count(*), ${huella}, ${cuentas} FROM ${nombreSql(tabla)}`;
}

/** Todas las tablas en una sola sesión de psql (una llamada a Docker por tabla tardaba minutos). */
function contenidos(contenedor, base, pedidas) {
  // Una sola sentencia: psql separa distinto los resultados de sentencias sueltas.
  const filas = psql(contenedor, base, `${pedidas.map(([tabla, columnas]) => consultaContenido(tabla, columnas)).join(' UNION ALL ')};`);
  const columnasDe = new Map(pedidas);
  return new Map(filas.map(([tabla, total, md5, cuentas]) => {
    const numeros = cuentas.slice(1, -1).split(',').map(Number);
    return [tabla, { total: Number(total), md5, noNulos: new Map(columnasDe.get(tabla).map((c, i) => [c, numeros[i]])) }];
  }));
}

/** Filas de cada tabla de una copia. */
export function contarFilas(contenedor, base) {
  const tablas = [...fotoEsquema(contenedor, base).keys()];
  if (!tablas.length) return new Map();
  const sql = tablas.map((t) => `SELECT ${literal(t)}, count(*) FROM ${nombreSql(t)}`).join(' UNION ALL ');
  return new Map(psql(contenedor, base, `${sql};`).map(([t, n]) => [t, Number(n)]));
}

/**
 * Lo que se borró AL USAR la app. Cada copia se compara consigo misma antes del uso: abrir pantallas también
 * guarda cosas (p. ej. gráficos que se congelan al verlos) y no siempre igual en los dos lados.
 */
export function borradosPorElUso(antes, despues) {
  const fallos = [];
  for (const [tabla, n] of antes.rama) {
    const perdidasRama = n - (despues.rama.get(tabla) ?? 0);
    const perdidasMain = Math.max(0, (antes.main.get(tabla) ?? 0) - (despues.main.get(tabla) ?? 0));
    if (perdidasRama > perdidasMain) {
      fallos.push(`al usar la app la rama borra filas de ${tabla}: ${perdidasRama} (main: ${perdidasMain})`);
    }
  }
  return fallos;
}

export function compararDatos(contenedor, baseMain, baseRama) {
  const fallos = [];
  const avisos = [];
  const main = fotoEsquema(contenedor, baseMain);
  const rama = fotoEsquema(contenedor, baseRama);
  if (main.size === 0) fallos.push('la copia de main no tiene ninguna tabla: la restauración no sirvió');

  const pedidas = [];
  for (const [tabla, cols] of main) {
    const colsRama = rama.get(tabla);
    if (!colsRama) {
      fallos.push(`falta la tabla ${tabla}`);
      continue;
    }
    for (const [col, def] of cols) {
      const d = colsRama.get(col);
      if (!d) fallos.push(`falta la columna ${tabla}.${col}`);
      else if (d.tipo !== def.tipo) fallos.push(`cambia el tipo de ${tabla}.${col}: ${def.tipo} -> ${d.tipo}`);
      else if (d.noNulo !== def.noNulo) avisos.push(`cambia la obligatoriedad de ${tabla}.${col}`);
    }
    for (const [col, d] of colsRama) {
      if (!cols.has(col) && d.noNulo && !d.conDefecto) {
        fallos.push(`columna nueva obligatoria y sin valor por defecto: ${tabla}.${col}`);
      }
    }
    // Contenido: solo columnas presentes en ambas y con el mismo tipo.
    const comunes = [...cols.keys()]
      .filter((c) => colsRama.get(c)?.tipo === cols.get(c).tipo && !COLUMNA_DE_HORA.test(c))
      .sort();
    pedidas.push([tabla, comunes]);
  }

  const enMain = pedidas.length ? contenidos(contenedor, baseMain, pedidas) : new Map();
  const enRama = pedidas.length ? contenidos(contenedor, baseRama, pedidas) : new Map();
  for (const [tabla, comunes] of pedidas) {
    const a = enMain.get(tabla);
    const b = enRama.get(tabla);
    if (!a || !b) {
      fallos.push(`no se pudo leer el contenido de ${tabla}`);
      continue;
    }
    if (b.total < a.total) fallos.push(`hay menos filas en ${tabla}: ${a.total} en main, ${b.total} en la rama`);
    else if (b.total > a.total) avisos.push(`hay más filas en ${tabla}: ${a.total} -> ${b.total}`);
    else if (a.md5 !== b.md5 && !SIN_HUELLA.has(tabla)) avisos.push(`se modificaron datos existentes de ${tabla}`);
    // Vaciar una columna también es perder información, aunque la fila siga ahí.
    if (b.total >= a.total && !SIN_HUELLA.has(tabla)) {
      for (const c of comunes) {
        const perdidos = a.noNulos.get(c) - b.noNulos.get(c);
        if (perdidos > 0) fallos.push(`se vaciaron ${perdidos} datos de ${tabla}.${c}`);
      }
    }
  }
  for (const tabla of rama.keys()) if (!main.has(tabla)) avisos.push(`tabla nueva: ${tabla}`);
  return { fallos, avisos, tablas: main.size };
}
