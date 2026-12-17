/**
 * Carga del plan de cuentas de una empresa emisora (Gemeseg) desde un archivo CSV o Excel.
 *
 *   node node_modules/ts-node/dist/bin.js --transpile-only scripts/cargar-plan-cuentas.ts --csv <ruta> [opciones]
 *
 *   --csv <ruta>            Archivo con el plan (obligatorio; NO va en el repositorio).
 *   --emisor <id>           Id de la empresa emisora (ContabEmisor). Por defecto se busca la que se llama «Gemeseg».
 *   --empresa <id>          Limita la búsqueda a una cuenta (companyId) si hay varias.
 *   --aplicar --confirmar-bd <nombre>   Escribe de verdad. Sin --aplicar solo SIMULA (transacción de solo lectura).
 *
 * Reglas:
 *  - SOLO CREA cuentas. No borra, no edita, no desactiva: si una cuenta ya existe (mismo código en esa empresa) queda como está,
 *    aunque el archivo diga otro nombre (se informa cuántas difieren, nada más).
 *  - Idempotente: una segunda corrida da 0 cuentas nuevas.
 *  - Usa las mismas reglas de la importación de la pantalla (padre existe y es grupo, mismo tipo, código válido). Una fila con error
 *    se omite y se informa; si hay errores, con --aplicar no se escribe nada hasta revisarlos (usa --ignorar-errores para cargar el resto).
 *  - Todo en UNA transacción: o entra todo o no entra nada. Queda un lote «IMPORTAR» en el historial, así que el botón «Deshacer»
 *    de la pantalla de Plan de cuentas puede revertir la carga completa si todavía es el último cambio.
 *  - Crea las tablas del plan (aditivo, `IF NOT EXISTS`) solo con --aplicar y solo si la app desplegada aún no las creó al arrancar.
 *  - La conexión sale de DATABASE_URL (o de backend/.env). Nunca se imprime la clave.
 */
import * as fs from 'fs';
import * as path from 'path';
import { Pool, PoolClient } from 'pg';
import { planDeCarga } from '../src/modules/contabilidad/plan-cuentas-carga.util';
import { PLAN_CUENTAS_DDL } from '../src/modules/contabilidad/plan-cuentas.schema';
import type { CuentaExistente } from '../src/modules/contabilidad/plan-cuentas.util';

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(n);
const opt = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const APLICAR = flag('--aplicar');
const CSV = opt('--csv') ?? '';
if (!CSV || !fs.existsSync(CSV)) {
  console.error('Falta --csv <ruta del archivo con el plan de cuentas> (o la ruta no existe).');
  process.exit(1);
}

