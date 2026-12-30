#!/usr/bin/env node
// Orquesta la revisión con una copia de los datos. Ver LEEME.md.
//   node revisar.mjs --fase preparar --main <dir> --rama <dir> --salida <dir> [--imagen-main <img>]
//   node revisar.mjs --fase revisar  --volcado <archivo> --rama <dir> --main <dir> --salida <dir>
// «preparar» construye (no necesita datos); «revisar» usa el volcado. Sin --fase hace las dos.
// No usa carpetas montadas: todo entra a los contenedores con «docker cp».
import { randomBytes } from 'node:crypto';
import { cpSync, mkdirSync, rmSync, writeFileSync, readFileSync, lstatSync, existsSync } from 'node:fs';
import { join, resolve, dirname, basename, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { docker, psql, literal, dormir } from './lib.mjs';
import { compararDatos, contarFilas, borradosPorElUso } from './comparar-datos.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const IMG = {
  latest: 'us-central1-docker.pkg.dev/mejora-gemeseg/gemeseg-repo/mejora-gemeseg-backend:latest',
  node: 'node:20-alpine',
  postgres: 'postgres:16-alpine',
  playwright: 'mcr.microsoft.com/playwright:v1.56.1-noble',
};
const PLAYWRIGHT = '1.56.1';
const RED = 'rev-red';
const PG = 'rev-pg';
const CONTENEDORES = ['rev-build', 'rev-api', 'rev-pantallas', 'rev-main', 'rev-rama', PG];

const args = {};
for (let i = 2; i < process.argv.length; i += 2) args[process.argv[i].replace(/^--/, '')] = process.argv[i + 1];
const salida = resolve(args.salida ?? 'rev-salida');
const t0 = Date.now();
const paso = (texto) => console.log(`[${String(Math.round((Date.now() - t0) / 1000)).padStart(4)} s] ${texto}`);

function borrarContenedores() {
  for (const c of CONTENEDORES) docker(['rm', '-f', '-v', c], { permitirFallo: true });
  docker(['network', 'rm', RED], { permitirFallo: true });
}

/** Copia del código sin enlaces simbólicos (una rama no debe poder apuntar a otros archivos), módulos ni secretos. */
function preparar_fuente(origen, destino) {
  rmSync(destino, { recursive: true, force: true });
  cpSync(origen, destino, {
    recursive: true,
    filter: (f) =>
      resolve(f) === resolve(origen) ||
      (!lstatSync(f).isSymbolicLink() &&
        !/^\.env(\.|$)/.test(basename(f)) &&
        !['node_modules', '.git'].includes(basename(f)) &&
        // Solo en la raíz del proyecto: más adentro puede haber carpetas de código con esos nombres.
        !['dist', 'uploads', 'coverage'].includes(relative(origen, f))),
  });
}

/**
 * Compila sin que el código de la rama vea internet:
 *   1) dependencias con red pero con --ignore-scripts (no se ejecuta nada del repo ni de los paquetes);
 *   2) generar y compilar con --network none.
 */
function compilar(etiqueta, fuente, comando, imagenFinal) {
  docker(['rm', '-f', 'rev-build'], { permitirFallo: true });
  docker(['create', '--name', 'rev-build', '-w', '/app', IMG.node, 'sh', '-c',
    'npm ci --ignore-scripts --no-audit --no-fund --loglevel=error']);
  docker(['cp', `${fuente}/.`, 'rev-build:/app']);
  paso(`${etiqueta}: instalando dependencias (sin ejecutar scripts)`);
  docker(['start', '-a', 'rev-build'], { verSalida: true });
  if (docker(['inspect', 'rev-build', '--format', '{{.State.ExitCode}}']).salida.trim() !== '0') {
    throw new Error(`${etiqueta}: no se pudieron instalar las dependencias`);
  }
  docker(['commit', 'rev-build', 'rev-img-deps']);
  docker(['rm', '-f', 'rev-build']);
  paso(`${etiqueta}: compilando sin internet`);
  docker(['run', '--name', 'rev-build', '--network', 'none', '-w', '/app', '-e', 'NODE_OPTIONS=--max-old-space-size=4096',
    '-e', 'VITE_API_URL=/api', '-e', 'CHECKPOINT_DISABLE=1',
    // «prisma generate» intenta bajar el motor de migraciones, que aquí no se usa: basta con que la ruta exista.
    '-e', 'PRISMA_SCHEMA_ENGINE_BINARY=/bin/true', 'rev-img-deps', 'sh', '-c', comando], { verSalida: true });
  if (imagenFinal) docker(['commit', 'rev-build', imagenFinal]);
}

