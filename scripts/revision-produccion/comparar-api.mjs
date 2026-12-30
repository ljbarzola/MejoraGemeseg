// Corre DENTRO de la red interna: llama a todas las rutas GET sin parámetros en ambos servidores.
// Solo imprime rutas y códigos; nunca cuerpos ni tokens.
import { createHmac } from 'node:crypto';

const { BASE_MAIN, BASE_RAMA, SECRETO_MAIN, SECRETO_RAMA, USUARIOS } = process.env;
const usuarios = JSON.parse(USUARIOS); // [{ etiqueta, id, email, role, companyId }]
const LIMITE_MS = 20_000;
const PAUSA_MS = 60;
const EXCLUIDAS = [/cron/i, /^\/api\/auth\/google/, /^\/docs/];
const MINIMO_RUTAS = 30; // Menos que esto significa que algo salió mal (sesión, datos o lista de rutas).

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
function firmar(u, secreto) {
  const ahora = Math.floor(Date.now() / 1000);
  const cuerpo = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: u.id, email: u.email, role: u.role, companyId: u.companyId, iat: ahora, exp: ahora + 7200 })}`;
  return `${cuerpo}.${createHmac('sha256', secreto).update(cuerpo).digest('base64url')}`;
}

async function pedir(base, ruta, token) {
  const inicio = Date.now();
  try {
    const r = await fetch(base + ruta, {
      headers: { authorization: `Bearer ${token}` },
      redirect: 'manual',
      signal: AbortSignal.timeout(LIMITE_MS),
    });
    await r.arrayBuffer();
    return { estado: r.status, ms: Date.now() - inicio };
  } catch (e) {
    return { estado: e.name === 'TimeoutError' ? 'tiempo agotado' : 'sin respuesta', ms: Date.now() - inicio };
  }
}
const bien = (r) => typeof r.estado === 'number' && r.estado >= 200 && r.estado < 300;

async function rutasDe(base) {
  const r = await fetch(`${base}/docs-json`, { signal: AbortSignal.timeout(LIMITE_MS) });
  if (!r.ok) throw new Error(`no se pudo leer la lista de rutas (${r.status})`);
  const doc = await r.json();
  return Object.entries(doc.paths)
    .filter(([ruta, ops]) => ops.get && !ruta.includes('{') && !EXCLUIDAS.some((e) => e.test(ruta)))
    .map(([ruta]) => ruta);
}

const fallos = [];
const avisos = [];
const deMain = await rutasDe(BASE_MAIN);
const deRama = await rutasDe(BASE_RAMA);
const tokens = usuarios.map((u) => ({ main: firmar(u, SECRETO_MAIN), rama: firmar(u, SECRETO_RAMA) }));
let comparadas = 0;
let sinComparar = 0;

for (const ruta of deMain.sort()) {
  // Se usa el primer usuario con el que main responde bien (administrador de empresa; si no, super admin).
  let elegido = null;
  for (let i = 0; i < tokens.length && elegido === null; i++) {
    if (bien(await pedir(BASE_MAIN, ruta, tokens[i].main))) elegido = i;
    await new Promise((ok) => setTimeout(ok, PAUSA_MS));
  }
  if (elegido === null) {
    sinComparar++;
    continue;
  }
  comparadas++;
  let r = await pedir(BASE_RAMA, ruta, tokens[elegido].rama);
  if (!bien(r)) r = await pedir(BASE_RAMA, ruta, tokens[elegido].rama); // un tropiezo aislado no rechaza
  if (!bien(r)) fallos.push(`GET ${ruta}: en main responde bien y en la rama «${r.estado}»`);
}
for (const ruta of deRama.filter((x) => !deMain.includes(x))) {
  const r = await pedir(BASE_RAMA, ruta, tokens[0].rama);
  if (!bien(r)) avisos.push(`ruta nueva sin comparación posible: GET ${ruta} responde «${r.estado}»`);
}
if (comparadas < MINIMO_RUTAS) fallos.push(`solo se pudieron comparar ${comparadas} rutas (mínimo ${MINIMO_RUTAS})`);

console.log('@@RESULTADO@@' + JSON.stringify({ fallos, avisos, comparadas, sinComparar }));