function urlBase(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const env = fs.readFileSync(path.join(__dirname, '..', '.env'), 'utf8').replace(/^﻿/, '');
  const m = /^DATABASE_URL=(.+)$/m.exec(env);
  if (!m) throw new Error('Falta DATABASE_URL');
  return m[1].trim().replace(/^["']|["']$/g, '');
}
const enmascarar = (s: string) => s.replace(/:\/\/[^@]*@/, '://***@');
const existeTabla = async (cli: PoolClient, t: string) => (await cli.query('select to_regclass($1) as r', [`public."${t}"`])).rows[0].r != null;

(async () => {
  const url = urlBase();
  const pool = new Pool({ connectionString: url, max: 1 });
  const cli: PoolClient = await pool.connect();
  let codigoSalida = 0;
  try {
    const dbActual = (await cli.query('select current_database() as db')).rows[0].db as string;
    console.log(`Base: ${dbActual}  (${enmascarar(url)})`);
    console.log(`Modo: ${APLICAR ? 'APLICAR' : 'SIMULACIÓN (no escribe nada)'}`);
    if (APLICAR && opt('--confirmar-bd') !== dbActual) {
      console.error(`Para aplicar hay que escribir --confirmar-bd ${dbActual} (así se evita escribir en la base equivocada).`);
      process.exit(2);
    }
    if (!(await existeTabla(cli, 'ContabEmisor'))) throw new Error('Esta base no tiene Contabilidad todavía (no existe ContabEmisor). Despliega primero y deja arrancar la aplicación.');

    // Empresa emisora
    const emisorOpt = opt('--emisor');
    const empresaOpt = opt('--empresa');
    const candidatos: { id: number; companyId: number; nombre: string; activo: boolean }[] = (
      await cli.query(
        `select id, "companyId", nombre, activo from "ContabEmisor"
          where ($1::int is null or id = $1) and ($2::int is null or "companyId" = $2) and ($1::int is not null or nombre ilike '%gemeseg%')
          order by id`,
        [emisorOpt ? +emisorOpt : null, empresaOpt ? +empresaOpt : null],
      )
    ).rows;
    if (candidatos.length !== 1) {
      console.error(candidatos.length ? 'Hay varias empresas posibles; elige una con --emisor <id>:' : 'No se encontró la empresa emisora «Gemeseg». Indica --emisor <id>. Las que existen:');
      const todos = candidatos.length ? candidatos : (await cli.query('select id, "companyId", nombre, activo from "ContabEmisor" order by id')).rows;
      for (const e of todos) console.error(`  id ${e.id} · cuenta ${e.companyId} · ${e.nombre}${e.activo ? '' : ' (inactiva)'}`);
      process.exit(3);
    }
    const emisor = candidatos[0];
    console.log(`Empresa: «${emisor.nombre}» (emisor ${emisor.id}, cuenta ${emisor.companyId})`);

    // Lo que ya hay
    const hayTabla = await existeTabla(cli, 'ContabCuenta');
    const existentes: CuentaExistente[] = hayTabla
      ? (await cli.query(`select id, codigo, nombre, tipo, "padreId", "esGrupo", activa, clase from "ContabCuenta" where "emisorId" = $1`, [emisor.id])).rows
      : [];
    console.log(`Cuentas que ya tiene esa empresa: ${existentes.length}${hayTabla ? '' : ' (la tabla del plan aún no existe)'}`);

    const plan = await planDeCarga(fs.readFileSync(CSV), existentes);
    console.log(`Filas del archivo: ${plan.filas}`);
    console.log(`Cuentas nuevas a crear: ${plan.altas.length}`);
    console.log(`Ya existían iguales: ${plan.iguales}`);
    console.log(`Ya existían y difieren (NO se tocan): ${plan.distintas.length}`);
    for (const d of plan.distintas.slice(0, 15)) console.log(`  · ${d.codigo}: ${d.diferencias.map((x) => `${x.campo} «${x.antes}» → «${x.despues}»`).join('; ')}`);
    console.log(`Filas con error (se omiten): ${plan.errores.length}`);
    for (const e of plan.errores.slice(0, 30)) console.log(`  · fila ${e.fila} ${e.codigo}: ${e.mensaje}`);
    const porTipo: Record<string, number> = {};
    for (const a of plan.altas) porTipo[a.tipo] = (porTipo[a.tipo] ?? 0) + 1;
    if (plan.altas.length) console.log(`Nuevas por tipo: ${Object.entries(porTipo).map(([t, n]) => `${t} ${n}`).join(', ')}; de grupo ${plan.altas.filter((a) => a.esGrupo).length}`);

    if (!APLICAR) {
      console.log('\nSimulación terminada: no se escribió nada. Para cargar de verdad añade --aplicar --confirmar-bd ' + dbActual);
      return;
    }
    if (plan.errores.length && !flag('--ignorar-errores')) {
      console.error('\nHay filas con error: no se escribió nada. Corrige el archivo o añade --ignorar-errores para cargar solo las filas válidas.');
      codigoSalida = 4;
      return;
    }
    if (!plan.altas.length) {
      console.log('\nNada que crear: el plan ya está cargado.');
      return;
    }

    await cli.query('BEGIN');
    try {
      if (!hayTabla) for (const sql of PLAN_CUENTAS_DDL) await cli.query(sql);
      await cli.query('select id from "ContabEmisor" where id = $1 for update', [emisor.id]);
      // Se vuelve a leer ya con el bloqueo: si alguien creó cuentas mientras tanto, no se duplica nada.
      const ahora: CuentaExistente[] = (await cli.query(`select id, codigo, nombre, tipo, "padreId", "esGrupo", activa, clase from "ContabCuenta" where "emisorId" = $1`, [emisor.id])).rows;
      const plan2 = await planDeCarga(fs.readFileSync(CSV), ahora);
      const idDe = new Map(ahora.map((c) => [c.codigo, c.id]));
      const antes: { id: number; antes: null }[] = [];
      for (const a of plan2.altas) {
        const padreId = a.padre ? idDe.get(a.padre) ?? null : null;
        const r = await cli.query(
          `insert into "ContabCuenta" ("companyId", "emisorId", "codigo", "nombre", "tipo", "nivel", "padreId", "esGrupo", "activa", "clase", "createdBy")
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, null) returning id`,
          [emisor.companyId, emisor.id, a.codigo, a.nombre, a.tipo, a.nivel, padreId, a.esGrupo, a.activa, a.clase],
        );
        idDe.set(a.codigo, r.rows[0].id);
        antes.push({ id: r.rows[0].id, antes: null });
      }
      if (antes.length) {
        await cli.query(
          `insert into "ContabCuentaCambio" ("companyId", "emisorId", "accion", "resumen", "cambios", "createdBy") values ($1, $2, 'IMPORTAR', $3, $4::jsonb, null)`,
          [emisor.companyId, emisor.id, `Carga inicial del plan de cuentas: ${antes.length} nuevas`, JSON.stringify(antes)],
        );
      }
      await cli.query('COMMIT');
      console.log(`\nListo: ${plan2.altas.length} cuentas creadas en «${emisor.nombre}».`);
    } catch (err) {
      await cli.query('ROLLBACK');
      throw err;
    }
  } finally {
    cli.release();
    await pool.end();
    if (codigoSalida) process.exitCode = codigoSalida;
  }
})().catch((e) => {
  console.error('Error:', (e as Error).message);
  process.exit(1);
});
