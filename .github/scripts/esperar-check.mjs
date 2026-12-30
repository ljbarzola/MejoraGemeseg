#!/usr/bin/env node
// Espera a que termine un check de Cloud Build sobre un commit.
// Uso: node esperar-check.mjs <sha> <comienzo del nombre> <minutos>
// Entorno: GH_TOKEN, REPO. Sale con 0 solo si el check terminó en «success». Sin check a tiempo = fallo (cerrado).
// Solo valen los checks de la app google-cloud-build: otro con el mismo nombre no cuenta.
const [sha, nombre, minutos] = process.argv.slice(2);
const { GH_TOKEN, REPO, GITHUB_API_URL } = process.env;
if (!sha || !nombre || !(Number(minutos) > 0) || !GH_TOKEN || !REPO) {
  console.log('Uso: esperar-check.mjs <sha> <nombre> <minutos> (con GH_TOKEN y REPO)');
  process.exit(2);
}
const url = `${GITHUB_API_URL || 'https://api.github.com'}/repos/${REPO}/commits/${sha}/check-runs?per_page=100`;
const pausa = Number(process.env.PAUSA_MS) || 20000;
const fin = Date.now() + Number(minutos) * 60000;
let ultimo = '';
while (Date.now() < fin) {
  try {
    const res = await fetch(url, {
      headers: { authorization: `Bearer ${GH_TOKEN}`, accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(20000),
    });
    if (res.ok) {
      const { check_runs = [] } = await res.json();
      // El más reciente manda: un build repetido a mano reemplaza al anterior.
      const check = check_runs
        .filter((c) => c.app?.slug === 'google-cloud-build' && c.name.startsWith(nombre))
        .sort((a, b) => b.id - a.id)[0];
      const estado = check ? `${check.status} ${check.conclusion ?? ''}` : 'todavía no aparece';
      if (estado !== ultimo) console.log(`${nombre}: ${(ultimo = estado)}`);
      if (check?.status === 'completed') process.exit(check.conclusion === 'success' ? 0 : 1);
    } else {
      console.log(`GitHub respondió ${res.status}`);
    }
  } catch (err) {
    console.log(`Sin respuesta de GitHub (${err?.name ?? 'error'})`);
  }
  await new Promise((r) => setTimeout(r, pausa));
}
console.log(`${nombre}: no terminó en ${minutos} minutos`);
process.exit(1);
