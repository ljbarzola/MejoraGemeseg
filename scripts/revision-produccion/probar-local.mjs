#!/usr/bin/env node
// La misma revisión en Windows con Docker Desktop, a partir de un volcado (pg_dump -Fc) que se le indique.
//   node scripts/revision-produccion/probar-local.mjs --volcado <archivo.dump> [--rama <repo>] [--main <repo>] [--fase preparar|revisar]
// Sin --rama ni --main usa este repo en ambos lados (caso «sin cambios»: debe aprobar).
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const repo = resolve(aqui, '../..');
const args = process.argv.slice(2);
const poner = (nombre, valor) => { if (!args.includes(nombre)) args.push(nombre, valor); };
poner('--rama', repo);
poner('--main', args[args.indexOf('--rama') + 1]);
poner('--salida', join(tmpdir(), 'rev-salida'));
const r = spawnSync(process.execPath, [join(aqui, 'revisar.mjs'), ...args], { stdio: 'inherit' });
process.exit(r.status ?? 1);
