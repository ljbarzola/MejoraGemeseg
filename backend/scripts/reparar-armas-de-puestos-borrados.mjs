// Devuelve al rastrillo las armas que quedaron «ASIGNADAS» a un puesto que ya no existe (se borró el puesto sin devolverlas).
// Revisión de Operaciones 2026-12-22: antes, eliminar un puesto no devolvía sus armas. Ya se devuelven solas; este script limpia lo viejo.
//
//   node scripts/reparar-armas-de-puestos-borrados.mjs            -> SIMULA (no escribe nada)
//   node scripts/reparar-armas-de-puestos-borrados.mjs --aplicar  -> las devuelve al rastrillo y anota el evento en su historial
//
// Usa DATABASE_URL del .env del backend (local: gemeseg_cp_recarga). PRODUCCIÓN: solo con autorización aparte de Leidy y respaldo
// hecho antes. Al 2026-12-22 se contó en producción (solo lectura): 0 armas en esa situación, así que ahí no habría nada que hacer.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { Client } = require('pg');
const aplicar = process.argv.includes('--aplicar');
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const url = (process.env.DATABASE_URL ?? readFileSync(join(raiz, '.env'), 'utf8').match(/DATABASE_URL=(.*)/)[1]).trim().replace(/\?schema=.*/, '');

const c = new Client({ connectionString: url });
await c.connect();
try {
  console.log(`${aplicar ? 'APLICANDO' : 'SIMULACIÓN (no se escribe nada)'} en ${url.replace(/\/\/[^@]*@/, '//***@')}\n`);
  const { rows: armas } = await c.query(
    `SELECT a."id", a."serie", a."clase", a."puestoId", a."puestoNombre", a."guardiaNombre"
       FROM "InvArma" a
      WHERE a."estado" = 'ASIGNADA' AND a."puestoId" IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM "CPPuestoServicio" p WHERE p."id" = a."puestoId" AND p."companyId" = a."companyId")
      ORDER BY a."id"`);
  if (!armas.length) { console.log('Ninguna arma asignada a un puesto que ya no existe. Nada que hacer.'); process.exit(0); }
  for (const a of armas) console.log(`  serie ${a.serie} (${a.clase}) estaba en «${a.puestoNombre ?? 'puesto ' + a.puestoId}» con ${a.guardiaNombre ?? 'nadie'}`);
  console.log(`\n${armas.length} arma(s) volverían al rastrillo.`);
  if (!aplicar) { console.log('Simulación: no se cambió nada. Para aplicar, agrega --aplicar.'); process.exit(0); }
  await c.query('BEGIN');
  for (const a of armas) {
    await c.query(
      `UPDATE "InvArma" SET "estado" = 'DISPONIBLE', "puestoId" = NULL, "puestoNombre" = NULL, "guardiaCedula" = NULL, "guardiaNombre" = NULL, "asignadaAt" = NULL, "updatedAt" = NOW() WHERE "id" = $1`,
      [a.id]);
    await c.query(
      `INSERT INTO "InvArmaEvento" ("armaId", "tipo", "detalle", "puestoNombre", "guardiaNombre", "porNombre") VALUES ($1, 'DEVOLUCION', $2, $3, $4, 'Reparación automática')`,
      [a.id, 'El puesto ya no existía: el arma vuelve al rastrillo.', a.puestoNombre, a.guardiaNombre]);
  }
  await c.query('COMMIT');
  console.log('Listo: devueltas al rastrillo.');
} catch (e) {
  await c.query('ROLLBACK').catch(() => {});
  console.error('No se aplicó nada:', e.message);
  process.exitCode = 1;
} finally {
  await c.end();
}