function imagenBackend(etiqueta, fuente, destino, base) {
  preparar_fuente(join(fuente, 'backend'), join(salida, 'fuente'));
  compilar(`servidor de ${etiqueta}`, join(salida, 'fuente'), 'npx --no-install prisma generate && npm run build', 'rev-img-compilado');
  docker(['rm', '-f', 'rev-build']);
  // Mismo sistema (Chromium, LibreOffice) que producción; el código y sus dependencias van en /rama, sin tocar
  // /app (borrarlo tardaba varios minutos). Este Dockerfile es de la revisión: no se usa el de la rama.
  const contexto = join(salida, 'contexto');
  mkdirSync(contexto, { recursive: true });
  writeFileSync(join(contexto, 'Dockerfile'), [
    `FROM ${base}`,
    'USER root',
    'RUN mkdir -p /rama/uploads/templates /rama/uploads/contracts /rama/uploads/logos && chown -R appuser:appgroup /rama/uploads',
    ...['dist', 'node_modules', 'prisma', 'prisma.config.js', 'package.json'].map((x) => `COPY --from=rev-img-compilado /app/${x} /rama/${x}`),
    'USER appuser',
    'WORKDIR /rama',
    'CMD ["node", "dist/main"]',
    '',
  ].join('\n'));
  docker(['build', '--network', 'none', '-t', destino, contexto], { verSalida: true });
}

function frontend(etiqueta, fuente, destino) {
  preparar_fuente(join(fuente, 'frontend'), join(salida, 'fuente'));
  compilar(`pantallas de ${etiqueta}`, join(salida, 'fuente'), 'npm run build');
  rmSync(destino, { recursive: true, force: true });
  docker(['cp', 'rev-build:/app/dist', destino]);
  docker(['rm', '-f', 'rev-build']);
}

function preparar() {
  const main = resolve(args.main);
  const rama = resolve(args.rama);
  mkdirSync(salida, { recursive: true });
  borrarContenedores();
  for (const img of [IMG.node, IMG.postgres, IMG.playwright]) {
    if (docker(['image', 'inspect', img], { permitirFallo: true }).codigo !== 0) {
      paso(`bajando ${img}`);
      docker(['pull', '-q', img], { verSalida: true });
    }
  }
  const base = args['imagen-main'] ?? args['imagen-base'] ?? IMG.latest;
  imagenBackend('la rama', rama, 'rev-img-rama', base);
  if (args['imagen-main']) docker(['tag', args['imagen-main'], 'rev-img-main']);
  else if (main === rama) docker(['tag', 'rev-img-rama', 'rev-img-main']);
  else imagenBackend('main', main, 'rev-img-main', base);

  frontend('la rama', rama, join(salida, 'dist-rama'));
  if (main === rama) cpSync(join(salida, 'dist-rama'), join(salida, 'dist-main'), { recursive: true });
  else frontend('main', main, join(salida, 'dist-main'));

  paso('instalando Playwright para la revisión de pantallas');
  docker(['run', '--name', 'rev-build', '-w', '/herramientas', '-e', 'PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1', IMG.playwright,
    'sh', '-c', `npm init -y >/dev/null && npm install --no-audit --no-fund --loglevel=error playwright@${PLAYWRIGHT}`], { verSalida: true });
  docker(['commit', 'rev-build', 'rev-img-herramientas']);
  docker(['rm', '-f', 'rev-build']);
  rmSync(join(salida, 'fuente'), { recursive: true, force: true });
  rmSync(join(salida, 'contexto'), { recursive: true, force: true });
  paso('preparación terminada');
}

