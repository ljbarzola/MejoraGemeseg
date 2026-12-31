import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { HistoricoDto, PeriodoDto } from './dto/central-reportes.dto';

export const TOPE_HISTORICO = 1000;
const MAX_DIAS = 92;
const DIA_MS = 86_400_000;
const HORAS_ECUADOR_MS = 5 * 3_600_000;

interface Periodo {
  desde: string;
  hasta: string;
  /** Instantes: desde incluido, fin excluido. */
  inicio: Date;
  fin: Date;
}

/** Medianoche de Ecuador (UTC-5 todo el año) de un día «aaaa-mm-dd». */
function inicioDelDia(dia: string): Date {
  const utc = new Date(`${dia}T00:00:00.000Z`);
  // Rechaza días que no existen (31 de febrero).
  if (Number.isNaN(utc.getTime()) || utc.toISOString().slice(0, 10) !== dia) {
    throw new BadRequestException('Esa fecha no existe.');
  }
  return new Date(utc.getTime() + HORAS_ECUADOR_MS);
}

function periodo(dto: PeriodoDto): Periodo {
  const hasta =
    dto.hasta ??
    new Date(Date.now() - HORAS_ECUADOR_MS).toISOString().slice(0, 10);
  const ultimo = inicioDelDia(hasta);
  const desde =
    dto.desde ??
    new Date(ultimo.getTime() - 6 * DIA_MS - HORAS_ECUADOR_MS)
      .toISOString()
      .slice(0, 10);
  const inicio = inicioDelDia(desde);
  if (inicio > ultimo)
    throw new BadRequestException(
      'La fecha «desde» no puede ser posterior a «hasta».',
    );
  if ((ultimo.getTime() - inicio.getTime()) / DIA_MS + 1 > MAX_DIAS) {
    throw new BadRequestException(
      `Elige un periodo de ${MAX_DIAS} días como máximo.`,
    );
  }
  return { desde, hasta, inicio, fin: new Date(ultimo.getTime() + DIA_MS) };
}

/** Consultas de solo lectura: «Histórico» y «Reportes». Todo por fecha de entrada y por empresa. */
@Injectable()
export class CentralReportesService {
  constructor(private readonly prisma: PrismaService) {}

  async historico(companyId: number, dto: HistoricoDto) {
    const { desde, hasta, inicio, fin } = periodo(dto);
    const texto = dto.texto?.trim();
    const patron = texto ? `%${texto.replace(/[\\%_]/g, '\\$&')}%` : null;
    const filtro = patron
      ? Prisma.sql`AND (e."cuentaNumero" ILIKE ${patron} OR c."nombre" ILIKE ${patron})`
      : Prisma.empty;
    const filas = await this.prisma.$queryRaw<
      ({ total: number } & Record<string, unknown>)[]
    >(Prisma.sql`
      SELECT e."id", e."creadoEn", e."cuentaNumero", c."nombre" AS "cuentaNombre", e."codigo", e."titulo", e."prioridad",
        e."estado", e."operadorNombre", e."tomadoEn", e."cerradoEn", e."cerradoPorNombre", e."resolucion",
        e."categorizacion", e."observacion",
        round(extract(epoch FROM e."tomadoEn" - e."creadoEn"))::int AS "segundosTomar",
        round(extract(epoch FROM e."cerradoEn" - e."creadoEn"))::int AS "segundosCerrar",
        (count(*) OVER ())::int AS "total"
      FROM "CentralEvento" e
      LEFT JOIN "CentralCuenta" c ON c."id" = e."cuentaId" AND c."companyId" = e."companyId"
      WHERE e."companyId" = ${companyId} AND e."creadoEn" >= ${inicio} AND e."creadoEn" < ${fin} ${filtro}
      ORDER BY e."creadoEn" DESC, e."id" DESC
      LIMIT ${TOPE_HISTORICO}`);
    return {
      desde,
      hasta,
      tope: TOPE_HISTORICO,
      total: filas[0]?.total ?? 0,
      eventos: filas,
    };
  }

