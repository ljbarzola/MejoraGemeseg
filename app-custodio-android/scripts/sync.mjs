// Prepara el proyecto de Android con la dirección que cargará la app (`npx cap sync`).
//   node scripts/sync.mjs prod   → https://app.gemeseg.com/campo (o CAMPO_URL si la defines)
//   node scripts/sync.mjs dev    → http://<IP de esta PC>:5475/campo (o CAMPO_URL), con http permitido SOLO ahí
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const modo = process.argv[2];
if (modo !== 'prod' && modo !== 'dev') {
  console.error('Uso: node scripts/sync.mjs prod|dev');
  process.exit(1);
}

/** Primera IP de red local (192.168.x.x, 10.x.x.x o 172.16-31.x.x) de esta PC. */
function ipLocal() {
  for (const lista of Object.values(networkInterfaces())) {
    for (const i of lista ?? []) {
      if (i.family === 'IPv4' && !i.internal && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address)) return i.address;
    }
  }
  return null;
}

const env = { ...process.env };
if (modo === 'prod') {
  env.CAMPO_URL = process.env.CAMPO_URL || 'https://app.gemeseg.com/campo';
} else if (!process.env.CAMPO_URL) {
  const ip = ipLocal();
  if (!ip) {
    console.error('No encontré la IP de esta PC en la red. Define la dirección a mano, por ejemplo:\n  set CAMPO_URL=http://192.168.1.20:5475/campo   (PowerShell: $env:CAMPO_URL="http://192.168.1.20:5475/campo")');
    process.exit(1);
  }
  env.CAMPO_URL = `http://${ip}:5475/campo`;
}
console.log(`La app abrirá: ${env.CAMPO_URL}${modo === 'dev' ? '  (variante de desarrollo: http permitido)' : ''}`);

const r = spawnSync('npx', ['cap', 'sync', 'android'], { cwd: raiz, stdio: 'inherit', shell: true, env });
process.exit(r.status ?? 1);
