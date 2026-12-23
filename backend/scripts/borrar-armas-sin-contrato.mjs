// Borra definitivamente las armas «entregadas sin puesto» que Leidy decidió eliminar (2026-12-18), con su historial.
//
//   node scripts/borrar-armas-sin-contrato.mjs            -> SIMULA: muestra la ficha de cada arma y qué se borraría (no escribe nada)
//   node scripts/borrar-armas-sin-contrato.mjs --aplicar  -> borra (todo en una transacción: o se borra todo o nada)
//
// Usa la base de DATABASE_URL del .env del backend (en local: gemeseg_cp_recarga). PRODUCCIÓN: solo con autorización aparte de Leidy y
// un respaldo hecho antes. Por seguridad, solo borra un arma si su serie está en la lista, sigue ASIGNADA y no tiene puesto.
// Orden de borrado (todas las llaves son ON DELETE CASCADE, pero se hace explícito): inspecciones -> mantenimientos -> eventos -> arma.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { Client } = require('pg');
const aplicar = process.argv.includes('--aplicar');
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const url = (process.env.DATABASE_URL ?? readFileSync(join(raiz, '.env'), 'utf8').match(/DATABASE_URL=(.*)/)[1]).trim().replace(/\?schema=.*/, '');
const SERIES = ['V066468', 'AEL839993', 'EF-20086214', 'V066432'];

const c = new Client({ connectionString: url });
await c.connect();
try {
  console.log(`${aplicar ? 'APLICANDO' : 'SIMULACIÓN (no se escribe nada)'} en ${url.replace(/\/\/[^@]*@/, '//***@')}\n`);
  const { rows: armas } = await c.query(
    `SELECT "id","companyId","serie","clase","marca","modelo","calibre","estado","puestoNombre","ciudad","notas"
       FROM "InvArma" WHERE "serie" = ANY($1) AND "estado" = 'ASIGNADA' AND "puestoId" IS NULL ORDER BY "id"`, [SERIES]);
  const faltan = SERIES.filter((s) => !armas.some((a) => a.serie === s));
  if (faltan.length) console.log(`No encontradas (ya borradas o con puesto): ${faltan.join(', ')}\n`);
  if (!armas.length) { console.log('Nada que borrar.'); process.exit(0); }

  const ids = armas.map((a) => a.id);
  const cuenta = async (tabla) => Number((await c.query(`SELECT COUNT(*)::int AS n FROM "${tabla}" WHERE "armaId" = ANY($1)`, [ids])).rows[0].n);
  for (const a of armas) {
    const { rows: ev } = await c.query(`SELECT "tipo","detalle","createdAt" FROM "InvArmaEvento" WHERE "armaId" = $1 ORDER BY "createdAt","id"`, [a.id]);
    const obs = ev.filter((e) => /sin puesto/i.test(e.detalle ?? '')).map((e) => e.detalle).pop() ?? a.notas ?? '(sin observación)';
    console.log(`FICHA  serie ${a.serie} | ${a.clase} | marca ${a.marca ?? '—'} | modelo ${a.modelo ?? '—'} | calibre ${a.calibre ?? '—'} | ubicación anotada: ${a.puestoNombre ?? '—'} (${a.ciudad ?? '—'}) | observación: ${obs} | eventos en el historial: ${ev.length}`);
  }
  const n = { inspecciones: await cuenta('InvArmaInspeccion'), mantenimientos: await cuenta('InvArmaMantenimiento'), eventos: await cuenta('InvArmaEvento') };
  console.log(`\nSe borrarían: ${armas.length} armas, ${n.eventos} eventos de historial, ${n.mantenimientos} mantenimientos y ${n.inspecciones} inspecciones.`);
  if (!aplicar) { console.log('\nSimulación terminada. Para borrar de verdad: --aplicar'); process.exit(0); }

  await c.query('BEGIN');
  try {
    await c.query(`DELETE FROM "InvArmaInspeccion" WHERE "armaId" = ANY($1)`, [ids]);
    await c.query(`DELETE FROM "InvArmaMantenimiento" WHERE "armaId" = ANY($1)`, [ids]);
    await c.query(`DELETE FROM "InvArmaEvento" WHERE "armaId" = ANY($1)`, [ids]);
    const r = await c.query(`DELETE FROM "InvArma" WHERE "id" = ANY($1)`, [ids]);
    await c.query('COMMIT');
    console.log(`\nBorradas ${r.rowCount} armas con su historial.`);
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  }
} finally {
  await c.end();
}