  async reportes(companyId: number, dto: PeriodoDto) {
    const { desde, hasta, inicio, fin } = periodo(dto);
    const delPeriodo = Prisma.sql`e."companyId" = ${companyId} AND e."creadoEn" >= ${inicio} AND e."creadoEn" < ${fin}`;

    const [
      operadores,
      codigos,
      resoluciones,
      categorizaciones,
      horas,
      cuentas,
    ] = await Promise.all([
      // Quién tomó sale del historial: el evento pierde al operador cuando se suelta.
      // «Hasta tomar» cuenta solo a quien lo tomó primero; la atención, desde que lo tomó quien lo cerró.
      this.prisma.$queryRaw<
        {
          userId: number;
          nombre: string;
          tomados: number;
          cerrados: number;
          segundosHastaTomar: number | null;
          segundosAtencion: number | null;
        }[]
      >(Prisma.sql`
        WITH ev AS (
          SELECT e."id", e."creadoEn", e."cerradoEn", e."cerradoPorId", e."cerradoPorNombre"
          FROM "CentralEvento" e WHERE ${delPeriodo}
        ), tomas AS (
          SELECT h."eventoId", h."usuarioId", min(h."creadoEn") AS "tomadoEn", max(h."usuarioNombre") AS "nombre"
          FROM "CentralHistorial" h JOIN ev ON ev."id" = h."eventoId"
          WHERE h."companyId" = ${companyId} AND h."tipo" = 'TOMADO' AND h."usuarioId" IS NOT NULL
          GROUP BY h."eventoId", h."usuarioId"
        ), primeras AS (
          SELECT DISTINCT ON ("eventoId") "eventoId", "usuarioId" FROM tomas ORDER BY "eventoId", "tomadoEn"
        ), tomaron AS (
          SELECT t."usuarioId", max(t."nombre") AS "nombre", count(*)::int AS "tomados",
            round(avg(extract(epoch FROM t."tomadoEn" - ev."creadoEn")) FILTER (WHERE p."usuarioId" IS NOT NULL))::int AS "hastaTomar"
          FROM tomas t JOIN ev ON ev."id" = t."eventoId"
          LEFT JOIN primeras p ON p."eventoId" = t."eventoId" AND p."usuarioId" = t."usuarioId"
          GROUP BY t."usuarioId"
        ), cerraron AS (
          SELECT ev."cerradoPorId" AS "usuarioId", max(ev."cerradoPorNombre") AS "nombre", count(*)::int AS "cerrados",
            round(avg(extract(epoch FROM ev."cerradoEn" - t."tomadoEn")))::int AS "atencion"
          FROM ev LEFT JOIN tomas t ON t."eventoId" = ev."id" AND t."usuarioId" = ev."cerradoPorId"
          WHERE ev."cerradoPorId" IS NOT NULL
          GROUP BY ev."cerradoPorId"
        )
        SELECT COALESCE(a."usuarioId", b."usuarioId") AS "userId", COALESCE(a."nombre", b."nombre") AS "nombre",
          COALESCE(a."tomados", 0) AS "tomados", COALESCE(b."cerrados", 0) AS "cerrados",
          a."hastaTomar" AS "segundosHastaTomar", b."atencion" AS "segundosAtencion"
        FROM tomaron a FULL OUTER JOIN cerraron b ON b."usuarioId" = a."usuarioId"
        ORDER BY "tomados" DESC, "cerrados" DESC, "nombre"`),
      this.prisma.$queryRaw<
        { codigo: string; titulo: string; total: number }[]
      >(Prisma.sql`
        SELECT e."codigo", e."titulo", count(*)::int AS "total" FROM "CentralEvento" e
        WHERE ${delPeriodo} GROUP BY e."codigo", e."titulo" ORDER BY "total" DESC, e."codigo"`),
      this.prisma.$queryRaw<{ nombre: string; total: number }[]>(Prisma.sql`
        SELECT e."resolucion" AS "nombre", count(*)::int AS "total" FROM "CentralEvento" e
        WHERE ${delPeriodo} AND e."estado" = 'CERRADO' AND e."resolucion" IS NOT NULL
        GROUP BY e."resolucion" ORDER BY "total" DESC, "nombre"`),
      this.prisma.$queryRaw<{ nombre: string; total: number }[]>(Prisma.sql`
        SELECT e."categorizacion" AS "nombre", count(*)::int AS "total" FROM "CentralEvento" e
        WHERE ${delPeriodo} AND e."estado" = 'CERRADO' AND e."categorizacion" IS NOT NULL
        GROUP BY e."categorizacion" ORDER BY "total" DESC, "nombre"`),
      this.prisma.$queryRaw<{ hora: number; total: number }[]>(Prisma.sql`
        SELECT extract(hour FROM e."creadoEn" AT TIME ZONE 'America/Guayaquil')::int AS "hora", count(*)::int AS "total"
        FROM "CentralEvento" e WHERE ${delPeriodo} GROUP BY 1`),
      this.prisma.$queryRaw<
        {
          numero: string;
          nombre: string | null;
          resolucion: string | null;
          total: number;
        }[]
      >(Prisma.sql`
        SELECT upper(e."cuentaNumero") AS "numero", max(c."nombre") AS "nombre", e."resolucion", count(*)::int AS "total"
        FROM "CentralEvento" e
        LEFT JOIN "CentralCuenta" c ON c."id" = e."cuentaId" AND c."companyId" = e."companyId"
        WHERE ${delPeriodo} GROUP BY upper(e."cuentaNumero"), e."resolucion"`),
    ]);

    const porCuenta = new Map<
      string,
      {
        numero: string;
        nombre: string | null;
        total: number;
        sinResolucion: number;
        resoluciones: { nombre: string; total: number }[];
      }
    >();
    for (const f of cuentas) {
      const c = porCuenta.get(f.numero) ?? {
        numero: f.numero,
        nombre: null,
        total: 0,
        sinResolucion: 0,
        resoluciones: [],
      };
      c.nombre ??= f.nombre;
      c.total += f.total;
      if (f.resolucion === null) c.sinResolucion += f.total;
      else c.resoluciones.push({ nombre: f.resolucion, total: f.total });
      porCuenta.set(f.numero, c);
    }

    return {
      desde,
      hasta,
      total: codigos.reduce((suma, c) => suma + c.total, 0),
      operadores,
      codigos,
      resoluciones,
      categorizaciones,
      horas: Array.from({ length: 24 }, (_, hora) => ({
        hora,
        total: horas.find((h) => h.hora === hora)?.total ?? 0,
      })),
      cuentas: [...porCuenta.values()]
        .map((c) => ({
          ...c,
          resoluciones: c.resoluciones.sort((a, b) => b.total - a.total),
        }))
        .sort(
          (a, b) => b.total - a.total || a.numero.localeCompare(b.numero, 'es'),
        ),
    };
  }
}
