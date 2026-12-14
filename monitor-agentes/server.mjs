// Monitor local de agentes de Claude Code («Oficina de agentes · Desarrollo»).
// Recibe los hooks HTTP de Claude Code y los muestra como una oficina.
// Sin dependencias. Escucha SOLO en 127.0.0.1: nada sale del equipo.
// Uso: node server.mjs   (puerto 4821; otro con PUERTO=xxxx)

import http from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { aplicarEvento, estadoInicial, limpiarTerminados, vistaPublica, retirarViejos } from './lib/estado.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const PUERTO = Number(process.env.PUERTO || 4821);
const HOST = '127.0.0.1';
const PUBLICO = path.join(DIR, 'public');
const DIBUJO = path.join(DIR, '..', 'frontend', 'src', 'components', 'sistemas', 'oficina', 'dibujo');
const DATOS = path.join(DIR, 'datos');
const ARCHIVO_ESTADO = path.join(DATOS, 'estado.json');

let estado = estadoInicial();
try {
  if (existsSync(ARCHIVO_ESTADO)) estado = { ...estadoInicial(), ...JSON.parse(readFileSync(ARCHIVO_ESTADO, 'utf8')) };
} catch {
  console.warn('No se pudo leer el estado guardado; se empieza vacío.');
}

const clientes = new Set();
let guardadoPendiente = null;

function emitir() {
  const datos = `data: ${JSON.stringify(vistaPublica(estado))}\n\n`;
  for (const res of clientes) res.write(datos);
  clearTimeout(guardadoPendiente);
  guardadoPendiente = setTimeout(async () => {
    try {
      await mkdir(DATOS, { recursive: true });
      await writeFile(ARCHIVO_ESTADO, JSON.stringify(estado));
    } catch (e) {
      console.warn('No se pudo guardar el estado:', e.message);
    }
  }, 1000);
}

// Rama de git por carpeta, con caché corta (los worktrees cambian poco).
const ramas = new Map();
function ramaDe(cwd) {
  if (!cwd) return;
  const c = ramas.get(cwd);
  if (c && Date.now() - c.t < 60000) {
    for (const ag of Object.values(estado.agentes)) if (ag.carpeta === cwd && c.rama) ag.rama = c.rama;
    return;
  }
  ramas.set(cwd, { t: Date.now(), rama: c?.rama });
  execFile('git', ['-C', cwd, 'rev-parse', '--abbrev-ref', 'HEAD'], { timeout: 3000 }, (err, out) => {
    const rama = err ? undefined : out.trim();
    ramas.set(cwd, { t: Date.now(), rama });
    let cambio = false;
    for (const ag of Object.values(estado.agentes)) {
      if (ag.carpeta === cwd && ag.rama !== rama) {
        ag.rama = rama;
        cambio = true;
      }
    }
    if (cambio) emitir();
  });
}

const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

function hostValido(req) {
  // Evita que una página web cualquiera hable con el monitor (DNS rebinding).
  const h = String(req.headers.host || '');
  return h === `${HOST}:${PUERTO}` || h === `localhost:${PUERTO}`;
}

function leerCuerpo(req, limite = 2_000_000) {
  return new Promise((resolve, reject) => {
    let n = 0;
    const partes = [];
    req.on('data', (c) => {
      n += c.length;
      if (n > limite) {
        reject(new Error('demasiado grande'));
        req.destroy();
      } else partes.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(partes).toString('utf8')));
    req.on('error', reject);
  });
}

const servidor = http.createServer(async (req, res) => {
  if (!hostValido(req)) {
    res.writeHead(403).end();
    return;
  }
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (req.method === 'POST' && url.pathname === '/hooks') {
    // Responder 200 vacío: un cuerpo con texto lo toma Claude Code como error.
    try {
      const ev = JSON.parse(await leerCuerpo(req));
      if (aplicarEvento(estado, ev, Date.now())) {
        const ag = ev.session_id && estado.agentes[ev.session_id];
        if (ag) ramaDe(ag.carpeta);
        emitir();
      }
    } catch (e) {
      console.warn('Evento no válido:', e.message);
    }
    res.writeHead(200).end();
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/limpiar') {
    limpiarTerminados(estado);
    emitir();
    res.writeHead(204).end();
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/eventos') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(`data: ${JSON.stringify(vistaPublica(estado))}\n\n`);
    clientes.add(res);
    req.on('close', () => clientes.delete(res));
    return;
  }

  if (req.method === 'GET') {
    // El dibujo de la oficina es el mismo de la app: se sirve desde el frontend, sin copiarlo.
    const enDibujo = url.pathname.startsWith('/dibujo/');
    const base = enDibujo ? DIBUJO : PUBLICO;
    const nombre = url.pathname === '/' ? 'index.html' : enDibujo ? url.pathname.slice('/dibujo/'.length) : url.pathname.slice(1);
    const ruta = path.normalize(path.join(base, nombre));
    if (!ruta.startsWith(base + path.sep)) {
      res.writeHead(404).end();
      return;
    }
    try {
      const cont = await readFile(ruta);
      res.writeHead(200, { 'Content-Type': TIPOS[path.extname(ruta)] || 'application/octet-stream' });
      res.end(cont);
    } catch {
      res.writeHead(404).end();
    }
    return;
  }
  res.writeHead(405).end();
});

// Latido para que el navegador no corte la conexión y para retirar sesiones viejas.
setInterval(() => {
  for (const res of clientes) res.write(': latido\n\n');
  if (retirarViejos(estado, Date.now())) emitir();
}, 30000);

servidor.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`El puerto ${PUERTO} ya está en uso. ¿El monitor ya está abierto? Prueba http://${HOST}:${PUERTO}`);
  else console.error(e);
  process.exit(1);
});
servidor.listen(PUERTO, HOST, () => console.log(`Oficina de agentes en http://${HOST}:${PUERTO}`));
