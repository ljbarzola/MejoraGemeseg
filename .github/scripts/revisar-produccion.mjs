#!/usr/bin/env node
// Revisión rápida de producción después de publicar: ¿responde el servidor, carga la app y sigue pidiendo sesión?
// No usa cuentas ni datos: solo mira códigos de respuesta (los registros de GitHub de este repo son públicos).
// Uso: node revisar-produccion.mjs [url]
const base = (process.argv[2] || process.env.BASE_URL || 'https://app.gemeseg.com').replace(/\/$/, '');
const intentos = Number(process.env.INTENTOS) || 6;

const pedir = (ruta) => fetch(base + ruta, { redirect: 'follow', signal: AbortSignal.timeout(30000) });

async function revisar() {
  const fallas = [];
  const salud = await pedir('/health');
  if (salud.status !== 200) fallas.push(`el servidor responde ${salud.status}`);
  const inicio = await pedir('/');
  const html = await inicio.text();
  const js = html.match(/\/assets\/[^"']+\.js/)?.[0];
  if (inicio.status !== 200 || !js) fallas.push('la página de inicio no carga');
  else {
    const archivo = await pedir(js);
    // Hosting devuelve index.html (200) si el archivo no existe: por eso se mira también el tipo.
    if (archivo.status !== 200 || !/javascript/.test(archivo.headers.get('content-type') ?? '')) fallas.push('no carga el código de la app');
  }
  const privada = await pedir('/api/admin/mejora-continua');
  if (privada.status !== 401) fallas.push(`una ruta privada responde ${privada.status} sin sesión (debe ser 401)`);
  return fallas;
}

for (let i = 1; i <= intentos; i++) {
  let fallas;
  try {
    fallas = await revisar();
  } catch (err) {
    fallas = [`sin respuesta (${err?.name ?? 'error'})`];
  }
  if (fallas.length === 0) {
    console.log('Producción responde bien.');
    process.exit(0);
  }
  console.log(`Intento ${i}: ${fallas.join('; ')}`);
  if (i < intentos) await new Promise((r) => setTimeout(r, Number(process.env.PAUSA_MS) || 15000));
}
process.exit(1);
