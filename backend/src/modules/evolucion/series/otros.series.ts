import type { IndicadorDef } from '../evolucion.types';
import { COLOR, aMapa, limitesTs } from './util';
import { r2 } from '../../../common/utils/serie-mensual.util';

type Fila = { mes: string; valor: number };

// Empresa de una tarea: la de quien creó su proyecto o, si es una tarea sin proyecto, la de su creador (igual que tasks.service.ts).
const EMPRESA_TAREA = `COALESCE(
  (SELECT u."companyId" FROM "Project" p JOIN "User" u ON u."id" = p."createdById" WHERE p."id" = t."projectId"),
  (SELECT u."companyId" FROM "User" u WHERE u."id" = t."createdById"))`;

export const INDICADORES_OTROS: IndicadorDef[] = [
  // ── Buzón de quejas y Encuestas: la gestión es de RRHH, por eso lo gobierna esa sección ──
  {
    modulo: 'buzon', seccion: 'RRHH', clave: 'quejas', titulo: 'Quejas y sugerencias por mes',
    ayuda: 'Las recibidas en el mes y las que llegaron a una etapa final (cerradas) ese mismo mes.',
    unidad: 'n', tipo: 'linea', valor: 'flujo', vacio: 'cero', ruta: '/rrhh/quejas/gestion',
    series: [
      { clave: 'recibidas', nombre: 'Recibidas', color: COLOR.azul },
      { clave: 'cerradas', nombre: 'Cerradas', color: COLOR.verde },
    ],
    async calcular(ctx) {
      const { ini, fin } = limitesTs(ctx);
      const rec = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(c."createdAt" - interval '5 hours', 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "valor"
        FROM "Complaint" c WHERE c."companyId" = ${ctx.companyId} AND c."createdAt" >= ${ini}::timestamp AND c."createdAt" < ${fin}::timestamp GROUP BY 1`;
      const cer = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(h."createdAt" - interval '5 hours', 'YYYY-MM') AS "mes", COUNT(DISTINCT h."complaintId")::float8 AS "valor"
        FROM "ComplaintStageChange" h JOIN "ComplaintStage" s ON s."companyId" = h."companyId" AND s."key" = h."toStatus" AND s."isFinal" = true
        WHERE h."companyId" = ${ctx.companyId} AND h."createdAt" >= ${ini}::timestamp AND h."createdAt" < ${fin}::timestamp GROUP BY 1`;
      return { recibidas: aMapa(rec), cerradas: aMapa(cer) };
    },
  },
  {
    modulo: 'encuestas', seccion: 'RRHH', clave: 'respuestas', titulo: 'Encuestas: enviadas y respondidas por mes',
    ayuda: 'Personas a quienes se envió una encuesta en el mes y respuestas recibidas en el mes.',
    unidad: 'n', tipo: 'barras', valor: 'flujo', vacio: 'cero', ruta: '/rrhh/encuestas/gestion',
    series: [
      { clave: 'enviadas', nombre: 'Enviadas', color: COLOR.gris },
      { clave: 'respondidas', nombre: 'Respondidas', color: COLOR.verde },
    ],
    async calcular(ctx) {
      const { ini, fin } = limitesTs(ctx);
      const env = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(r."createdAt" - interval '5 hours', 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "valor"
        FROM "SurveyRecipient" r JOIN "Survey" s ON s."id" = r."surveyId"
        WHERE s."companyId" = ${ctx.companyId} AND r."createdAt" >= ${ini}::timestamp AND r."createdAt" < ${fin}::timestamp GROUP BY 1`;
      const res = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(r."respondedAt" - interval '5 hours', 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "valor"
        FROM "SurveyRecipient" r JOIN "Survey" s ON s."id" = r."surveyId"
        WHERE s."companyId" = ${ctx.companyId} AND r."respondedAt" >= ${ini}::timestamp AND r."respondedAt" < ${fin}::timestamp GROUP BY 1`;
      return { enviadas: aMapa(env), respondidas: aMapa(res) };
    },
  },
  {
    modulo: 'encuestas', seccion: 'RRHH', clave: 'tasa', titulo: 'Tasa de respuesta de las encuestas (%)',
    ayuda: 'De las personas a quienes se envió una encuesta en el mes, cuántas ya respondieron. Meses sin envíos quedan en blanco.',
    unidad: 'pct', tipo: 'linea', valor: 'flujo', vacio: 'hueco', ruta: '/rrhh/encuestas/gestion',
    series: [{ clave: 'tasa', nombre: 'Respondieron', color: COLOR.azul }],
    async calcular(ctx) {
      const { ini, fin } = limitesTs(ctx);
      const filas = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(r."createdAt" - interval '5 hours', 'YYYY-MM') AS "mes",
               (100.0 * COUNT(r."respondedAt") / NULLIF(COUNT(*), 0))::float8 AS "valor"
        FROM "SurveyRecipient" r JOIN "Survey" s ON s."id" = r."surveyId"
        WHERE s."companyId" = ${ctx.companyId} AND r."createdAt" >= ${ini}::timestamp AND r."createdAt" < ${fin}::timestamp GROUP BY 1`;
      return { tasa: aMapa(filas.map((f) => ({ mes: f.mes, valor: Math.round(Number(f.valor) * 10) / 10 }))) };
    },
  },
  // ── Sistemas ──
  {
    modulo: 'sistemas', seccion: 'SISTEMAS', clave: 'tickets', titulo: 'Tickets de soporte por mes',
    ayuda: 'Tickets creados y tickets resueltos en cada mes.',
    unidad: 'n', tipo: 'linea', valor: 'flujo', vacio: 'cero', ruta: '/sistemas/dashboard',
    principal: { orden: 9, serieResumen: 'creados' },
    series: [
      { clave: 'creados', nombre: 'Creados', color: COLOR.azul },
      { clave: 'resueltos', nombre: 'Resueltos', color: COLOR.verde },
    ],
    async calcular(ctx) {
      const { ini, fin } = limitesTs(ctx);
      const cre = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(t."createdAt" - interval '5 hours', 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "valor"
        FROM "TicketSoporte" t WHERE t."companyId" = ${ctx.companyId} AND t."createdAt" >= ${ini}::timestamp AND t."createdAt" < ${fin}::timestamp GROUP BY 1`;
      const res = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(t."resueltoAt" - interval '5 hours', 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "valor"
        FROM "TicketSoporte" t WHERE t."companyId" = ${ctx.companyId} AND t."resueltoAt" >= ${ini}::timestamp AND t."resueltoAt" < ${fin}::timestamp GROUP BY 1`;
      return { creados: aMapa(cre), resueltos: aMapa(res) };
    },
  },
  {
    modulo: 'sistemas', seccion: 'SISTEMAS', clave: 'resolucion', titulo: 'Días promedio para resolver un ticket',
    ayuda: 'De los tickets resueltos en el mes, el promedio de días desde que se crearon.',
    unidad: 'dias', tipo: 'linea', valor: 'flujo', vacio: 'hueco', ruta: '/sistemas/dashboard',
    series: [{ clave: 'dias', nombre: 'Días promedio', color: COLOR.ambar }],
    async calcular(ctx) {
      const { ini, fin } = limitesTs(ctx);
      const filas = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(t."resueltoAt" - interval '5 hours', 'YYYY-MM') AS "mes",
               AVG(EXTRACT(EPOCH FROM (t."resueltoAt" - t."createdAt")) / 86400.0)::float8 AS "valor"
        FROM "TicketSoporte" t
        WHERE t."companyId" = ${ctx.companyId} AND t."resueltoAt" >= ${ini}::timestamp AND t."resueltoAt" < ${fin}::timestamp GROUP BY 1`;
      return { dias: aMapa(filas.map((f) => ({ mes: f.mes, valor: r2(Number(f.valor)) }))) };
    },
  },
  {
    modulo: 'sistemas', seccion: 'SISTEMAS', clave: 'propuestas', titulo: 'Propuestas de Mejora continua por mes',
    ayuda: 'Propuestas del agente semanal por el mes en que se hicieron y, de ellas, las que ya se ejecutaron.',
    unidad: 'n', tipo: 'barras', valor: 'flujo', vacio: 'cero', ruta: '/sistemas/mejora-continua',
    series: [
      { clave: 'propuestas', nombre: 'Propuestas', color: COLOR.azul },
      { clave: 'ejecutadas', nombre: 'Ejecutadas', color: COLOR.verde },
    ],
    async calcular(ctx) {
      const { ini, fin } = limitesTs(ctx);
      const filas = await ctx.prisma.$queryRaw<{ mes: string; propuestas: number; ejecutadas: number }[]>`
        SELECT to_char(p."createdAt" - interval '5 hours', 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "propuestas", COUNT(*) FILTER (WHERE p."estado" = 'HECHA')::float8 AS "ejecutadas"
        FROM "AgentPropuesta" p WHERE p."companyId" = ${ctx.companyId} AND p."createdAt" >= ${ini}::timestamp AND p."createdAt" < ${fin}::timestamp GROUP BY 1`;
      return {
        propuestas: aMapa(filas.map((f) => ({ mes: f.mes, valor: f.propuestas }))),
        ejecutadas: aMapa(filas.map((f) => ({ mes: f.mes, valor: f.ejecutadas }))),
      };
    },
  },
  // ── Marketing ──
  {
    modulo: 'marketing', seccion: 'MARKETING', clave: 'piezas', titulo: 'Piezas de marketing por mes',
    ayuda: 'Piezas creadas en el mes y publicaciones realizadas (envíos publicados).',
    unidad: 'n', tipo: 'linea', valor: 'flujo', vacio: 'cero', ruta: '/marketing',
    series: [
      { clave: 'creadas', nombre: 'Piezas creadas', color: COLOR.azul },
      { clave: 'publicadas', nombre: 'Publicadas', color: COLOR.verde },
    ],
    async calcular(ctx) {
      const { ini, fin } = limitesTs(ctx);
      const cre = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(p."createdAt" - interval '5 hours', 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "valor"
        FROM "MarketingPiece" p WHERE p."companyId" = ${ctx.companyId} AND p."createdAt" >= ${ini}::timestamp AND p."createdAt" < ${fin}::timestamp GROUP BY 1`;
      const pub = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(COALESCE(e."publicadoEn", e."programadoPara") - interval '5 hours', 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "valor"
        FROM "MarketingEnvio" e
        WHERE e."companyId" = ${ctx.companyId} AND e."estado" = 'PUBLICADO'
          AND COALESCE(e."publicadoEn", e."programadoPara") >= ${ini}::timestamp AND COALESCE(e."publicadoEn", e."programadoPara") < ${fin}::timestamp GROUP BY 1`;
      return { creadas: aMapa(cre), publicadas: aMapa(pub) };
    },
  },
  {
    modulo: 'marketing', seccion: 'MARKETING', clave: 'leads', titulo: 'Prospectos y leads por mes',
    ayuda: 'Prospectos que encontró el radar y posibles clientes (leads) que llegaron a Ventas en el mes.',
    unidad: 'n', tipo: 'linea', valor: 'flujo', vacio: 'cero', ruta: '/marketing/prospectos',
    principal: { orden: 10, serieResumen: 'prospectos' },
    series: [
      { clave: 'prospectos', nombre: 'Prospectos', color: COLOR.morado },
      { clave: 'leads', nombre: 'Leads', color: COLOR.ambar },
    ],
    async calcular(ctx) {
      const { ini, fin } = limitesTs(ctx);
      const pro = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(p."createdAt" - interval '5 hours', 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "valor"
        FROM "MarketingProspecto" p WHERE p."companyId" = ${ctx.companyId} AND p."createdAt" >= ${ini}::timestamp AND p."createdAt" < ${fin}::timestamp GROUP BY 1`;
      const led = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(l."createdAt" - interval '5 hours', 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "valor"
        FROM "SalesLead" l WHERE l."companyId" = ${ctx.companyId} AND l."createdAt" >= ${ini}::timestamp AND l."createdAt" < ${fin}::timestamp GROUP BY 1`;
      return { prospectos: aMapa(pro), leads: aMapa(led) };
    },
  },
  // ── Tareas (cifras de toda la empresa; el módulo Gerencia ya exige su propio permiso) ──
  {
    modulo: 'tareas', seccion: 'PROJECTS', clave: 'creadas-completadas', titulo: 'Tareas creadas y completadas por mes',
    ayuda: 'Creadas por su fecha de alta. Completadas por la fecha en que pasaron a «Hecha»: esa fecha se guarda desde el 15/12/2026; las que ya estaban hechas usan su última modificación como aproximación.',
    unidad: 'n', tipo: 'linea', valor: 'flujo', vacio: 'cero', ruta: '/projects',
    series: [
      { clave: 'creadas', nombre: 'Creadas', color: COLOR.azul },
      { clave: 'completadas', nombre: 'Completadas', color: COLOR.verde },
    ],
    async calcular(ctx) {
      const { ini, fin } = limitesTs(ctx);
      const cre = await ctx.prisma.$queryRawUnsafe<Fila[]>(
        `SELECT to_char(t."createdAt" - interval '5 hours', 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "valor"
         FROM "Task" t WHERE ${EMPRESA_TAREA} = $1 AND t."createdAt" >= $2::timestamp AND t."createdAt" < $3::timestamp GROUP BY 1`,
        ctx.companyId, ini, fin);
      const com = await ctx.prisma.$queryRaw<Fila[]>`
        SELECT to_char(c."completadaAt" - interval '5 hours', 'YYYY-MM') AS "mes", COUNT(*)::float8 AS "valor"
        FROM "TareaCompletada" c WHERE c."companyId" = ${ctx.companyId} AND c."completadaAt" >= ${ini}::timestamp AND c."completadaAt" < ${fin}::timestamp GROUP BY 1`;
      return { creadas: aMapa(cre), completadas: aMapa(com) };
    },
  },
  {
    modulo: 'tareas', seccion: 'PROJECTS', clave: 'abiertas', titulo: 'Tareas abiertas y vencidas',
    ayuda: 'Foto de las tareas sin terminar y de las que ya pasaron su fecha fin. No existe historia anterior: la línea cuenta desde el día en que se abrió por primera vez.',
    unidad: 'n', tipo: 'linea', valor: 'stock', vacio: 'hueco', ruta: '/projects',
    series: [
      { clave: 'abiertas', nombre: 'Abiertas', color: COLOR.azul },
      { clave: 'vencidas', nombre: 'Vencidas', color: COLOR.rojo },
    ],
    foto: {
      async calcularAhora(ctx) {
        const [f] = await ctx.prisma.$queryRawUnsafe<{ abiertas: number; vencidas: number }[]>(
          `SELECT COUNT(*)::float8 AS "abiertas", COUNT(*) FILTER (WHERE t."endDate" IS NOT NULL AND t."endDate" < NOW())::float8 AS "vencidas"
           FROM "Task" t WHERE ${EMPRESA_TAREA} = $1 AND t."status"::text NOT IN ('DONE', 'CANCELLED')`,
          ctx.companyId);
        return { abiertas: Number(f?.abiertas ?? 0), vencidas: Number(f?.vencidas ?? 0) };
      },
    },
    async calcular() { return {}; },
  },
];
