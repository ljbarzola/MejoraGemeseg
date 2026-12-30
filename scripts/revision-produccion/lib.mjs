// Utilidades comunes: docker y psql. Sin dependencias.
import { spawnSync } from 'node:child_process';

/** Ejecuta docker. Lanza si falla (salvo `permitirFallo`). El mensaje de error NO incluye la salida: puede traer datos. */
export function docker(args, { input, permitirFallo = false, verSalida = false, limiteMs } = {}) {
  const r = spawnSync('docker', args, {
    input,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    timeout: limiteMs,
    stdio: verSalida ? ['ignore', 'inherit', 'inherit'] : ['pipe', 'pipe', 'pipe'],
  });
  if (!permitirFallo && (r.error || r.status !== 0)) {
    throw new Error(`falló «docker ${args[0]} ${args[1] ?? ''}» (código ${r.status ?? r.error?.code})`);
  }
  return { codigo: r.error ? 1 : r.status, salida: r.stdout ?? '', error: r.stderr ?? '' };
}

/** Consulta en el Postgres temporal. Devuelve filas como arreglos de texto. */
export function psql(contenedor, base, sql) {
  const r = docker(
    ['exec', '-i', contenedor, 'psql', '-U', 'postgres', '-d', base, '-At', '-F', '\x1f', '-R', '\x1e', '-v', 'ON_ERROR_STOP=1'],
    { input: sql, permitirFallo: true },
  );
  // El texto de error de Postgres puede citar valores de una fila: no se propaga.
  if (r.codigo !== 0) throw new Error(`falló una consulta en la base temporal (${base})`);
  const texto = r.salida.replace(/\n$/, '');
  return texto ? texto.split('\x1e').map((f) => f.split('\x1f')) : [];
}

export const ident = (s) => `"${String(s).replace(/"/g, '""')}"`;
export const literal = (s) => `'${String(s).replace(/'/g, "''")}'`;
export const dormir = (ms) => new Promise((ok) => setTimeout(ok, ms));