function restaurar(base, rol, clave, volcado) {
  psql(PG, 'postgres', `CREATE ROLE ${rol} LOGIN PASSWORD ${literal(clave)};`);
  psql(PG, 'postgres', `CREATE DATABASE ${base} OWNER ${rol};`);
  psql(PG, 'postgres', `REVOKE CONNECT ON DATABASE ${base} FROM PUBLIC;`);
  const r = docker(['exec', PG, 'pg_restore', '-U', 'postgres', `--role=${rol}`, '--no-owner', '--no-privileges', '-d', base, volcado], { permitirFallo: true });
  if (r.codigo !== 0) {
    // Solo los nombres de los objetos: el resto del mensaje de Postgres puede citar filas.
    const objetos = r.error.split('\n').filter((l) => /from TOC entry/.test(l)).map((l) => l.replace(/^.*from TOC entry \d+; \d+ \d+ /, '')).slice(0, 10);
    throw new Error(`no se pudo restaurar la copia en ${base}${objetos.length ? `: ${objetos.join(' | ')}` : ''}`);
  }
}

async function arrancar(nombre, imagen, base, rol, clave, secreto) {
  docker(['run', '-d', '--name', nombre, '--network', RED, '--memory', '2g',
    '-e', `DATABASE_URL=postgresql://${rol}:${clave}@${PG}:5432/${base}`,
    '-e', `JWT_SECRET=${secreto}`, '-e', 'NODE_ENV=production', '-e', 'PORT=8080', '-e', 'REDIS_HOST=',
    '-e', 'FRONTEND_URL=http://revision.invalid', '-e', 'DATABASE_POOL_MAX=3',
    imagen, 'node', 'dist/main']);
  const sonda = "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))";
  for (let i = 0; i < 90; i++) {
    await dormir(2000);
    if (docker(['exec', nombre, 'node', '-e', sonda], { permitirFallo: true }).codigo === 0) return;
    if (docker(['inspect', nombre, '--format', '{{.State.Running}}']).salida.trim() !== 'true') break;
  }
  // Del registro del servidor solo salen códigos de error, no líneas (podrían traer datos).
  const log = docker(['logs', nombre], { permitirFallo: true });
  const codigos = [...new Set((log.salida + log.error).match(/\b(P\d{4}|42[0-9A-Z]{3}|23\d{3}|MODULE_NOT_FOUND)\b/g) ?? [])];
  throw new Error(`el servidor «${nombre.replace('rev-', '')}» no arrancó con la copia de datos${codigos.length ? ` (códigos: ${codigos.join(', ')})` : ''}`);
}

/** Un administrador de empresa (el de la empresa con más gente) y un super admin, sacados de la copia. */
function usuarios(base) {
  const campos = `u.id, u.email, u."fullName", coalesce(u.position, ''), u.role, u."companyId"`;
  const deFila = ([id, email, fullName, position, role, companyId]) => ({ id: Number(id), email, fullName, position, role, companyId: companyId ? Number(companyId) : null });
  const admin = psql(PG, base, `SELECT ${campos} FROM "User" u WHERE u.role = 'ADMIN' AND u."isActive" AND u."companyId" IS NOT NULL
    ORDER BY (SELECT count(*) FROM "User" x WHERE x."companyId" = u."companyId") DESC, u.id LIMIT 1;`);
  const superAdmin = psql(PG, base, `SELECT ${campos} FROM "User" u WHERE u.role = 'ADMIN' AND u."isActive" AND u."companyId" IS NULL ORDER BY u.id LIMIT 1;`);
  if (!admin.length) throw new Error('la copia no tiene un administrador de empresa activo');
  return [...admin, ...superAdmin].map(deFila);
}

