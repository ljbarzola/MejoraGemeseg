import { diaEcuador } from '../../../common/utils/viaje-fechas.util';
import { r2 } from '../../../common/utils/serie-mensual.util';
import type { IndicadorDef } from '../evolucion.types';
import { COLOR, aMapa, sinJit } from './util';

type Fila = { mes: string; valor: number };

// Mismas definiciones que el Resumen de Contabilidad (facturacion.service.ts): lo facturado de un mes son las
// facturas EMITIDAS por su fecha de emisión menos las notas de crédito del mes; lo cobrado son los abonos del mes
// (la retención que hace el cliente no cuenta como dinero cobrado).
export const INDICADORES_CONTABILIDAD: IndicadorDef[] = [
  {
    modulo: 'contabilidad', seccion: 'CONTABILIDAD', clave: 'facturado-cobrado', titulo: 'Facturado y cobrado por mes',
    ayuda: 'Facturas emitidas (menos notas de crédito) y abonos recibidos en cada mes.',
    unidad: 'usd', tipo: 'linea', valor: 'flujo', vacio: 'cero', ruta: '/contabilidad',
    principal: { orden: 1, serieResumen: 'facturado' },
    series: [
      { clave: 'facturado', nombre: 'Facturado', color: COLOR.azul },
      { clave: 'cobrado', nombre: 'Cobrado', color: COLOR.verde },
    ],
    async calcular(ctx) {
      const { prisma, companyId, desde, hasta } = ctx;
      const facturado = await prisma.$queryRaw<Fila[]>`
        SELECT to_char(COALESCE(f."fechaEmision", (f."createdAt" AT TIME ZONE 'America/Guayaquil')::date), 'YYYY-MM') AS "mes", SUM(f."total")::float8 AS "valor"
        FROM "ContabFactura" f
        WHERE f."companyId" = ${companyId} AND f."estado" = 'EMITIDA'
          AND COALESCE(f."fechaEmision", (f."createdAt" AT TIME ZONE 'America/Guayaquil')::date) BETWEEN ${desde}::date AND ${hasta}::date
        GROUP BY 1`;
      const creditos = await prisma.$queryRaw<Fila[]>`
        SELECT to_char(n."fecha", 'YYYY-MM') AS "mes", SUM(n."total")::float8 AS "valor"
        FROM "ContabNotaCredito" n JOIN "ContabFactura" f ON f."id" = n."facturaId"
        WHERE n."companyId" = ${companyId} AND f."estado" = 'EMITIDA' AND n."fecha" BETWEEN ${desde}::date AND ${hasta}::date
        GROUP BY 1`;
      const cobrado = await prisma.$queryRaw<Fila[]>`
        SELECT to_char(c."fecha", 'YYYY-MM') AS "mes", SUM(c."monto")::float8 AS "valor"
        FROM "ContabCobro" c JOIN "ContabFactura" f ON f."id" = c."facturaId"
        WHERE c."companyId" = ${companyId} AND f."estado" = 'EMITIDA' AND c."forma" <> 'RETENCION' AND c."fecha" BETWEEN ${desde}::date AND ${hasta}::date
        GROUP BY 1`;
      const fac = aMapa(facturado);
      for (const c of creditos) fac.set(c.mes, (fac.get(c.mes) ?? 0) - Number(c.valor));
      for (const [m, v] of fac) fac.set(m, r2(v));
      return { facturado: fac, cobrado: aMapa(cobrado.map((c) => ({ mes: c.mes, valor: r2(Number(c.valor)) }))) };
    },
  },
  {
    modulo: 'contabilidad', seccion: 'CONTABILIDAD', clave: 'cartera', titulo: 'Cartera al cierre de cada mes',
    ayuda: 'Lo que los clientes debían al último día de cada mes y, de eso, lo ya vencido. El mes en curso es de hoy.',
    unidad: 'usd', tipo: 'linea', valor: 'stock', vacio: 'cero', ruta: '/contabilidad', congelar: true,
    principal: { orden: 2, serieResumen: 'porCobrar' },
    series: [
      { clave: 'porCobrar', nombre: 'Por cobrar', color: COLOR.ambar },
      { clave: 'vencida', nombre: 'Vencida', color: COLOR.rojo },
    ],
    async calcular(ctx) {
      const { prisma, companyId, desde, hasta } = ctx;
      const hoy = diaEcuador(new Date());
      // Saldo de cada factura emitida al último día del mes (o a hoy, si el mes aún no termina): total menos cobros
      // (todos, retenciones incluidas, como el saldo del listado) y notas de crédito hasta esa fecha.
      const filas = await sinJit(prisma, (db) => db.$queryRaw<{ mes: string; porCobrar: number; vencida: number }[]>`
        WITH m AS (
          SELECT to_char(d, 'YYYY-MM') AS "mes", LEAST((d + interval '1 month - 1 day')::date, ${hoy}::date) AS "corte"
          FROM generate_series(${desde}::date, ${hasta}::date, interval '1 month') d
        )
        SELECT m."mes", COALESCE(SUM(x."saldo"), 0)::float8 AS "porCobrar",
               COALESCE(SUM(CASE WHEN x."fechaVencimiento" < m."corte" THEN x."saldo" ELSE 0 END), 0)::float8 AS "vencida"
        FROM m
        LEFT JOIN LATERAL (
          SELECT f."fechaVencimiento",
            f."total" - COALESCE((SELECT SUM(c."monto") FROM "ContabCobro" c WHERE c."facturaId" = f."id" AND c."fecha" <= m."corte"), 0)
                      - COALESCE((SELECT SUM(n."total") FROM "ContabNotaCredito" n WHERE n."facturaId" = f."id" AND n."fecha" <= m."corte"), 0) AS "saldo"
          FROM "ContabFactura" f
          WHERE f."companyId" = ${companyId} AND f."estado" = 'EMITIDA'
            AND COALESCE(f."fechaEmision", (f."createdAt" AT TIME ZONE 'America/Guayaquil')::date) <= m."corte"
        ) x ON x."saldo" > 0.005
        GROUP BY m."mes"`);
      return {
        porCobrar: aMapa(filas.map((f) => ({ mes: f.mes, valor: r2(f.porCobrar) }))),
        vencida: aMapa(filas.map((f) => ({ mes: f.mes, valor: r2(f.vencida) }))),
      };
    },
  },
  {
    modulo: 'contabilidad', seccion: 'CONTABILIDAD', clave: 'gastos', titulo: 'Gastos por mes',
    ayuda: 'Comprobantes de gasto no anulados, por su fecha de emisión.',
    unidad: 'usd', tipo: 'barras', valor: 'flujo', vacio: 'cero', ruta: '/contabilidad/gastos',
    series: [{ clave: 'gastos', nombre: 'Gastos', color: COLOR.morado }],
    async calcular(ctx) {
      const { prisma, companyId, desde, hasta } = ctx;
      const filas = await prisma.$queryRaw<Fila[]>`
        SELECT to_char(g."fechaEmision", 'YYYY-MM') AS "mes", SUM(g."total")::float8 AS "valor"
        FROM "ContabGasto" g
        WHERE g."companyId" = ${companyId} AND g."estado" <> 'ANULADO' AND g."fechaEmision" BETWEEN ${desde}::date AND ${hasta}::date
        GROUP BY 1`;
      return { gastos: aMapa(filas.map((f) => ({ mes: f.mes, valor: r2(Number(f.valor)) }))) };
    },
  },
];
