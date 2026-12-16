import type { IndicadorDef } from '../evolucion.types';
import { COLOR, aMapa, sinJit } from './util';
import { diaEcuador } from '../../../common/utils/viaje-fechas.util';

type Fila = { mes: string; valor: number };

export const INDICADORES_RRHH: IndicadorDef[] = [
  {
    modulo: 'rrhh', seccion: 'RRHH', clave: 'activos', titulo: 'Personal activo al cierre de cada mes',
    ayuda: 'Personas con un periodo laboral abierto el último día de cada mes (ingreso hasta esa fecha y sin salida todavía). Una persona que reingresó cuenta con sus periodos reales.',
    unidad: 'n', tipo: 'linea', valor: 'stock', vacio: 'cero', ruta: '/rrhh', congelar: true,
    principal: { orden: 3, serieResumen: 'activos' },
    series: [{ clave: 'activos', nombre: 'Personal activo', color: COLOR.azul }],
    async calcular(ctx) {
      const { prisma, companyId, desde, hasta } = ctx;
      const hoy = diaEcuador(new Date());
      const filas = await sinJit(prisma, (db) => db.$queryRaw<Fila[]>`
        WITH m AS (
          SELECT to_char(d, 'YYYY-MM') AS "mes", LEAST((d + interval '1 month - 1 day')::date, ${hoy}::date) AS "corte"
          FROM generate_series(${desde}::date, ${hasta}::date, interval '1 month') d
        )
        SELECT m."mes", COUNT(DISTINCT p."personaId")::float8 AS "valor"
        FROM m LEFT JOIN "PersonaPeriodoLaboral" p
          ON p."companyId" = ${companyId} AND p."fechaIngreso" <= m."corte" AND (p."fechaSalida" IS NULL OR p."fechaSalida" > m."corte")
        GROUP BY m."mes"`);
      return { activos: aMapa(filas) };
    },
  },
  {
    modulo: 'rrhh', seccion: 'RRHH', clave: 'movimientos', titulo: 'Ingresos y salidas por mes',
    ayuda: 'Altas (fecha de ingreso) y bajas (fecha de salida) de cada mes.',
    unidad: 'n', tipo: 'barras', valor: 'flujo', vacio: 'cero', ruta: '/rrhh',
    series: [
      { clave: 'ingresos', nombre: 'Ingresos', color: COLOR.verde },
      { clave: 'salidas', nombre: 'Salidas', color: COLOR.rojo },
    ],
    async calcular(ctx) {
      const { prisma, companyId, desde, hasta } = ctx;
      const ing = await prisma.$queryRaw<Fila[]>`
        SELECT to_char("fechaIngreso", 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "valor" FROM "PersonaPeriodoLaboral"
        WHERE "companyId" = ${companyId} AND "fechaIngreso" BETWEEN ${desde}::date AND ${hasta}::date GROUP BY 1`;
      const sal = await prisma.$queryRaw<Fila[]>`
        SELECT to_char("fechaSalida", 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "valor" FROM "PersonaPeriodoLaboral"
        WHERE "companyId" = ${companyId} AND "fechaSalida" BETWEEN ${desde}::date AND ${hasta}::date GROUP BY 1`;
      return { ingresos: aMapa(ing), salidas: aMapa(sal) };
    },
  },
];
