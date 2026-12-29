// Completa la entidad y el puesto que tenía cada persona en sus salidas ANTIGUAS (columna "puestosSalida", 2026-12-29), a partir
// del historial de puestos y de las asignaciones de RRHH. Misma regla que al registrar una salida (padron-puestos-salida.util).
// Solo rellena las que están en nulo: nunca pisa nada ni adivina (sin un periodo que cubra la salida, se queda sin entidad).
//
//   npx ts-node scripts/completar-entidad-salidas.ts                                        -> SIMULA (no escribe nada)
//   npx ts-node scripts/completar-entidad-salidas.ts --aplicar --confirmar-bd=<nombre BD>   -> escribe
//
// Usa DATABASE_URL del .env del backend. PRODUCCIÓN: solo con autorización aparte y respaldo hecho antes.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { PeriodoEnPuesto, puestosAlSalir } from '../src/modules/personal/padron/padron-puestos-salida.util';

async function main() {
  const aplicar = process.argv.includes('--aplicar');
  const confirmar = process.argv.find((a) => a.startsWith('--confirmar-bd='))?.split('=')[1];
  const url = (process.env.DATABASE_URL ?? /DATABASE_URL=(.*)/.exec(readFileSync(join(__dirname, '..', '.env'), 'utf8'))?.[1] ?? '')
    .trim().replace(/\?schema=.*/, '');
  if (!url) throw new Error('No hay DATABASE_URL.');
  const c = new Client({ connectionString: url });
  await c.connect();
  try {
    const bd = (await c.query<{ bd: string }>('SELECT current_database() AS bd')).rows[0]?.bd;
    if (aplicar && confirmar !== bd) throw new Error(`Para aplicar agrega --confirmar-bd=${bd}`);
    const hayColumna = (await c.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'PersonaPeriodoLaboral' AND column_name = 'puestosSalida'`,
    )).rowCount;
    if (aplicar && !hayColumna) throw new Error('Falta la columna "puestosSalida": arranca primero el backend nuevo.');
    console.log(`${aplicar ? 'APLICANDO' : 'SIMULACIÓN (no se escribe nada)'} en la base ${bd}\n`);

    const salidas = (await c.query<{ id: number; companyId: number; personaId: number; fecha: string; claves: (string | null)[] }>(
      `SELECT p."id", p."companyId", p."personaId", to_char(p."fechaSalida", 'YYYY-MM-DD') AS "fecha", ARRAY[g."claveRrhh", g."cedula"] AS "claves"
         FROM "PersonaPeriodoLaboral" p JOIN "OpGuardia" g ON g."id" = p."personaId" AND g."companyId" = p."companyId"
        WHERE p."fechaSalida" IS NOT NULL ${hayColumna ? 'AND p."puestosSalida" IS NULL' : ''}
        ORDER BY p."fechaSalida"`,
    )).rows;

    const porEntidad = new Map<string, number>();
    let completables = 0;
    if (aplicar) await c.query('BEGIN');
    for (const s of salidas) {
      const claves = s.claves.filter((x): x is string => !!x);
      const historial = (await c.query<PeriodoEnPuesto>(
        `SELECT "entidad", "contrato", "puesto", to_char("desde", 'YYYY-MM-DD') AS "desde", to_char("hasta", 'YYYY-MM-DD') AS "hasta"
           FROM "PersonaPuestoHistorial" WHERE "companyId" = $1 AND ("opGuardiaId" = $2 OR "clave" = ANY($3::text[]))`,
        [s.companyId, s.personaId, claves],
      )).rows;
      let puestos = puestosAlSalir(historial, s.fecha);
      if (!puestos.length) {
        const asignaciones = (await c.query<PeriodoEnPuesto>(
          `SELECT e."nombre" AS "entidad", '' AS "contrato", '' AS "puesto",
                  to_char(a."fechaInicio", 'YYYY-MM-DD') AS "desde", to_char(a."fechaFin", 'YYYY-MM-DD') AS "hasta"
             FROM "AsignacionGuardia" a JOIN "Entidad" e ON e."id" = a."entidadId" WHERE a."companyId" = $1 AND a."cedula" = ANY($2::text[])`,
          [s.companyId, claves],
        )).rows;
        puestos = puestosAlSalir(asignaciones, s.fecha);
      }
      if (!puestos.length) continue;
      completables++;
      for (const e of new Set(puestos.map((x) => x.entidad))) porEntidad.set(e, (porEntidad.get(e) ?? 0) + 1);
      if (aplicar) await c.query('UPDATE "PersonaPeriodoLaboral" SET "puestosSalida" = $1::jsonb WHERE "id" = $2', [JSON.stringify(puestos), s.id]);
    }
    if (aplicar) await c.query('COMMIT');

    console.log(`Salidas sin entidad guardada: ${salidas.length}`);
    console.log(`Se pueden completar: ${completables}`);
    console.log(`Quedan sin dato (nada que lo sostenga): ${salidas.length - completables}`);
    for (const [e, n] of [...porEntidad].sort((a, b) => b[1] - a[1])) console.log(`  ${n}  ${e}`);
    if (!aplicar) console.log('\nSimulación: no se cambió nada. Para aplicar: --aplicar --confirmar-bd=' + bd);
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    console.error('No se aplicó nada:', (e as Error).message);
    process.exitCode = 1;
  } finally {
    await c.end();
  }
}

void main();
