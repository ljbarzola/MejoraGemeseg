import { r2 } from '../../../common/utils/serie-mensual.util';
import type { IndicadorDef } from '../evolucion.types';
import { COLOR, aMapa, limitesTs } from './util';

type Fila = { mes: string; valor: number };

// Solo lectura de lo que ya guarda Ventas: no cambia nada de lo que funciona allí. Una oportunidad cuenta como ganada
// o perdida el mes de su `closedAt` (igual que el dashboard comercial); un cliente nuevo, el mes de su alta.
export const INDICADORES_VENTAS: IndicadorDef[] = [
  {
    modulo: 'ventas', seccion: 'VENTAS', clave: 'cierres', titulo: 'Oportunidades ganadas y perdidas por mes',
    ayuda: 'Oportunidades cerradas en el mes, por su fecha de cierre.',
    unidad: 'n', tipo: 'barras', valor: 'flujo', vacio: 'cero', ruta: '/ventas',
    principal: { orden: 7, serieResumen: 'ganadas' },
    series: [
      { clave: 'ganadas', nombre: 'Ganadas', color: COLOR.verde },
      { clave: 'perdidas', nombre: 'Perdidas', color: COLOR.rojo },
    ],
    async calcular(ctx) {
      const { ini, fin } = limitesTs(ctx);
      const filas = await ctx.prisma.$queryRaw<{ mes: string; ganadas: number; perdidas: number }[]>`
        SELECT to_char(o."closedAt" - interval '5 hours', 'YYYY-MM') AS "mes",
               COUNT(*) FILTER (WHERE o."outcome" = 'GANADA')::float8 AS "ganadas", COUNT(*) FILTER (WHERE o."outcome" = 'PERDIDA')::float8 AS "perdidas"
        FROM "SalesOpportunity" o
        WHERE o."companyId" = ${ctx.companyId} AND o."closedAt" >= ${ini}::timestamp AND o."closedAt" < ${fin}::timestamp
        GROUP BY 1`;
      return {
        ganadas: aMapa(filas.map((f) => ({ mes: f.mes, valor: f.ganadas }))),
        perdidas: aMapa(filas.map((f) => ({ mes: f.mes, valor: f.perdidas }))),
      };
    },
  },
  {
    modulo: 'ventas', seccion: 'VENTAS', clave: 'monto', titulo: 'Monto cotizado y ganado por mes',
    ayuda: 'Cotizado: monto de las oportunidades por su fecha de cotización. Ganado: monto cotizado de las ganadas, por su fecha de cierre.',
    unidad: 'usd', tipo: 'linea', valor: 'flujo', vacio: 'cero', ruta: '/ventas/oportunidades',
    series: [
      { clave: 'cotizado', nombre: 'Cotizado', color: COLOR.azul },
      { clave: 'ganado', nombre: 'Ganado', color: COLOR.verde },
    ],
    async calcular(ctx) {
      const { ini, fin } = limitesTs(ctx);
      const cot = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(o."quotedAt", 'YYYY-MM') AS "mes", SUM(o."quotedAmount")::float8 AS "valor"
        FROM "SalesOpportunity" o
        WHERE o."companyId" = ${ctx.companyId} AND o."quotedAt" BETWEEN ${ctx.desde}::date AND ${ctx.hasta}::date AND o."quotedAmount" IS NOT NULL
        GROUP BY 1`;
      const gan = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(o."closedAt" - interval '5 hours', 'YYYY-MM') AS "mes", SUM(o."quotedAmount")::float8 AS "valor"
        FROM "SalesOpportunity" o
        WHERE o."companyId" = ${ctx.companyId} AND o."outcome" = 'GANADA' AND o."quotedAmount" IS NOT NULL
          AND o."closedAt" >= ${ini}::timestamp AND o."closedAt" < ${fin}::timestamp
        GROUP BY 1`;
      return {
        cotizado: aMapa(cot.map((f) => ({ mes: f.mes, valor: r2(Number(f.valor)) }))),
        ganado: aMapa(gan.map((f) => ({ mes: f.mes, valor: r2(Number(f.valor)) }))),
      };
    },
  },
  {
    modulo: 'ventas', seccion: 'VENTAS', clave: 'cotizaciones', titulo: 'Cotizaciones por mes y resultado',
    ayuda: 'Cotizaciones del Cotizador por su fecha (sin los borradores): aceptadas y no aceptadas (rechazadas o vencidas).',
    unidad: 'n', tipo: 'barras', valor: 'flujo', vacio: 'cero', ruta: '/ventas/cotizador',
    series: [
      { clave: 'aceptadas', nombre: 'Aceptadas', color: COLOR.verde },
      { clave: 'noAceptadas', nombre: 'Rechazadas o vencidas', color: COLOR.rojo },
      { clave: 'abiertas', nombre: 'Enviadas o vistas', color: COLOR.gris },
    ],
    async calcular(ctx) {
      const filas = await ctx.prisma.$queryRaw<{ mes: string; aceptadas: number; noAceptadas: number; abiertas: number }[]>`
        SELECT to_char(q."quoteDate", 'YYYY-MM') AS "mes",
          COUNT(*) FILTER (WHERE q."status" = 'aceptada')::float8 AS "aceptadas",
          COUNT(*) FILTER (WHERE q."status" IN ('rechazada', 'vencida'))::float8 AS "noAceptadas",
          COUNT(*) FILTER (WHERE q."status" IN ('enviada', 'vista'))::float8 AS "abiertas"
        FROM "CotQuote" q
        WHERE q."companyId" = ${ctx.companyId} AND q."status" <> 'borrador' AND q."quoteDate" BETWEEN ${ctx.desde}::date AND ${ctx.hasta}::date
        GROUP BY 1`;
      return {
        aceptadas: aMapa(filas.map((f) => ({ mes: f.mes, valor: f.aceptadas }))),
        noAceptadas: aMapa(filas.map((f) => ({ mes: f.mes, valor: f.noAceptadas }))),
        abiertas: aMapa(filas.map((f) => ({ mes: f.mes, valor: f.abiertas }))),
      };
    },
  },
  {
    modulo: 'ventas', seccion: 'VENTAS', clave: 'clientes-nuevos', titulo: 'Clientes nuevos por mes',
    ayuda: 'Clientes dados de alta en el Directorio y posibles clientes recibidos en el mes.',
    unidad: 'n', tipo: 'linea', valor: 'flujo', vacio: 'cero', ruta: '/ventas/clientes',
    principal: { orden: 8, serieResumen: 'clientes' },
    series: [
      { clave: 'clientes', nombre: 'Clientes nuevos', color: COLOR.azul },
      { clave: 'posibles', nombre: 'Posibles clientes', color: COLOR.ambar },
    ],
    async calcular(ctx) {
      const { ini, fin } = limitesTs(ctx);
      const cli = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(c."createdAt" - interval '5 hours', 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "valor"
        FROM "SalesClient" c WHERE c."companyId" = ${ctx.companyId} AND c."createdAt" >= ${ini}::timestamp AND c."createdAt" < ${fin}::timestamp GROUP BY 1`;
      const pos = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(l."createdAt" - interval '5 hours', 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "valor"
        FROM "SalesLead" l WHERE l."companyId" = ${ctx.companyId} AND l."createdAt" >= ${ini}::timestamp AND l."createdAt" < ${fin}::timestamp GROUP BY 1`;
      return { clientes: aMapa(cli), posibles: aMapa(pos) };
    },
  },
  {
    modulo: 'ventas', seccion: 'VENTAS', clave: 'contratos', titulo: 'Contratos firmados por mes',
    ayuda: 'Contratos de Ventas por la fecha en que se firmaron.',
    unidad: 'n', tipo: 'barras', valor: 'flujo', vacio: 'cero', ruta: '/ventas/contratos',
    series: [{ clave: 'firmados', nombre: 'Contratos firmados', color: COLOR.morado }],
    async calcular(ctx) {
      const { ini, fin } = limitesTs(ctx);
      const filas = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(c."signedAt" - interval '5 hours', 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "valor"
        FROM "SalesContract" c
        WHERE c."companyId" = ${ctx.companyId} AND c."signedAt" >= ${ini}::timestamp AND c."signedAt" < ${fin}::timestamp GROUP BY 1`;
      return { firmados: aMapa(filas) };
    },
  },
];
