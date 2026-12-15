import type { IndicadorDef } from '../evolucion.types';
import { COLOR, aMapa } from './util';

type Fila = { mes: string; valor: number };

export const INDICADORES_OPERACIONES: IndicadorDef[] = [
  {
    modulo: 'operaciones', seccion: 'OPERACIONES', clave: 'novedades', titulo: 'Novedades de las bitácoras por mes',
    ayuda: 'Novedades anotadas en las bitácoras de guardianía, por su fecha, y cuántas fueron de gravedad alta.',
    unidad: 'n', tipo: 'linea', valor: 'flujo', vacio: 'cero', ruta: '/operaciones',
    principal: { orden: 6, serieResumen: 'total' },
    series: [
      { clave: 'total', nombre: 'Novedades', color: COLOR.azul },
      { clave: 'graves', nombre: 'De gravedad alta', color: COLOR.rojo },
    ],
    async calcular(ctx) {
      const filas = await ctx.prisma.$queryRaw<{ mes: string; total: number; graves: number }[]>`
        SELECT to_char(n."fecha", 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "total", COUNT(*) FILTER (WHERE n."gravedad" = 'ALTA')::float8 AS "graves"
        FROM "CPBitacoraNovedad" n JOIN "CPBitacora" b ON b."id" = n."bitacoraId"
        WHERE b."companyId" = ${ctx.companyId} AND n."fecha" BETWEEN ${ctx.desde}::date AND ${ctx.hasta}::date
        GROUP BY 1`;
      return {
        total: aMapa(filas.map((f) => ({ mes: f.mes, valor: f.total }))),
        graves: aMapa(filas.map((f) => ({ mes: f.mes, valor: f.graves }))),
      };
    },
  },
  {
    modulo: 'operaciones', seccion: 'OPERACIONES', clave: 'faltas', titulo: 'Faltas por mes',
    ayuda: 'Faltas de guardias registradas (sin las anuladas) y las que quedaron sin cubrir.',
    unidad: 'n', tipo: 'barras', valor: 'flujo', vacio: 'cero', ruta: '/operaciones',
    series: [
      { clave: 'faltas', nombre: 'Faltas', color: COLOR.ambar },
      { clave: 'sinCubrir', nombre: 'Sin cubrir', color: COLOR.rojo },
    ],
    async calcular(ctx) {
      const filas = await ctx.prisma.$queryRaw<{ mes: string; faltas: number; sinCubrir: number }[]>`
        SELECT to_char(a."fecha", 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "faltas", COUNT(*) FILTER (WHERE a."estado" = 'POR_CUBRIR')::float8 AS "sinCubrir"
        FROM "CPAusencia" a
        WHERE a."companyId" = ${ctx.companyId} AND a."estado" <> 'ANULADA' AND a."fecha" BETWEEN ${ctx.desde}::date AND ${ctx.hasta}::date
        GROUP BY 1`;
      return {
        faltas: aMapa(filas.map((f) => ({ mes: f.mes, valor: f.faltas }))),
        sinCubrir: aMapa(filas.map((f) => ({ mes: f.mes, valor: f.sinCubrir }))),
      };
    },
  },
  {
    modulo: 'operaciones', seccion: 'OPERACIONES', clave: 'supervision', titulo: 'Visitas de supervisión por mes',
    ayuda: 'Visitas registradas por los supervisores a los puestos.',
    unidad: 'n', tipo: 'linea', valor: 'flujo', vacio: 'cero', ruta: '/operaciones',
    series: [{ clave: 'visitas', nombre: 'Visitas', color: COLOR.turquesa }],
    async calcular(ctx) {
      const filas = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(v."fecha", 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "valor"
        FROM "CPSupervisionVisita" v
        WHERE v."companyId" = ${ctx.companyId} AND v."fecha" BETWEEN ${ctx.desde}::date AND ${ctx.hasta}::date
        GROUP BY 1`;
      return { visitas: aMapa(filas) };
    },
  },
  {
    modulo: 'operaciones', seccion: 'OPERACIONES', clave: 'puntualidad', titulo: 'Puntualidad de los guardias (%)',
    ayuda: 'Llegadas marcadas dentro de la tolerancia de la hora de entrada, sobre todas las llegadas del mes. La app del guardia existe desde diciembre de 2026: antes no hay marcas.',
    unidad: 'pct', tipo: 'linea', valor: 'flujo', vacio: 'hueco', ruta: '/operaciones',
    series: [{ clave: 'puntualidad', nombre: 'Llegó a tiempo', color: COLOR.verde }],
    async calcular(ctx) {
      // El turno empieza a `fecha + horaInicio` hora de Ecuador (UTC-5); la marca se guarda en UTC.
      const filas = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(l."fecha", 'YYYY-MM') AS "mes",
          (100.0 * COUNT(*) FILTER (WHERE l."marcadaEn" <= l."fecha"::timestamp + l."horaInicio"::time + interval '5 hours'
              + make_interval(mins => COALESCE((SELECT c."toleranciaMin" FROM "CPLlegadaConfig" c WHERE c."companyId" = ${ctx.companyId}), 15)))
            / NULLIF(COUNT(*), 0))::float8 AS "valor"
        FROM "CPLlegada" l
        WHERE l."companyId" = ${ctx.companyId} AND l."marcadaEn" IS NOT NULL AND l."horaInicio" ~ '^[0-9]{1,2}:[0-9]{2}$'
          AND l."fecha" BETWEEN ${ctx.desde}::date AND ${ctx.hasta}::date
        GROUP BY 1`;
      return { puntualidad: aMapa(filas.map((f) => ({ mes: f.mes, valor: Math.round(Number(f.valor) * 10) / 10 }))) };
    },
  },
];
