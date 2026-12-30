// Corre DENTRO de la red interna, en la imagen de Playwright. Sirve el frontend de cada lado con /api
// hacia su propio servidor y compara las pantallas. Solo imprime rutas y tipo de problema.
import { createServer, request } from 'node:http';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { createRequire } from 'node:module';

const { chromium } = createRequire('/herramientas/package.json')('playwright');
const cfg = JSON.parse(process.env.PANTALLAS); // { lados: {main,rama}: {dist, api, sesiones:[{token,user}]}, rutas: [] }

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.wasm': 'application/wasm',
};

function servir(dist, api, puerto) {
  return new Promise((listo) => {
    createServer((req, res) => {
      if (req.url.startsWith('/api/') || req.url.startsWith('/health')) {
        const { origin, referer, ...cabeceras } = req.headers;
        const destino = new URL(req.url, api);
        const p = request(destino, { method: req.method, headers: { ...cabeceras, host: destino.host } }, (r) => {
          res.writeHead(r.statusCode, r.headers);
          r.pipe(res);
        });
        p.on('error', () => { res.writeHead(502); res.end(); });
        req.pipe(p);
        return;
      }
      let archivo = join(dist, normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
      if (!existsSync(archivo) || statSync(archivo).isDirectory()) archivo = join(dist, 'index.html');
      res.writeHead(200, { 'content-type': TIPOS[extname(archivo)] ?? 'application/octet-stream' });
      res.end(readFileSync(archivo));
    }).listen(puerto, '127.0.0.1', listo);
  });
}

const PUERTOS = { main: 8001, rama: 8002 };
for (const lado of ['main', 'rama']) await servir(cfg.lados[lado].dist, cfg.lados[lado].api, PUERTOS[lado]);
const navegador = await chromium.launch();

const contextos = {};
async function contexto(lado, i) {
  const clave = `${lado}${i}`;
  if (!contextos[clave]) {
    const c = await navegador.newContext({ viewport: { width: 1530, height: 740 }, serviceWorkers: 'block' });
    await c.addInitScript(({ token, user }) => {
      localStorage.setItem('token', token);
      localStorage.setItem('user', JSON.stringify(user));
    }, cfg.lados[lado].sesiones[i]);
    contextos[clave] = c;
  }
  return contextos[clave];
}

async function visitar(lado, i, ruta) {
  const pagina = await (await contexto(lado, i)).newPage();
  const excepciones = new Map(); // clave interna (con mensaje) -> nombre que sí se puede imprimir
  pagina.on('pageerror', (e) => excepciones.set(`${e.name}:${String(e.message).replace(/\d+/g, '#').slice(0, 200)}`, e.name));
  pagina.on('dialog', (d) => d.dismiss());
  let cargo = true;
  try {
    await pagina.goto(`http://127.0.0.1:${PUERTOS[lado]}${ruta}`, { timeout: 30_000 });
    await pagina.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
    await pagina.waitForTimeout(700);
  } catch {
    cargo = false;
  }
  const estado = cargo
    ? await pagina.evaluate(() => {
        const raiz = document.getElementById('root');
        const texto = (raiz?.innerText ?? '').trim();
        const anchos = [document.documentElement, ...document.querySelectorAll('.main-content')];
        return {
          blanca: texto.length < 5 && !raiz?.querySelector('canvas, img, input, svg'),
          error: /Esta página no existe|Algo salió mal|Unexpected Application Error/.test(texto),
          scroll: anchos.some((e) => e.scrollWidth > e.clientWidth + 1),
          ruta: location.pathname,
        };
      }).catch(() => null)
    : null;
  await pagina.close();
  return { ...(estado ?? { blanca: true, error: false, scroll: false, ruta: '' }), cargo: !!estado, excepciones };
}

function problemas(main, rama) {
  const p = [];
  if (main.cargo && !rama.cargo) p.push('no carga');
  if (rama.blanca && !main.blanca) p.push('pantalla en blanco');
  if (rama.error && !main.error) p.push('pantalla de error');
  if (rama.scroll && !main.scroll) p.push('aparece scroll horizontal');
  const nuevas = [...rama.excepciones].filter(([k]) => !main.excepciones.has(k)).map(([, nombre]) => nombre);
  if (nuevas.length) p.push(`excepción de JavaScript (${[...new Set(nuevas)].join(', ')})`);
  return p;
}

const fallos = [];
let revisadas = 0;
let malasMain = 0;
for (const ruta of cfg.rutas) {
  let i = 0;
  // main y rama a la vez: misma carga para ambos y la mitad de tiempo.
  let [main, rama] = await Promise.all([visitar('main', 0, ruta), visitar('rama', 0, ruta)]);
  // Si el administrador de empresa es redirigido (no tiene ese módulo), se prueba con el super admin.
  if (main.ruta !== ruta && cfg.lados.main.sesiones.length > 1) {
    const otra = await visitar('main', 1, ruta);
    if (otra.ruta === ruta) [main, i, rama] = [otra, 1, await visitar('rama', 1, ruta)];
  }
  let p = problemas(main, rama);
  if (p.length) p = problemas(main, await visitar('rama', i, ruta)); // se confirma antes de rechazar
  if (p.length) fallos.push(`pantalla ${ruta}: ${p.join('; ')}`);
  if (main.blanca || main.ruta === '/login') malasMain++;
  revisadas++;
}
await navegador.close();
// Si en main la mayoría no abre, la comparación no dice nada: cuenta como fallo.
if (revisadas < 20 || malasMain > revisadas / 2) {
  fallos.push(`la revisión de pantallas no es válida: ${malasMain} de ${revisadas} no abrieron en main`);
}
console.log('@@RESULTADO@@' + JSON.stringify({ fallos, avisos: [], revisadas }));
process.exit(0);
