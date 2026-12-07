/* Service worker SOLO de la pantalla del celular del custodio (/campo, 2026-11-24).

   Para qué: si el custodio vuelve a abrir /campo sin señal (túnel, zona sin cobertura), el navegador mostraría su
   página de «sin conexión» y la cola de lo pendiente (que sí sobrevive en el celular) quedaría fuera de alcance.
   Con este archivo la pantalla abre igual y trabaja con lo último que vio.

   Por qué no afecta al resto de la app:
    - Se registra solo desde CampoPage y con alcance «/campo» (ninguna otra ruta queda bajo su control).
    - Aunque otra pestaña lo cargara, solo responde (a) la navegación a /campo y (b) los archivos con nombre único
      de /assets/. TODO lo demás (/api/*, cualquier otra navegación, el index.html de la app) pasa de largo sin
      que este archivo lo toque: el resto de la app siempre pide su index.html nuevo a la red.
    - Nunca guarda respuestas de /api/*, con UNA excepción (2026-12-02): los ARCHIVOS de «Procedimientos»
      (GET .../custodias/campo/procedimientos/<id>/archivo?v=<versión>), para poder leerlos sin señal. Cada versión
      de un documento tiene su propia dirección (?v=), así que lo guardado nunca queda viejo, y la pantalla le avisa
      al worker qué documentos siguen vigentes para que borre el resto (archivados, reemplazados). La lista de
      documentos NO se guarda aquí: va en localStorage. Lo que el custodio ve de su viaje sale de la memoria del celular
      (localStorage) y de la cola de IndexedDB, no de este caché. */

const VERSION = 'v3';
const CACHE = `campo-${VERSION}`;
/** Archivos de «Procedimientos». Su nombre NO empieza por «campo-»: al subir VERSION no se borran los documentos ya guardados. */
const CACHE_DOCS = 'procedimientos-campo-v1';
const PAGINA = '/campo';
/** Con red lenta, tras estos milisegundos se abre lo guardado en vez de seguir esperando. */
const ESPERA_RED_MS = 4000;
/** Tope de archivos guardados (los más viejos se borran): cada publicación nueva trae archivos nuevos. */
const MAX_ARCHIVOS = 150;

const esArchivoDeApp = (url) => url.origin === self.location.origin && url.pathname.startsWith('/assets/');
/** La API puede estar en otro dominio (Cloud Run): aquí solo cuenta la ruta del archivo de un documento. */
const esArchivoProcedimiento = (url) => /\/custodias\/campo\/procedimientos\/\d+\/archivo$/.test(url.pathname);

self.addEventListener('install', (event) => {
  event.waitUntil(precachear());
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Los cachés de versiones anteriores se borran.
      const nombres = await caches.keys();
      await Promise.all(nombres.filter((n) => n.startsWith('campo-') && n !== CACHE).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const peticion = event.request;
  if (peticion.method !== 'GET') return;
  const url = new URL(peticion.url);

  if (esArchivoProcedimiento(url)) {
    event.respondWith(documentoPrimeroDelCache(peticion, url));
    return;
  }
  if (url.origin !== self.location.origin) return;

  if (peticion.mode === 'navigate' && (url.pathname === PAGINA || url.pathname === `${PAGINA}/`)) {
    event.respondWith(paginaCampo(event));
    return;
  }
  if (esArchivoDeApp(url)) {
    event.respondWith(archivoPrimeroDelCache(peticion));
  }
  // Cualquier otra cosa (/api/*, otras páginas…): sin respondWith, el navegador la pide a la red como siempre.
});

self.addEventListener('message', (event) => {
  const d = event.data;
  if (!d) return;
  if (d.tipo === 'CACHEAR' && Array.isArray(d.urls)) {
    event.waitUntil(guardarLista(d.urls.slice(0, 80)));
  } else if (d.tipo === 'PROCEDIMIENTOS' && Array.isArray(d.mantener)) {
    event.waitUntil(podarDocumentos(d.mantener.filter((u) => typeof u === 'string').slice(0, 200)));
  }
});

/** Guarda /campo y los archivos que su página nombra. Si algo falla, la instalación no se cae. */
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
      /* dirección inválida: se ignora */
    }
  }
  await Promise.all(Array.from(rutas).map((ruta) => guardarArchivo(cache, ruta)));
  await limitar(cache);
}

/** Red primero (para tener siempre la versión nueva); sin red o muy lenta, la última guardada. */
async function paginaCampo(event) {
  const enRed = fetch(event.request).then(async (r) => {
    if (r.ok && r.type === 'basic') {
      const cache = await caches.open(CACHE);
      await cache.put(PAGINA, r.clone());
    }
    return r;
  });
  // Aunque se responda con lo guardado, la descarga sigue y deja lista la versión nueva.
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

/** Los archivos de /assets/ tienen el contenido en su nombre: lo guardado nunca queda viejo. */
async function archivoPrimeroDelCache(peticion) {
  const cache = await caches.open(CACHE);
  const guardado = await cache.match(peticion, { ignoreVary: true });
  if (guardado) return guardado;
  const r = await fetch(peticion);
  if (r.ok && r.type === 'basic') {
    cache.put(peticion, r.clone()).then(() => limitar(cache)).catch(() => null);
  }
  return r;
}

async function limitar(cache) {
  const claves = await cache.keys();
  const archivos = claves.filter((c) => new URL(c.url).pathname !== PAGINA);
  const sobran = archivos.length - MAX_ARCHIVOS;
  for (let i = 0; i < sobran; i++) await cache.delete(archivos[i]);
}

/** Un documento ya guardado se sirve de aquí (nunca queda viejo: la dirección lleva la versión); si no, de la red y se guarda. */
async function documentoPrimeroDelCache(peticion, url) {
  const cache = await caches.open(CACHE_DOCS);
  // La llave es solo la dirección: el token del celular y de la persona no forman parte de lo guardado.
  const llave = new Request(url.href);
  const guardado = await cache.match(llave, { ignoreVary: true });
  if (guardado) return guardado;
  const r = await fetch(peticion);
  if (r.ok && r.status === 200 && (r.type === 'basic' || r.type === 'cors')) {
    try {
      await cache.put(llave, r.clone());
    } catch (e) {
      /* sin espacio: se muestra igual, solo que no quedará para verlo sin señal */
    }
  }
  return r;
}

/** Borra los documentos guardados que ya no están vigentes (archivados, ocultados o de una versión anterior). */
async function podarDocumentos(vigentes) {
  const cache = await caches.open(CACHE_DOCS);
  const permitidas = new Set(vigentes);
  const claves = await cache.keys();
  await Promise.all(claves.filter((c) => !permitidas.has(c.url)).map((c) => cache.delete(c)));
}

/** Al tocar el aviso «Toca marcar»: se cierra y se lleva al custodio a /campo (a la pestaña abierta, o se abre una). No guarda nada en caché. */
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const campo = ventanas.find((c) => new URL(c.url).pathname.replace(/\/$/, '') === PAGINA);
      if (campo) { await campo.focus(); return; }
      await self.clients.openWindow(PAGINA);
    })(),
  );
});