/** Rutas sin parámetros de App.tsx (unión de main y rama). */
function rutasDePantalla(...fuentes) {
  const rutas = new Set();
  for (const f of fuentes) {
    for (const linea of readFileSync(join(f, 'frontend/src/App.tsx'), 'utf8').split('\n')) {
      // Las redirecciones de una línea no son pantallas: se revisa su destino.
      if (/element=\{<(Navigate|RedirectTo|RedirigirConParametros)\b/.test(linea)) continue;
      for (const m of linea.matchAll(/path="(\/[^"]*)"/g)) if (!/[:*]/.test(m[1])) rutas.add(m[1]);
    }
  }
  return [...rutas].sort();
}

/** Ejecuta un contenedor de comprobación y devuelve su línea de resultado. Sin ella, falla. */
function comprobacion(nombre, etiqueta, limiteMs) {
  const r = docker(['start', '-a', nombre], { permitirFallo: true, limiteMs });
  const linea = r.salida.split('\n').reverse().find((l) => l.startsWith('@@RESULTADO@@'));
  if (r.codigo !== 0 || !linea) throw new Error(`${etiqueta} no terminó (código ${r.codigo})`);
  return JSON.parse(linea.slice('@@RESULTADO@@'.length));
}

async function revisar() {
  const volcado = resolve(args.volcado ?? '');
  if (!existsSync(volcado) || lstatSync(volcado).size === 0) throw new Error('no hay volcado de datos que revisar');
  const fallos = [];
  const avisos = [];
  const sumar = (r) => {
    fallos.push(...r.fallos);
    avisos.push(...r.avisos);
  };

  borrarContenedores();
  docker(['network', 'create', '--internal', RED]);
  docker(['run', '-d', '--name', PG, '--network', RED, '-e', `POSTGRES_PASSWORD=${randomBytes(18).toString('hex')}`, IMG.postgres,
    '-c', 'fsync=off', '-c', 'full_page_writes=off']);
  for (let i = 0; ; i++) {
    await dormir(1000);
    if (docker(['exec', PG, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'], { permitirFallo: true }).codigo === 0) break;
    if (i > 60) throw new Error('el Postgres temporal no arrancó');
  }
  docker(['cp', volcado, `${PG}:/tmp/volcado.dump`]);
  const lados = { main: { base: 'copia_main', rol: 'rev_main' }, rama: { base: 'copia_cambio', rol: 'rev_cambio' } };
  for (const [nombre, l] of Object.entries(lados)) {
    l.clave = randomBytes(18).toString('hex');
    l.secreto = randomBytes(32).toString('hex');
    paso(`restaurando la copia para ${nombre === 'main' ? 'main' : 'la rama'}`);
    restaurar(l.base, l.rol, l.clave, '/tmp/volcado.dump');
  }
  docker(['exec', '-u', 'root', PG, 'rm', '-f', '/tmp/volcado.dump']);
  for (const [nombre, l] of Object.entries(lados)) {
    paso(`arrancando el servidor de ${nombre === 'main' ? 'main' : 'la rama'}`);
    await arrancar(`rev-${nombre}`, `rev-img-${nombre}`, l.base, l.rol, l.clave, l.secreto);
  }
  await dormir(10_000); // tareas de arranque que no se esperan antes de escuchar

  paso('comparando tablas, columnas, filas y contenido');
  const datos = compararDatos(PG, lados.main.base, lados.rama.base);
  sumar(datos);
  paso(`datos: ${datos.tablas} tablas revisadas`);

  // El aviso de «cambia tu contraseña» taparía las pantallas: se marca como hecho en AMBAS copias, después de la foto.
  for (const l of Object.values(lados)) {
    psql(PG, l.base, `UPDATE "UserPreference" SET value = '["hecha"]'::jsonb WHERE key LIKE 'seguridad:cambio-contrasena%';`);
  }
  const lista = usuarios(lados.main.base);
  const contar = () => ({ main: contarFilas(PG, lados.main.base), rama: contarFilas(PG, lados.rama.base) });
  const antesDeUsar = contar();

  paso('comparando las rutas GET de la API');
  docker(['create', '--name', 'rev-api', '--network', RED,
    '-e', 'BASE_MAIN=http://rev-main:8080', '-e', 'BASE_RAMA=http://rev-rama:8080',
    '-e', `SECRETO_MAIN=${lados.main.secreto}`, '-e', `SECRETO_RAMA=${lados.rama.secreto}`,
    '-e', `USUARIOS=${JSON.stringify(lista)}`, IMG.node, 'node', '/comparar-api.mjs']);
  docker(['cp', join(AQUI, 'comparar-api.mjs'), 'rev-api:/comparar-api.mjs']);
  const api = comprobacion('rev-api', 'la comparación de la API', 12 * 60_000);
  sumar(api);
  paso(`API: ${api.comparadas} rutas comparadas, ${api.sinComparar} sin respuesta correcta en main (no comparables)`);

  paso('revisando pantallas a 1530x740');
  const { createHmac } = await import('node:crypto');
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const ahora = Math.floor(Date.now() / 1000);
  const sesiones = (secreto) => lista.map((u) => {
    const cuerpo = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: u.id, email: u.email, role: u.role, companyId: u.companyId, iat: ahora, exp: ahora + 7200 })}`;
    return { token: `${cuerpo}.${createHmac('sha256', secreto).update(cuerpo).digest('base64url')}`, user: u };
  });
  const rutas = rutasDePantalla(resolve(args.main), resolve(args.rama));
  const pantallas = {
    lados: {
      main: { dist: '/dist-main', api: 'http://rev-main:8080', sesiones: sesiones(lados.main.secreto) },
      rama: { dist: '/dist-rama', api: 'http://rev-rama:8080', sesiones: sesiones(lados.rama.secreto) },
    },
    rutas,
  };
  docker(['create', '--name', 'rev-pantallas', '--network', RED, '--ipc=host', '-e', `PANTALLAS=${JSON.stringify(pantallas)}`,
    'rev-img-herramientas', 'node', '/herramientas/revisar-pantallas.mjs']);
  docker(['cp', join(AQUI, 'revisar-pantallas.mjs'), 'rev-pantallas:/herramientas/revisar-pantallas.mjs']);
  for (const lado of ['main', 'rama']) docker(['cp', join(salida, `dist-${lado}`), `rev-pantallas:/dist-${lado}`]);
  const vistas = comprobacion('rev-pantallas', 'la revisión de pantallas', 15 * 60_000);
  sumar(vistas);
  paso(`pantallas: ${vistas.revisadas} revisadas`);

  paso('comprobando si el uso de la app borró datos');
  fallos.push(...borradosPorElUso(antesDeUsar, contar()));
  return { fallos, avisos };
}

let informe;
try {
  if (!args.fase || args.fase === 'preparar') preparar();
  if (args.fase !== 'preparar') informe = await revisar();
} catch (e) {
  // Cualquier paso que no pueda correr es un rechazo.
  informe = { fallos: [`no se pudo completar la revisión: ${e.message}`], avisos: [] };
} finally {
  if (args.fase !== 'preparar') borrarContenedores();
  else docker(['rm', '-f', 'rev-build'], { permitirFallo: true });
}

if (informe) {
  console.log('\n===== Revisión con copia de datos =====');
  for (const a of informe.avisos) console.log(`AVISO  ${a}`);
  for (const f of informe.fallos) console.log(`FALLO  ${f}`);
  const ok = informe.fallos.length === 0;
  console.log(`\nresultado: ${ok ? 'APROBADA' : 'RECHAZADA'} (${informe.fallos.length} fallos, ${informe.avisos.length} avisos, ${Math.round((Date.now() - t0) / 1000)} s)`);
  mkdirSync(salida, { recursive: true });
  writeFileSync(join(salida, 'resultado'), ok ? 'OK' : 'FALLA');
  process.exitCode = ok ? 0 : 1;
}
