import { diaEcuador } from '../../../common/utils/viaje-fechas.util';
import { r2 } from '../../../common/utils/serie-mensual.util';
import type { IndicadorDef } from '../evolucion.types';
import { COLOR, aMapa, sinJit } from './util';

type Fila = { mes: string; valor: number };

// La fecha de una recepción o embarque de Cacao se guarda como día (sin hora): el mes es el de esa fecha, sin
// corrimiento de zona (igual que compras.util.ts). Una recepción anulada no cuenta. La compra de cada entrega es su
// peso neto por el costo del lote (o el precio provisional si aún no tiene lote), como en el dashboard de Cacao.
export const INDICADORES_CACAO: IndicadorDef[] = [
  {
    modulo: 'cacao', seccion: 'CACAO', clave: 'kilos', titulo: 'Kilos comprados por mes',
    ayuda: 'Peso neto de las recepciones no anuladas de cada mes, en kilos.',
    unidad: 'kg', tipo: 'linea', valor: 'flujo', vacio: 'cero', ruta: '/cacao',
    principal: { orden: 5, serieResumen: 'kilos' },
    series: [{ clave: 'kilos', nombre: 'Kilos comprados', color: COLOR.verde }],
    async calcular(ctx) {
      const filas = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(r."date", 'YYYY-MM') AS "mes", SUM(r."netWeight")::float8 AS "valor"
        FROM "CacaoReception" r
        WHERE r."companyId" = ${ctx.companyId} AND r."voidedAt" IS NULL AND r."date"::date BETWEEN ${ctx.desde}::date AND ${ctx.hasta}::date
        GROUP BY 1`;
      return { kilos: aMapa(filas.map((f) => ({ mes: f.mes, valor: Math.round(Number(f.valor)) }))) };
    },
  },
  {
    modulo: 'cacao', seccion: 'CACAO', clave: 'compras', titulo: 'Compra de cacao por mes',
    ayuda: 'Peso neto por el costo del lote de cada recepción (no es lo liquidado).',
    unidad: 'usd', tipo: 'barras', valor: 'flujo', vacio: 'cero', ruta: '/cacao',
    series: [{ clave: 'compra', nombre: 'Compra', color: COLOR.azul }],
    async calcular(ctx) {
      const filas = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(r."date", 'YYYY-MM') AS "mes", SUM(r."netWeight" * COALESCE(l."averageCost", r."provisionalPrice"))::float8 AS "valor"
        FROM "CacaoReception" r LEFT JOIN "CacaoLot" l ON l."id" = r."lotId"
        WHERE r."companyId" = ${ctx.companyId} AND r."voidedAt" IS NULL AND r."date"::date BETWEEN ${ctx.desde}::date AND ${ctx.hasta}::date
        GROUP BY 1`;
      return { compra: aMapa(filas.map((f) => ({ mes: f.mes, valor: r2(Number(f.valor)) }))) };
    },
  },
  {
    modulo: 'cacao', seccion: 'CACAO', clave: 'inventario', titulo: 'Inventario valorizado al cierre de cada mes',
    ayuda: 'Valor de lo que había en bodega el último día del mes, según el kárdex (entradas menos salidas). El mes en curso es de hoy.',
    unidad: 'usd', tipo: 'linea', valor: 'stock', vacio: 'cero', ruta: '/cacao/kardex',
    series: [{ clave: 'valor', nombre: 'Inventario valorizado', color: COLOR.ambar }],
    async calcular(ctx) {
      const hoy = diaEcuador(new Date());
      const filas = await sinJit(ctx.prisma, (db) => db.$queryRaw<Fila[]>`
        WITH m AS (
          SELECT to_char(d, 'YYYY-MM') AS "mes", LEAST((d + interval '1 month - 1 day')::date, ${hoy}::date) AS "corte"
          FROM generate_series(${ctx.desde}::date, ${ctx.hasta}::date, interval '1 month') d
        )
        SELECT m."mes", COALESCE(SUM(x."balanceCost"), 0)::float8 AS "valor"
        FROM m LEFT JOIN LATERAL (
          SELECT DISTINCT ON (k."lotId") k."balanceCost"
          FROM "CacaoKardex" k WHERE k."companyId" = ${ctx.companyId} AND k."date"::date <= m."corte"
          ORDER BY k."lotId", k."date" DESC, k."id" DESC
        ) x ON true
        GROUP BY m."mes"`);
      return { valor: aMapa(filas.map((f) => ({ mes: f.mes, valor: r2(Number(f.valor)) }))) };
    },
  },
  {
    modulo: 'cacao', seccion: 'CACAO', clave: 'embarques', titulo: 'Ventas y costo de los embarques',
    ayuda: 'Embarques no cancelados por su fecha: lo vendido (peso por precio de venta por kilo) y lo que costó ese cacao.',
    unidad: 'usd', tipo: 'linea', valor: 'flujo', vacio: 'cero', ruta: '/cacao/shipments',
    series: [
      { clave: 'venta', nombre: 'Venta', color: COLOR.verde },
      { clave: 'costo', nombre: 'Costo', color: COLOR.gris },
    ],
    async calcular(ctx) {
      const filas = await ctx.prisma.$queryRaw<{ mes: string; venta: number; costo: number }[]>`
        SELECT to_char(s."date", 'YYYY-MM') AS "mes", SUM(s."totalWeightKg" * s."salePrice")::float8 AS "venta", SUM(s."totalCost")::float8 AS "costo"
        FROM "CacaoShipment" s
        WHERE s."companyId" = ${ctx.companyId} AND s."status" <> 'CANCELLED' AND s."date"::date BETWEEN ${ctx.desde}::date AND ${ctx.hasta}::date
        GROUP BY 1`;
      return {
        venta: aMapa(filas.map((f) => ({ mes: f.mes, valor: r2(f.venta) }))),
        costo: aMapa(filas.map((f) => ({ mes: f.mes, valor: r2(f.costo) }))),
      };
    },
  },
  {
    modulo: 'cacao', seccion: 'CACAO', clave: 'margen', titulo: 'Margen de los embarques (%)',
    ayuda: 'Ganancia sobre el costo de lo embarcado en el mes: (venta − costo) ÷ costo. Sin embarques ese mes, queda en blanco.',
    unidad: 'pct', tipo: 'linea', valor: 'flujo', vacio: 'hueco', ruta: '/cacao/shipments',
    series: [{ clave: 'margen', nombre: 'Margen', color: COLOR.morado }],
    async calcular(ctx) {
      const filas = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(s."date", 'YYYY-MM') AS "mes",
          (100 * (SUM(s."totalWeightKg" * s."salePrice") - SUM(s."totalCost")) / NULLIF(SUM(s."totalCost"), 0))::float8 AS "valor"
        FROM "CacaoShipment" s
        WHERE s."companyId" = ${ctx.companyId} AND s."status" <> 'CANCELLED' AND s."date"::date BETWEEN ${ctx.desde}::date AND ${ctx.hasta}::date
        GROUP BY 1`;
      return { margen: aMapa(filas.map((f) => ({ mes: f.mes, valor: Math.round(Number(f.valor) * 10) / 10 }))) };
    },
  },
];
