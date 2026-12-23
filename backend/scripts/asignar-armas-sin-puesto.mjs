// Deja cada arma «entregada sin puesto» en un puesto (2026-12-17). Una entrega siempre es a un puesto o a una persona.
//
//   node scripts/asignar-armas-sin-puesto.mjs            -> SIMULA: solo muestra qué haría (no escribe nada)
//   node scripts/asignar-armas-sin-puesto.mjs --aplicar  -> escribe y deja una línea en el historial de cada arma
//
// Usa la base de DATABASE_URL del .env del backend (en local: gemeseg_cp_recarga). Producción solo con autorización de Leidy.
// Reglas:
//   a) El nombre anotado coincide con un puesto existente  -> va a ese puesto.
//   b) Se sabe el contrato pero no el puesto               -> va a un puesto de ese contrato y el historial dice «puesto por confirmar».
//      (La app no permite puestos con 0 guardias, así que no se crea un puesto «GENERAL»: se usa uno existente del contrato.)
//   c) No se sabe ni el contrato                           -> no se toca; queda en «Por confirmar» para que Operaciones decida.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const { Client } = require('pg');
const aplicar = process.argv.includes('--aplicar');
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const url = (process.env.DATABASE_URL ?? readFileSync(join(raiz, '.env'), 'utf8').match(/DATABASE_URL=(.*)/)[1]).trim().replace(/\?schema=.*/, '');

const norm = (t) => (t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

// Reglas por nombre anotado (a) o por entidad del contrato (b). `puestoLike`: texto que debe tener el puesto elegido (si no hay, el primero).
const REGLAS_NOMBRE = [
  { cuando: /^CEIBOS TORRE/, entidadLike: 'CEIBOS CENTER', puestoLike: 'CEIBOS CENTER', confirmar: false },
  { cuando: /^MATERNIDAD DEL GUASMO/, entidadLike: 'MATILDE HIDALGO', confirmar: true },
  { cuando: /^KIA GALPON/, entidadLike: 'KIA', puestoLike: 'GALPON', confirmar: true },
];
// Por la orden que aparece en la nota del arma (b). Con `puestoLike` se prefiere un puesto que se llame parecido a lo anotado.
const REGLAS_ORDEN = [{ numero: 'CE-20250002958693', preferir: /ORION/ }, { numero: 'CE-20250002958927' }, { numero: 'CE-20260003074025' }];

const c = new Client({ connectionString: url });
await c.connect();
try {
  console.log(`${aplicar ? 'APLICANDO' : 'SIMULACIÓN (no se escribe nada)'} en ${url.replace(/\/\/[^@]*@/, '//***@')}\n`);
  const { rows: armas } = await c.query(`
    SELECT a."id", a."serie", a."clase", a."puestoNombre", a."ciudad", a."companyId",
      (SELECT e."detalle" FROM "InvArmaEvento" e WHERE e."armaId" = a."id" AND e."tipo" = 'EDICION' AND e."detalle" ILIKE '%sin puesto%'
        ORDER BY e."createdAt" DESC, e."id" DESC LIMIT 1) AS "obs"
    FROM "InvArma" a
    WHERE a."estado" = 'ASIGNADA' AND a."puestoId" IS NULL
    ORDER BY a."id"`);
  const { rows: puestos } = await c.query(`
    SELECT p."id", p."nombre", p."contratoId", p."companyId", k."numero", e."nombre" AS "entidad"
    FROM "CPPuestoServicio" p JOIN "CPContrato" k ON k."id" = p."contratoId" LEFT JOIN "CPEntidadPublica" e ON e."id" = k."entidadId"
    ORDER BY p."id"`);
  const porNombre = new Map();
  for (const p of puestos) porNombre.set(`${p.companyId}|${norm(p.nombre)}`, p);

  const resultado = { a: [], b: [], c: [] };
  for (const arma of armas) {
    const propios = puestos.filter((p) => p.companyId === arma.companyId);
    const nombre = norm(arma.puestoNombre);
    // Si el nombre ya coincide con un puesto, la app ya lo cuenta como asignado: no se toca.
    if (porNombre.has(`${arma.companyId}|${nombre}`)) continue;
    let destino = null;
    let caso = 'c';
    const rn = REGLAS_NOMBRE.find((r) => r.cuando.test(nombre));
    if (rn) {
      const delContrato = propios.filter((p) => norm(p.entidad).includes(rn.entidadLike));
      destino = (rn.puestoLike && delContrato.find((p) => norm(p.nombre).includes(rn.puestoLike))) || delContrato[0] || null;
      caso = destino ? (rn.confirmar ? 'b' : 'a') : 'c';
    } else {
      const numero = (arma.obs ?? '').match(/\borden\s+([A-Za-z0-9-]+)/i)?.[1]?.toUpperCase();
      const ro = REGLAS_ORDEN.find((r) => r.numero === numero);
      if (ro) {
        const delContrato = propios.filter((p) => p.numero.toUpperCase() === ro.numero);
        destino = (ro.preferir && delContrato.find((p) => ro.preferir.test(norm(p.nombre)))) || delContrato[0] || null;
        caso = destino ? 'b' : 'c';
      }
    }
    resultado[caso].push({ arma, destino });
  }

  const linea = ({ arma, destino }) =>
    `  #${arma.id} ${arma.serie} (${arma.clase}) «${arma.puestoNombre}»${arma.ciudad ? ` · ${arma.ciudad}` : ''}` +
    (destino ? `  ->  «${destino.nombre}» (contrato ${destino.numero})` : '');
  console.log(`a) Coincide con un puesto (${resultado.a.length}):`); resultado.a.forEach((x) => console.log(linea(x)));
  console.log(`\nb) Contrato conocido, puesto por confirmar (${resultado.b.length}):`); resultado.b.forEach((x) => console.log(linea(x)));
  console.log(`\nc) Sin contrato conocido: no se toca (${resultado.c.length}):`); resultado.c.forEach((x) => console.log(linea(x)));

  if (!aplicar) { console.log('\nNada se escribió. Para aplicar: node scripts/asignar-armas-sin-puesto.mjs --aplicar'); process.exit(0); }
  await c.query('BEGIN');
  for (const caso of ['a', 'b']) {
    for (const { arma, destino } of resultado[caso]) {
      const detalle = caso === 'a'
        ? `Asignada al puesto ${destino.nombre}: el nombre anotado («${arma.puestoNombre}») coincide con ese puesto.`
        : `Asignada al puesto ${destino.nombre} (puesto por confirmar): se sabe el contrato ${destino.numero} pero no el puesto exacto; estaba anotada como «${arma.puestoNombre}».`;
      await c.query(`UPDATE "InvArma" SET "puestoId" = $1, "puestoNombre" = $2, "updatedAt" = now() WHERE "id" = $3`, [destino.id, destino.nombre, arma.id]);
      await c.query(
        `INSERT INTO "InvArmaEvento" ("armaId", "tipo", "detalle", "puestoNombre", "porNombre") VALUES ($1, 'ASIGNACION', $2, $3, 'Ajuste de datos')`,
        [arma.id, detalle, destino.nombre],
      );
    }
  }
  await c.query('COMMIT');
  console.log(`\nListo: ${resultado.a.length + resultado.b.length} armas asignadas; ${resultado.c.length} quedan por confirmar.`);
} catch (e) {
  await c.query('ROLLBACK').catch(() => {});
  console.error('Falló y no se guardó nada:', e.message);
  process.exitCode = 1;
} finally {
  await c.end();
}
