/**
 * Pone al día las oportunidades que ya tenían una cotización ENVIADA unida antes del 2026-12-28: servicios (si
 * no tenían ninguno) y etapa «Cotizada» (solo si estaban abiertas y antes de ella), con la fecha del envío
 * (la del enlace; si no hubo enlace, la de la cotización). Los borradores no pasan a «Cotizada».
 * Además: cotización aceptada → «Aceptada»; rechazada(s) sin ninguna otra viva → «Perdida» (solo abiertas; no
 * reabre). Con --vinculos=<archivo.json> liga cotizaciones sin oportunidad a su cliente del Directorio
 * ("CotQuoteCliente") y aplica los cambios de nombre listados. El archivo tiene datos personales: va fuera del
 * repositorio. Antes de escribir copia las tablas en "_respaldo_<tabla>_AAAAMMDD". No avisa a nadie, no crea
 * contratos ni facturas y no modifica ninguna cotización.
 * El historial de cotizaciones de la ficha NO necesita datos nuevos: la app lo lee de las cotizaciones.
 *
 *   node scripts/ajustar-cotizadas.mjs      (compilar antes; solo SIMULA, en transacción de solo lectura)
 *   ... --aplicar --confirmar-bd=<nombre_bd>                       (escribe)
 *   ... --detalle                                                  (lista cada oportunidad por id)
 *
 * Usa DATABASE_URL (variable de entorno o backend/.env). Las reglas son las de la app
 * (cotizacion-avance.util.ts, desde dist/). No imprime datos de clientes.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import pg from 'pg';

const require = createRequire(import.meta.url);
const reglas = require('../dist/modules/ventas/cotizacion-avance.util.js');

const args = process.argv.slice(2);
const aplicar = args.includes('--aplicar');
const rutaVinculos = args.find((a) => a.startsWith('--vinculos='))?.slice('--vinculos='.length);
const vinculos = rutaVinculos ? JSON.parse(readFileSync(rutaVinculos, 'utf8')).vinculos : [];
const confirmar = args.find((a) => a.startsWith('--confirmar-bd='))?.split('=')[1];

function urlBase() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  const m = readFileSync(new URL('../.env', import.meta.url), 'utf8').match(/^DATABASE_URL=(.*)$/m);
  if (!m) throw new Error('Falta DATABASE_URL');
  return m[1].trim().replace(/^"|"$/g, '');
}

const db = new pg.Client({ connectionString: urlBase() });
await db.connect();
// Las columnas son «timestamp sin zona» en UTC: leerlas como texto evita que se corran con la zona de la PC.
pg.types.setTypeParser(1114, (v) => v);
pg.types.setTypeParser(1082, (v) => v);
try {
  const q = async (sql, p) => (await db.query(sql, p)).rows;
  const bd = (await q('SELECT current_database() AS n'))[0].n;
  if (aplicar && confirmar !== bd) throw new Error(`Para escribir hay que añadir --confirmar-bd=${bd}`);
  await db.query(aplicar ? 'BEGIN' : 'BEGIN TRANSACTION READ ONLY');
  const hayTablaVinculos = (await q(`SELECT to_regclass('"CotQuoteCliente"') IS NOT NULL AS si`))[0].si;
  if (aplicar) {
    if (!hayTablaVinculos) throw new Error('Falta la tabla "CotQuoteCliente": despliega (arranca) la versión nueva primero.');
    // La primera copia del día es la que vale: volver a correr no la pisa.
    const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil' }).format(new Date()).replaceAll('-', '');
    for (const t of ['CotQuote', 'CotQuoteOportunidad', 'CotEnlace', 'CotQuoteShare', 'SalesClient', 'SalesOpportunity']) {
      await q(`CREATE TABLE IF NOT EXISTS "_respaldo_${t}_${dia}" AS SELECT * FROM "${t}"`);
    }
  }

  const filas = await q(
    `SELECT u."opportunityId" AS opp, u."unidaPor", c."id" AS quote, c."quoteNumber", c."quoteDate",
            c."createdAt", c."ownerId", c."items", c."companyId", c."status",
            (SELECT MIN(e."creadoEn") FROM "CotEnlace" e WHERE e."quoteId" = c."id") AS "enviadaEn"
     FROM "CotQuoteOportunidad" u JOIN "CotQuote" c ON c."id" = u."quoteId"
     ORDER BY COALESCE((SELECT MIN(e."creadoEn") FROM "CotEnlace" e WHERE e."quoteId" = c."id"), c."createdAt"), c."id"`,
  );
  const porOpp = new Map();
  const conBorrador = new Set();
  const estadosDe = new Map();
  for (const f of filas) {
    estadosDe.set(f.opp, [...(estadosDe.get(f.opp) ?? []), f.status]);
    if (!Array.isArray(f.items) || f.items.length === 0) continue;
    if (!reglas.cotizacionEnviada(f.status, f.enviadaEn !== null)) {
      conBorrador.add(f.opp);
      continue;
    }
    porOpp.set(f.opp, [...(porOpp.get(f.opp) ?? []), f]);
  }

  const etapas = await q('SELECT "companyId", "key", "label", "order", "isFinal" FROM "SalesClientStage"');
  const servicios = await q('SELECT "id", "companyId", "name" FROM "SalesService" WHERE "isActive"');
  const productos = await q('SELECT "companyId", "code", "subcategory", "name" FROM "CotProduct"');

  const cuenta = {
    cotizaciones: (await q('SELECT COUNT(*)::int AS n FROM "CotQuote"'))[0].n,
    unidas: (await q('SELECT COUNT(*)::int AS n FROM "CotQuoteOportunidad"'))[0].n,
    enviadas: (await q(
      'SELECT COUNT(DISTINCT e."quoteId")::int AS n FROM "CotEnlace" e JOIN "CotQuoteOportunidad" u ON u."quoteId" = e."quoteId"',
    ))[0].n,
    conCotizacionEnviada: porOpp.size,
    soloSinEnviar: [...conBorrador].filter((id) => !porOpp.has(id)).length,
    estados: Object.fromEntries(
      (await q(
        'SELECT c."status", COUNT(*)::int AS n FROM "CotQuoteOportunidad" u JOIN "CotQuote" c ON c."id" = u."quoteId" GROUP BY 1 ORDER BY 1',
      )).map((r) => [r.status, r.n]),
    ),
    cotizadas: 0,
    aceptadas: 0,
    perdidas: 0,
    desde: {},
    sinServicios: 0,
    conServiciosNuevos: 0,
    servicios: {},
    googleAds: 0,
  };
  const detalle = [];

  for (const [oppId, cots] of porOpp) {
    const [o] = await q(
      `SELECT o."id", o."companyId", o."salesClientId", o."status", o."closedAt", o."quotedAt", o."leadId",
              o."receivedAt", o."createdBy", o."renewsAgreementId",
              (SELECT COUNT(*)::int FROM "SalesOpportunityService" s WHERE s."opportunityId" = o."id") AS serv,
              (SELECT MAX(h."createdAt") FROM "SalesOpportunityStageChange" h WHERE h."opportunityId" = o."id") AS ultimo
       FROM "SalesOpportunity" o WHERE o."id" = $1`,
      [oppId],
    );
    if (!o) continue;
    const primera = cots[0];
    const deEmpresa = etapas.filter((e) => e.companyId === o.companyId);

    let ids = [];
    if (o.serv === 0) {
      cuenta.sinServicios++;
      const catalogoProductos = productos.filter((p) => p.companyId === o.companyId);
      const lineas = cots.flatMap((c) => reglas.lineasCotizadas(c.items, catalogoProductos));
      ids = reglas.idsDeServicios(
        reglas.serviciosDeLineas(lineas),
        servicios.filter((s) => s.companyId === o.companyId),
      );
      if (ids.length) cuenta.conServiciosNuevos++;
      for (const id of ids) {
        const n = servicios.find((s) => s.id === id).name;
        cuenta.servicios[n] = (cuenta.servicios[n] ?? 0) + 1;
        if (aplicar) {
          await q('INSERT INTO "SalesOpportunityService" ("opportunityId", "serviceId") VALUES ($1, $2) ON CONFLICT DO NOTHING', [o.id, id]);
        }
      }
    }

    let cierre = o.closedAt === null ? reglas.cierrePorCotizaciones(estadosDe.get(oppId)) : null;
    if (cierre === reglas.ETAPA_ACEPTADA && o.renewsAgreementId !== null) cierre = null;
    if (cierre && !deEmpresa.some((e) => e.key === cierre)) cierre = null;
    let motivo = null;
    if (cierre === reglas.ETAPA_PERDIDA) {
      [motivo] = await q(
        'SELECT "id", "label" FROM "SalesReason" WHERE "companyId" = $1 AND "isNoInfo" AND "isActive" LIMIT 1',
        [o.companyId],
      );
      if (!motivo) cierre = null;
    }
    const destino = cierre ?? (reglas.debePasarACotizada(deEmpresa, o.status, o.closedAt !== null) ? reglas.ETAPA_COTIZADA : null);
    const avanza = destino !== null;
    // La cotización que explica el cambio (la aceptada o rechazada, o la primera enviada).
    const causa = cierre
      ? cots.find((c) => c.status === (cierre === reglas.ETAPA_ACEPTADA ? 'aceptada' : 'rechazada'))
      : primera;
    if (avanza) {
      cuenta[destino === reglas.ETAPA_COTIZADA ? 'cotizadas' : destino === reglas.ETAPA_ACEPTADA ? 'aceptadas' : 'perdidas']++;
      const antes = deEmpresa.find((e) => e.key === o.status)?.label ?? '(sin etapa)';
      cuenta.desde[antes] = (cuenta.desde[antes] ?? 0) + 1;
      if (o.leadId && destino !== reglas.ETAPA_PERDIDA) {
        const [l] = await q(
          `SELECT 1 FROM "SalesLead" WHERE "id" = $1 AND COALESCE("extra"->>'gclid', '') <> ''
             AND "createdAt" > NOW() - INTERVAL '90 days'
             AND NOT EXISTS (SELECT 1 FROM "SalesConversionEvent" e WHERE e."opportunityId" = $2 AND e."kind" = 'CUALIFICADO')`,
          [o.leadId, o.id],
        );
        if (l) cuenta.googleAds++;
      }
      if (aplicar) {
        // Fecha del cambio: la del primer envío, sin quedar antes de la llegada ni del último cambio.
        const [{ cuando }] = await q(
          `SELECT GREATEST($1::timestamp, $2::timestamp, COALESCE($3::timestamp, $1::timestamp)) + INTERVAL '1 second' AS cuando`,
          [causa.enviadaEn ?? causa.createdAt, o.receivedAt, o.ultimo],
        );
        const quien = causa.unidaPor ?? causa.ownerId;
        const nota = `Automático: cotización ${causa.quoteNumber}${cierre ? ` ${causa.status}` : ''}`;
        // updatedAt no se toca: de él depende cuál es la oportunidad que refleja el cliente.
        // La fecha del cierre no se guarda en la cotización: se usa la del envío (o creación).
        const outcome = cierre === reglas.ETAPA_ACEPTADA ? 'GANADA' : cierre ? 'PERDIDA' : null;
        await q(
          `UPDATE "SalesOpportunity" SET "status" = $2, "quotedAt" = COALESCE("quotedAt", $3::date),
             "outcome" = COALESCE($4, "outcome"), "closedAt" = COALESCE($5::timestamp, "closedAt") WHERE "id" = $1`,
          [o.id, destino, causa.quoteDate, outcome, cierre ? cuando : null],
        );
        if (cierre === reglas.ETAPA_PERDIDA) {
          await q(
            `INSERT INTO "SalesReasonEntry"
               ("companyId", "kind", "reasonId", "reasonLabel", "comment", "opportunityId", "salesClientId", "detail", "createdBy", "createdAt")
             VALUES ($1, 'OPP_PERDIDA', $2, $3, $4, $5, $6, $7, $8, $9)`,
            [o.companyId, motivo.id, motivo.label, `Cotización ${causa.quoteNumber} rechazada`, o.id, o.salesClientId,
              JSON.stringify({ desde: o.status, hacia: destino }), quien, cuando],
          );
        }
        // La oportunidad principal del cliente (misma regla que elegirPrincipal) también mueve su ficha.
        const [principal] = await q(
          `SELECT "id", "status", "closedAt" FROM "SalesOpportunity" WHERE "salesClientId" = $1
           ORDER BY ("closedAt" IS NULL) DESC, COALESCE("closedAt", "updatedAt") DESC, "id" DESC LIMIT 1`,
          [o.salesClientId],
        );
        let legacy = null;
        // Si al cerrarse deja de ser la principal, el cliente refleja la que pasa a serlo.
        await q(
          `UPDATE "SalesClient" SET "status" = $2${principal.closedAt ? ', "nextActionText" = NULL, "nextActionDate" = NULL' : ''}
           WHERE "id" = $1`,
          [o.salesClientId, principal.status],
        );
        if (principal.id === o.id) {
          [{ id: legacy }] = await q(
            `INSERT INTO "SalesClientStageChange" ("salesClientId", "fromStatus", "toStatus", "notes", "changedBy", "companyId", "createdAt")
             VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING "id"`,
            [o.salesClientId, o.status, destino, nota, quien, o.companyId, cuando],
          );
        }
        // legacyChangeId evita que el relleno de arranque copie el cambio del cliente una segunda vez.
        await q(
          `INSERT INTO "SalesOpportunityStageChange"
             ("opportunityId", "salesClientId", "companyId", "fromStatus", "toStatus", "notes", "changedBy", "createdAt", "legacyChangeId")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [o.id, o.salesClientId, o.companyId, o.status, destino, nota, quien, cuando, legacy],
        );
      }
    }
    if (avanza || ids.length) {
      detalle.push({
        oportunidad: o.id,
        etapa: avanza ? `${o.status} -> ${destino}` : `${o.status} (igual)`,
        cotizacion: (causa ?? primera).quoteNumber,
        fecha: String((causa ?? primera).enviadaEn ?? (causa ?? primera).createdAt).slice(0, 10),
        servicios: ids.map((id) => servicios.find((s) => s.id === id).name).join(' + '),
      });
    }
  }

  if (rutaVinculos) {
    const v = { enArchivo: vinculos.length, ligar: 0, yaLigadas: 0, noCoinciden: 0, renombrar: 0 };
    const renombrados = new Set();
    for (const l of vinculos) {
      // Comprobaciones: la cotización y el cliente siguen siendo los que se revisaron.
      const [c] = await q('SELECT "id", "companyId", "quoteNumber" FROM "CotQuote" WHERE "id" = $1', [l.quoteId]);
      const [s] = await q('SELECT "companyId", "name" FROM "SalesClient" WHERE "id" = $1', [l.clientId]);
      const nombreOk = s && (s.name === l.nombreActual || s.name === l.nombreNuevo);
      if (!c || !s || c.quoteNumber !== l.quoteNumber || c.companyId !== s.companyId || !nombreOk) {
        v.noCoinciden++;
        continue;
      }
      const [ya] = await q(
        `SELECT 1 FROM "CotQuoteOportunidad" WHERE "quoteId" = $1${hayTablaVinculos ? ' UNION ALL SELECT 1 FROM "CotQuoteCliente" WHERE "quoteId" = $1' : ''}`,
        [l.quoteId],
      );
      if (ya) v.yaLigadas++;
      else {
        v.ligar++;
        if (aplicar) {
          await q('INSERT INTO "CotQuoteCliente" ("quoteId", "companyId", "salesClientId") VALUES ($1, $2, $3) ON CONFLICT ("quoteId") DO NOTHING', [l.quoteId, c.companyId, l.clientId]);
        }
      }
      if (l.nombreNuevo && s.name === l.nombreActual && !renombrados.has(l.clientId)) {
        renombrados.add(l.clientId);
        v.renombrar++;
        if (aplicar) await q('UPDATE "SalesClient" SET "name" = $2 WHERE "id" = $1', [l.clientId, l.nombreNuevo]);
      }
    }
    cuenta.vinculos = v;
  }

  await db.query(aplicar ? 'COMMIT' : 'ROLLBACK');
  console.log(aplicar ? `APLICADO en ${bd}` : `SIMULACIÓN en ${bd} (no se escribió nada)`);
  console.log(JSON.stringify(cuenta, null, 2));
  if (args.includes('--detalle')) console.table(detalle.sort((a, b) => b.oportunidad - a.oportunidad));
} catch (e) {
  await db.query('ROLLBACK').catch(() => {});
  throw e;
} finally {
  await db.end();
}
