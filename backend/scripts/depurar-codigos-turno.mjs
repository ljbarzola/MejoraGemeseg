// Depura el catálogo de códigos de turno (decisión de Leidy, 2026-12-22): los códigos se piensan por DURACIÓN, no por cliente ni por hora exacta.
//   1) Borra los códigos con nombre de cliente (Kia Galpón, Top Motor, Ceibos Center), pasando antes lo que los usa al código genérico.
//   2) Con --duplicados: une D/8 con D8 y renombra D/10 como D10 (son el mismo código escrito con barra).
//   3) Con --quitar-por-confirmar: quita el «(por confirmar)» de los códigos cuya duración ya dice el nombre (D4, D6, D7, D8, D/10): la hora de entrada la pone el puesto.
//   4) Con --unir-custodia: une C (Custodia) en DC (Día de custodia): reemplaza sus usos y borra C (decisión de Leidy 2026-12-22).
//
//   node scripts/depurar-codigos-turno.mjs            -> SIMULA: lista qué borraría, cuántos horarios y patrones cambiaría (no escribe nada)
//   node scripts/depurar-codigos-turno.mjs --aplicar  (más --duplicados si Leidy lo confirma) -> aplica todo en UNA transacción (o todo o nada)
//
// Usa la base de DATABASE_URL del .env del backend (en local: gemeseg_cp_recarga). PRODUCCIÓN: solo con autorización aparte de Leidy y un
// respaldo hecho antes. Las llegadas ya registradas conservan el texto con el que se anotaron (son historia). Reversible: la lista de abajo
// permite recrear los códigos; los reemplazos de celdas se pueden deshacer con los conteos de la simulación guardados.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { Client } = require('pg');
const aplicar = process.argv.includes('--aplicar');
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const url = (process.env.DATABASE_URL ?? readFileSync(join(raiz, '.env'), 'utf8').match(/DATABASE_URL=(.*)/)[1]).trim().replace(/\?schema=.*/, '');

// codigo a borrar -> codigo que lo reemplaza (debe existir en la misma empresa)
const duplicados = process.argv.includes('--duplicados');
// --unir-custodia: Leidy decidió el 2026-12-22 que C (Custodia) y DC (Día de custodia) eran lo mismo: C se une en DC.
const unirCustodia = process.argv.includes('--unir-custodia');
const BORRAR = { NKG: 'N', DTM: 'D', DCC: 'D', ...(duplicados ? { 'D/8': 'D8' } : {}), ...(unirCustodia ? { C: 'DC' } : {}) };
// Códigos cuyo nombre dice «(por confirmar)» pero ya tienen duración en el nombre: se les quita ese texto.
// Solo con --quitar-por-confirmar (Leidy aún no lo decidió).
const SIN_POR_CONFIRMAR = process.argv.includes('--quitar-por-confirmar') ? ['D4', 'D6', 'D7', 'D8', 'D/10', 'D10'] : [];

const c = new Client({ connectionString: url });
await c.connect();
try {
  console.log(`${aplicar ? 'APLICANDO' : 'SIMULACIÓN (no se escribe nada)'} en ${url.replace(/\/\/[^@]*@/, '//***@')}\n`);
  const { rows: todos } = await c.query(`SELECT "id","companyId","codigo","nombre","horaInicio","horaFin" FROM "CPCodigoTurno" ORDER BY "companyId","codigo"`);
  console.log('Catálogo actual:');
  for (const t of todos) console.log(`  empresa ${t.companyId} | ${t.codigo.padEnd(10)} | ${t.nombre} | ${t.horaInicio ?? '-'}-${t.horaFin ?? '-'}`);
  console.log('');

  const plan = [];
  for (const t of todos) {
    const nuevo = BORRAR[t.codigo];
    if (!nuevo) continue;
    const destino = todos.find((x) => x.companyId === t.companyId && x.codigo === nuevo);
    const { rows: [cel] } = await c.query(
      `SELECT count(*)::int AS n, count(DISTINCT ce."horarioId")::int AS h FROM "CPHorarioCelda" ce JOIN "CPHorarioMensual" hm ON hm."id" = ce."horarioId"
        WHERE hm."companyId" = $1 AND ce."codigoTurno" = $2`, [t.companyId, t.codigo]);
    const { rows: pat } = await c.query(
      `SELECT p."id", p."tramos" FROM "CPPatronRotacion" p JOIN "CPPuestoServicio" ps ON ps."id" = p."puestoId" WHERE ps."companyId" = $1 AND p."tramos"::text LIKE $2`,
      [t.companyId, `%"${t.codigo}"%`]);
    const { rows: [lle] } = await c.query(`SELECT count(*)::int AS n FROM "CPLlegada" WHERE "companyId" = $1 AND "codigoTurno" = $2`, [t.companyId, t.codigo]);
    plan.push({ t, nuevo, destino, celdas: cel.n, horarios: cel.h, patrones: pat, llegadas: lle.n });
  }
  for (const p of plan) {
    const aviso = p.destino ? '' : `  ⚠ NO EXISTE el código «${p.nuevo}» en esa empresa: se salta (créalo primero)`;
    console.log(`BORRAR «${p.t.codigo}» (${p.t.nombre}) -> reemplazo «${p.nuevo}»: ${p.celdas} días de horario en ${p.horarios} horarios, ${p.patrones.length} patrones, ${p.llegadas} llegadas (se conservan)${aviso}`);
  }
  const renombrar = todos.filter((t) => SIN_POR_CONFIRMAR.includes(t.codigo) && /\s*\(por confirmar\)/i.test(t.nombre));
  for (const t of renombrar) console.log(`RENOMBRAR «${t.codigo}»: «${t.nombre}» -> «${t.nombre.replace(/\s*\(por confirmar\)/i, '')}»`);
  const ejecutables = plan.filter((p) => p.destino);
  if (!plan.length && !renombrar.length) { console.log('Nada que hacer.'); process.exit(0); }
  console.log(`\nResumen: ${ejecutables.length} códigos a borrar, ${ejecutables.reduce((n, p) => n + p.celdas, 0)} días de horario y ${ejecutables.reduce((n, p) => n + p.patrones.length, 0)} patrones se reemplazan, ${renombrar.length} códigos se renombran.`);
  if (!aplicar) { console.log('\nSimulación terminada. Para aplicar de verdad: --aplicar'); process.exit(0); }

  await c.query('BEGIN');
  try {
    for (const p of ejecutables) {
      await c.query(
        `UPDATE "CPHorarioCelda" ce SET "codigoTurno" = $3 FROM "CPHorarioMensual" hm
          WHERE hm."id" = ce."horarioId" AND hm."companyId" = $1 AND ce."codigoTurno" = $2`, [p.t.companyId, p.t.codigo, p.nuevo]);
      for (const pr of p.patrones) {
        const tramos = pr.tramos.map((x) => (x?.codigoTurno === p.t.codigo ? { ...x, codigoTurno: p.nuevo } : x));
        await c.query(`UPDATE "CPPatronRotacion" SET "tramos" = $2::jsonb WHERE "id" = $1`, [pr.id, JSON.stringify(tramos)]);
      }
      await c.query(`DELETE FROM "CPCodigoTurno" WHERE "id" = $1`, [p.t.id]);
    }
    for (const t of renombrar) await c.query(`UPDATE "CPCodigoTurno" SET "nombre" = $2 WHERE "id" = $1`, [t.id, t.nombre.replace(/\s*\(por confirmar\)/i, '')]);
    await c.query('COMMIT');
    console.log('\nListo.');
  } catch (err) {
    await c.query('ROLLBACK');
    throw err;
  }
} finally {
  await c.end();
}
