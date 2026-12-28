/**
 * Pone en cada puesto el supervisor que dice la columna «SUPERVISOR» del Excel de Contratación Pública. Esa columna ya está
 * cargada por orden (CPContratoEconomia.supervisor, ver cargar-cp-economista.ts); aquí se pasa a los puestos fijos que usa
 * Operaciones → Supervisión (CPSupervisorPuesto).
 *
 *   node scripts/asignar-supervisores-cp.mjs [--empresa=1] [--informe=ruta.md] [--alias=NOMBRE_EXCEL=idFicha ...]
 *   ... --aplicar --confirmar-bd=<nombre_bd>      (sin --aplicar solo SIMULA, en una transacción de solo lectura)
 *
 * Reglas:
 *  - Un puesto tiene 1 o 2 supervisores, iguales (sin titular ni suplente). «A - B» pone a los dos.
 *  - Un nombre del Excel empata solo si es una palabra del nombre de UN solo supervisor activo del padrón. Lo que no empata no
 *    se adivina ni se enlaza: queda en el puesto como texto («VICTOR (sin enlazar)», tabla CPSupervisorPuestoTexto) hasta que
 *    alguien elija a la persona en la app. El informe lista los guardias que llevan ese nombre.
 *  - `--alias=NOMBRE_EXCEL=idFicha` (se puede repetir) enlaza un nombre del Excel con cualquier persona activa del personal de
 *    seguridad (supervisor o guardia).
 *  - Solo puestos de contratos ACTIVOS que no han terminado. No cambia ni quita asignaciones que ya existan.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const MAX = 2;
const args = process.argv.slice(2);
const opcion = (n, def) => args.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? def;
const aplicar = args.includes('--aplicar');
const empresa = Number(opcion('empresa', '1'));
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();
const alias = new Map(
  args.filter((a) => a.startsWith('--alias=')).map((a) => {
    const corte = a.lastIndexOf('=');
    const nombre = norm(a.slice('--alias='.length, corte));
    const id = Number(a.slice(corte + 1));
    if (!nombre || !Number.isInteger(id) || id <= 0) throw new Error(`Alias mal escrito: ${a} (se espera --alias=NOMBRE=idFicha)`);
    return [nombre, id];
  }),
);

function urlBase() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const env = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env'), 'utf8');
  const m = /^\uFEFF?DATABASE_URL=(.+)$/m.exec(env);
  if (!m) throw new Error('Falta DATABASE_URL');
  return m[1].trim().replace(/^"|"$/g, '');
}

const db = new pg.Client({ connectionString: urlBase() });
await db.connect();
try {
  const bd = (await db.query('SELECT current_database() AS n')).rows[0].n;
  if (aplicar && opcion('confirmar-bd') !== bd) throw new Error(`Para escribir hay que añadir --confirmar-bd=${bd}`);
  await db.query(aplicar ? 'BEGIN' : 'BEGIN TRANSACTION READ ONLY');

  const q = async (sql, p) => (await db.query(sql, p)).rows;
  const personas = await q(
    `SELECT "id", "nombre", "cargo", COALESCE("cargo" ILIKE 'supervisor%', false) AS "esSupervisor" FROM "OpGuardia"
      WHERE "companyId" = $1 AND "activo" = true AND "areaOrg" = 'SEGURIDAD' ORDER BY "nombre"`,
    [empresa],
  );
  const porId = new Map(personas.map((s) => [s.id, s]));
  const supervisores = personas.filter((s) => s.esSupervisor);
  for (const [nombre, id] of alias) {
    if (!porId.has(id)) throw new Error(`El alias ${nombre}=${id} no corresponde a una persona activa del personal de seguridad de la empresa ${empresa}.`);
  }
  const puestos = await q(
    `SELECT ps."id", ps."nombre" AS puesto, ct."numero", e."nombre" AS entidad, x."supervisor",
            ((NOW() AT TIME ZONE 'America/Guayaquil')::date BETWEEN ct."fechaInicio" AND ct."fechaFin") AS vigente
       FROM "CPPuestoServicio" ps
       JOIN "CPContrato" ct ON ct."id" = ps."contratoId"
       JOIN "CPEntidadPublica" e ON e."id" = ct."entidadId"
       LEFT JOIN "CPContratoEconomia" x ON x."contratoId" = ct."id"
      WHERE ps."companyId" = $1 AND ct."estado" = 'ACTIVO' AND e."archivada" = false
        AND ct."fechaFin" >= (NOW() AT TIME ZONE 'America/Guayaquil')::date
      ORDER BY e."nombre", ct."numero", ps."nombre"`,
    [empresa],
  );
  const actuales = await q(`SELECT "puestoId", "opGuardiaId" FROM "CPSupervisorPuesto" WHERE "companyId" = $1`, [empresa]);

  const hayTabla = !!(await q(`SELECT to_regclass('"CPSupervisorPuestoTexto"') AS t`))[0].t;
  const textosActuales = hayTabla ? await q(`SELECT "puestoId", "nombre" FROM "CPSupervisorPuestoTexto" WHERE "companyId" = $1`, [empresa]) : [];

  const palabras = (s) => norm(s.nombre).split(' ');
  const buscar = (nombre) => {
    const k = norm(nombre);
    if (alias.has(k)) return porId.get(alias.get(k));
    const c = supervisores.filter((s) => palabras(s).includes(k));
    return c.length === 1 ? c[0] : null;
  };

  const nuevas = [];
  const sinDato = [];
  const sinEmpatar = new Map(); // nombre del Excel → puestos
  const sinCupo = [];
  const textos = []; // lo que se deja escrito en el puesto
  let yaEstaban = 0;
  for (const p of puestos) {
    const partes = norm(p.supervisor).split(/\s*[-/,]\s*/).filter(Boolean);
    if (!partes.length) { sinDato.push(p); continue; }
    const enPuesto = new Set(actuales.filter((a) => a.puestoId === p.id).map((a) => a.opGuardiaId));
    // Si alguien ya eligió en la app a una persona que el Excel no nombra, no se vuelve a poner el texto.
    const reconocidas = new Set(partes.map((x) => buscar(x)?.id).filter(Boolean));
    const elegidoAMano = [...enPuesto].some((id) => !reconocidas.has(id));
    for (const parte of partes) {
      const s = buscar(parte);
      if (!s) {
        if (!sinEmpatar.has(parte)) sinEmpatar.set(parte, []);
        sinEmpatar.get(parte).push(p);
        const yaEscrito = textosActuales.some((t) => t.puestoId === p.id && t.nombre === parte);
        if (!yaEscrito && !elegidoAMano) textos.push({ p, nombre: parte });
        continue;
      }
      if (enPuesto.has(s.id)) { yaEstaban++; continue; }
      if (enPuesto.size >= MAX) { sinCupo.push({ p, s }); continue; }
      enPuesto.add(s.id);
      nuevas.push({ p, s });
    }
  }

  if (aplicar) {
    // La regla vieja de «un solo titular» impediría guardar el segundo supervisor (el servidor nuevo también la quita).
    await db.query('DROP INDEX IF EXISTS "CPSupervisorPuesto_un_titular_key"');
    for (const { p, s } of nuevas) {
      await db.query(
        `INSERT INTO "CPSupervisorPuesto" ("companyId", "puestoId", "opGuardiaId") VALUES ($1, $2, $3) ON CONFLICT ("puestoId", "opGuardiaId") DO NOTHING`,
        [empresa, p.id, s.id],
      );
    }
    await db.query(`CREATE TABLE IF NOT EXISTS "CPSupervisorPuestoTexto" ("companyId" INTEGER NOT NULL, "puestoId" INTEGER NOT NULL, "nombre" TEXT NOT NULL, CONSTRAINT "CPSupervisorPuestoTexto_pkey" PRIMARY KEY ("puestoId", "nombre"))`);
    for (const { p, nombre } of textos) {
      await db.query(`INSERT INTO "CPSupervisorPuestoTexto" ("companyId", "puestoId", "nombre") VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [empresa, p.id, nombre]);
    }
  }
  await db.query('COMMIT');

  const vig = (l) => l.filter((p) => p.vigente).length;
  const unicos = (l) => [...new Map(l.map((p) => [p.id, p])).values()];
  const conNuevo = unicos(nuevas.map((n) => n.p));
  const como = (s) => `${s.nombre} [ficha ${s.id}, ${s.esSupervisor ? 'supervisor' : (s.cargo || 'guardia').toLowerCase()}]`;
  const posibles = (nombre) => {
    const c = personas.filter((s) => palabras(s).includes(nombre));
    return c.length ? `${c.slice(0, 8).map(como).join('; ')}${c.length > 8 ? ` y ${c.length - 8} más` : ''}` : 'Nadie con ese nombre';
  };
  const lineas = [
    `# Supervisores por puesto según el Excel de Contratación Pública (${aplicar ? 'APLICADO' : 'simulación, no se cambió nada'})`,
    '',
    `Base: ${bd}. Supervisores activos en el padrón: ${supervisores.length} (${supervisores.map((s) => `${s.nombre} [ficha ${s.id}]`).join('; ')}).`,
    '',
    `- Puestos revisados (contratos activos sin terminar): ${puestos.length}, de ellos vigentes hoy: ${vig(puestos)}.`,
    `- Puestos que reciben supervisor: ${conNuevo.length} (vigentes hoy: ${vig(conNuevo)}); asignaciones nuevas: ${nuevas.length}.`,
    `- Puestos cuya orden no trae supervisor en el Excel: ${sinDato.length} (vigentes hoy: ${vig(sinDato)}).`,
    `- Asignaciones que ya existían y no se tocan: ${yaEstaban}.`,
    `- No se añaden porque el puesto ya tiene dos: ${sinCupo.length}.`,
    `- Nombres del Excel sin enlazar: ${sinEmpatar.size}.`,
    `- Textos «sin enlazar» que quedan en los puestos: ${textos.length} (en ${unicos(textos.map((t) => t.p)).length} puestos).`,
    ...(alias.size ? [`- Enlaces indicados a mano: ${[...alias].map(([n, id]) => `${n} = ${como(porId.get(id))}`).join('; ')}.`] : []),
    '',
    '## Asignaciones',
    '',
    '| Entidad | Orden | Puesto | Excel dice | Supervisor que se pone |',
    '|---|---|---|---|---|',
    ...nuevas.map((n) => `| ${n.p.entidad} | ${n.p.numero} | ${n.p.puesto} | ${n.p.supervisor} | ${n.s.nombre} |`),
    '',
    '## Nombres sin enlazar (quedan como texto en el puesto, sin elegir persona)',
    '',
    'Para enlazar uno, volver a correr con `--alias=NOMBRE=ficha`.',
    '',
    '| Nombre en el Excel | Puestos | Vigentes hoy | Posibles en el personal de seguridad | Entidades |',
    '|---|---|---|---|---|',
    ...[...sinEmpatar].sort((a, b) => b[1].length - a[1].length).map(([n, l]) => `| ${n} | ${l.length} | ${vig(l)} | ${posibles(n)} | ${[...new Set(l.map((p) => p.entidad))].join('; ')} |`),
    '',
    '## Puestos sin supervisor en el Excel',
    '',
    ...(sinDato.length ? sinDato.map((p) => `- ${p.entidad} · ${p.numero} · ${p.puesto}`) : ['Ninguno.']),
    '',
  ];
  const informe = opcion('informe');
  if (informe) fs.writeFileSync(informe, lineas.join('\n'), 'utf8');
  console.log(lineas.slice(2, lineas.indexOf('## Asignaciones')).join('\n'));
  if (!informe) console.log(lineas.slice(lineas.indexOf('## Asignaciones')).join('\n'));
} catch (e) {
  await db.query('ROLLBACK').catch(() => undefined);
  throw e;
} finally {
  await db.end();
}
