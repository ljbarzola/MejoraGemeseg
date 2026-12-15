import type { IndicadorDef } from '../evolucion.types';
import { COLOR, aMapa, limitesTs } from './util';

type Fila = { mes: string; valor: number };

// El día de un viaje es el de su salida (o, si no tiene, el de su registro), en hora de Ecuador: igual que el
// dashboard de Custodias (viaje-fechas.util.ts).
export const INDICADORES_CUSTODIAS: IndicadorDef[] = [
  {
    modulo: 'custodias', seccion: 'CUSTODIAS', clave: 'viajes', titulo: 'Viajes por mes y tipo',
    ayuda: 'Viajes de custodia por su fecha de salida, apilados por tipo (Hacienda, Puerto y VIP).',
    unidad: 'n', tipo: 'barras-apiladas', valor: 'flujo', vacio: 'cero', ruta: '/custodias',
    principal: { orden: 4, serieResumen: '*' },
    series: [
      { clave: 'HACIENDA', nombre: 'Hacienda', color: COLOR.verde },
      { clave: 'PUERTO', nombre: 'Puerto', color: COLOR.azul },
      { clave: 'VIP', nombre: 'VIP', color: COLOR.morado },
    ],
    async calcular(ctx) {
      const { ini, fin } = limitesTs(ctx);
      const filas = await ctx.prisma.$queryRaw<(Fila & { tipo: string })[]>`
        SELECT to_char(COALESCE(c."fechaHoraSalida", c."createdAt") - interval '5 hours', 'YYYY-MM') AS "mes", c."tipoCustodia"::text AS "tipo", COUNT(*)::float8 AS "valor"
        FROM "Custodia" c
        WHERE c."companyId" = ${ctx.companyId} AND COALESCE(c."fechaHoraSalida", c."createdAt") >= ${ini}::timestamp AND COALESCE(c."fechaHoraSalida", c."createdAt") < ${fin}::timestamp
        GROUP BY 1, 2`;
      const out: Record<string, Map<string, number>> = { HACIENDA: new Map(), PUERTO: new Map(), VIP: new Map() };
      for (const f of filas) out[f.tipo]?.set(f.mes, Number(f.valor));
      return out;
    },
  },
  {
    modulo: 'custodias', seccion: 'CUSTODIAS', clave: 'clientes', titulo: 'Clientes atendidos por mes',
    ayuda: 'Clientes distintos con al menos un viaje en el mes.',
    unidad: 'n', tipo: 'linea', valor: 'flujo', vacio: 'cero', ruta: '/custodias/clientes',
    series: [{ clave: 'clientes', nombre: 'Clientes atendidos', color: COLOR.turquesa }],
    async calcular(ctx) {
      const { ini, fin } = limitesTs(ctx);
      const filas = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(COALESCE(c."fechaHoraSalida", c."createdAt") - interval '5 hours', 'YYYY-MM') AS "mes",
               COUNT(DISTINCT COALESCE(c."clienteId"::text, lower(btrim(c."cliente"))))::float8 AS "valor"
        FROM "Custodia" c
        WHERE c."companyId" = ${ctx.companyId} AND COALESCE(c."fechaHoraSalida", c."createdAt") >= ${ini}::timestamp AND COALESCE(c."fechaHoraSalida", c."createdAt") < ${fin}::timestamp
          AND (c."clienteId" IS NOT NULL OR btrim(c."cliente") <> '')
        GROUP BY 1`;
      return { clientes: aMapa(filas) };
    },
  },
];
