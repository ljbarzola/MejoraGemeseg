/* Service worker SOLO de la app del guardia (/guardia, 2026-12-07). Copia reducida del de /campo.

   Para qué: si el guardia abre /guardia sin señal, la app abre igual con lo último que vio y su cola de pendientes
   (que vive en IndexedDB del celular).

   Por qué no afecta al resto de la app:
    - Se registra solo desde GuardiaPage y con alcance «/guardia».
    - Solo responde la navegación a /guardia y los archivos con nombre único de /assets/. Todo lo demás (/api/*,
      otras páginas) pasa de largo. NUNCA guarda respuestas de /api. */

const VERSION = 'v1';
const CACHE = `guardia-${VERSION}`;
const PAGINA = '/guardia';
const ESPERA_RED_MS = 4000;
const MAX_ARCHIVOS = 150;

const esArchivoDeApp = (url) => url.origin === self.location.origin && url.pathname.startsWith('/assets/');

self.addEventListener('install', (event) => {
  event.waitUntil(precachear());
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const nombres = await caches.keys();
      await Promise.all(nombres.filter((n) => n.startsWith('guardia-') && n !== CACHE).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const peticion = event.request;
  if (peticion.method !== 'GET') return;
  const url = new URL(peticion.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api')) return;

  if (peticion.mode === 'navigate' && (url.pathname === PAGINA || url.pathname === `${PAGINA}/`)) {
    event.respondWith(paginaGuardia(event));
    return;
  }
  if (esArchivoDeApp(url)) event.respondWith(archivoPrimeroDelCache(peticion));
});

self.addEventListener('message', (event) => {
  const d = event.data;
  if (d && d.tipo === 'CACHEAR' && Array.isArray(d.urls)) event.waitUntil(guardarLista(d.urls.slice(0, 80)));
});

async function precachear() {
  try {
    const cache = await caches.open(CACHE);
    const r = await fetch(PAGINA, { cache: 'reload' });
    if (!r.ok) return;
    const copia = r.clone();
    const html = await r.text();
    await cache.put(PAGINA, copia);
    const rutas = new Set();
    const re = /(?:src|href)="(\/assets\/[^"]+)"/g;
    let m;
    while ((m = re.exec(html))) rutas.add(m[1]);
    await Promise.all(Array.from(rutas).map((ruta) => guardarArchivo(cache, ruta)));
  } catch (e) {
    /* sin red al instalar: se guardará en la próxima visita */
  }
}

async function guardarArchivo(cache, ruta) {
  try {
    if (await cache.match(ruta, { ignoreVary: true })) return;
    const r = await fetch(ruta);
    if (r.ok && r.type === 'basic') await cache.put(ruta, r);
  } catch (e) {
    /* mejor esfuerzo */
  }
}

async function guardarLista(urls) {
  const cache = await caches.open(CACHE);
  const rutas = new Set();
  for (const u of urls) {
    try {
      const url = new URL(u, self.location.origin);
      if (esArchivoDeApp(url)) rutas.add(url.pathname);
    } catch (e) {
      /* dirección inválida */
    }
  }
  await Promise.all(Array.from(rutas).map((ruta) => guardarArchivo(cache, ruta)));
  await limitar(cache);
}

/** Red primero; sin red o muy lenta, la última guardada. */
async function paginaGuardia(event) {
  const enRed = fetch(event.request).then(async (r) => {
    if (r.ok && r.type === 'basic') {
      const cache = await caches.open(CACHE);
      await cache.put(PAGINA, r.clone());
    }
    return r;
  });
  event.waitUntil(enRed.catch(() => null));
  const cache = await caches.open(CACHE);
  const guardada = await cache.match(PAGINA, { ignoreVary: true });
  if (!guardada) return enRed;
  try {
    const tope = new Promise((_, rechazar) => setTimeout(() => rechazar(new Error('tope')), ESPERA_RED_MS));
    const r = await Promise.race([enRed, tope]);
    return r.ok ? r : guardada;
  } catch (e) {
    return guardada;
  }
}

async function archivoPrimeroDelCache(peticion) {
  const cache = await caches.open(CACHE);
  const guardado = await cache.match(peticion, { ignoreVary: true });
  if (guardado) return guardado;
  const r = await fetch(peticion);
  if (r.ok && r.type === 'basic') cache.put(peticion, r.clone()).then(() => limitar(cache)).catch(() => null);
  return r;
}

async function limitar(cache) {
  const claves = await cache.keys();
  const archivos = claves.filter((c) => new URL(c.url).pathname !== PAGINA);
  const sobran = archivos.length - MAX_ARCHIVOS;
  for (let i = 0; i < sobran; i++) await cache.delete(archivos[i]);
}
