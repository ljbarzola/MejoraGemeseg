import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { PermissionsService } from '../../permissions/permissions.service';
import { SupervisionService } from './supervision.service';
import { aFechaUtc, aIsoFecha, hoyEcuador } from './supervision.util';

export const TITULO_AVISO_SIN_VISITA = 'Puestos sin visita de supervisión';
export const ENLACE_AVISO_SIN_VISITA = '/operaciones/supervision?pestana=cumplimiento';
const MS_DIA = 86_400_000;

/** La serie del tablero sigue al periodo: por día hasta 14 días, por semana hasta 92 y por mes en adelante. */
export function unidadDeSerie(n: number): 'dia' | 'semana' | 'mes' {
  return n <= 14 ? 'dia' : n <= 92 ? 'semana' : 'mes';
}

/** Tramos [inicio, fin] (ISO) que cubren del día `desde` hasta HOY (incluido, desde 2026-12-22); semanas de lunes a domingo y meses recortados al periodo. */
export function serieDelPeriodo(desde: string, hoy: string, n: number) {
  const unidad = unidadDeSerie(n);
  const finMs = aFechaUtc(hoy).getTime();
  const tramos: { inicio: string; fin: string; planificadas: number; cumplidas: number }[] = [];
  let t = aFechaUtc(desde).getTime();
  while (t <= finMs) {
    const d = new Date(t);
    let fin: number;
    if (unidad === 'dia') fin = t;
    else if (unidad === 'semana') fin = t + (6 - ((d.getUTCDay() + 6) % 7)) * MS_DIA;
    else fin = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0);
    fin = Math.min(fin, finMs);
    tramos.push({ inicio: aIsoFecha(new Date(t)), fin: aIsoFecha(new Date(fin)), planificadas: 0, cumplidas: 0 });
    t = fin + MS_DIA;
  }
  return tramos;
}

/**
 * Cumplimiento de la supervisión y avisos (2026-12-15).
 *  - Cumplimiento = visitas hechas ÷ visitas planeadas (de los cronogramas) en los últimos N días ya pasados; total y por supervisor.
 *  - Puestos sin visita: puestos con supervisor fijo que llevan N días o más sin ninguna visita (N configurable). Aviso a la campana
 *    de quienes escriben en Operaciones, una vez al día. Lo alimenta el Cloud Scheduler (`supervision-cron/avisos`) y, mientras
 *    no exista, se calcula al abrir Supervisión.
 */
@Injectable()
export class CumplimientoService {
  private readonly logger = new Logger(CumplimientoService.name);
  /** Empresa → último día en que ya se revisó y avisó desde la pantalla (evita repetir la consulta en cada carga). */
  private readonly revisadoHoy = new Map<number, string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly supervision: SupervisionService,
    private readonly notifications: NotificationsService,
    private readonly permissions: PermissionsService,
  ) {}

  async cumplimiento(companyId: number, dias = 30) {
    const n = Math.min(Math.max(Math.trunc(dias) || 30, 1), 183);
    const hoy = hoyEcuador();
    const hoyMs = aFechaUtc(hoy).getTime();
    // El periodo de N días incluye HOY: una visita registrada hoy ya cuenta (antes terminaba ayer y la de hoy no se veía).
    const desde = aIsoFecha(new Date(hoyMs - (n - 1) * MS_DIA));
    const desdeAnterior = aIsoFecha(new Date(hoyMs - (2 * n - 1) * MS_DIA));
    const [plan, visitas] = await Promise.all([
      this.prisma.$queryRaw<
        {
          puestoId: number;
          puesto: string;
          contrato: string | null;
          entidad: string | null;
          fecha: Date;
          guardiaId: number | null;
          userId: number | null;
          nombre: string | null;
          usuario: string | null;
        }[]
      >`
        SELECT p."puestoId", p."puestoNombre" AS puesto, ct."numero" AS contrato, e."nombre" AS entidad, d."fecha",
               p."supervisorGuardiaId" AS "guardiaId", p."supervisorUserId" AS "userId", p."supervisorNombre" AS nombre, u."fullName" AS usuario
          FROM "CPSupervisionPlanDia" d
          JOIN "CPSupervisionPunto" p ON p."id" = d."puntoId"
          JOIN "CPSupervisionCronograma" c ON c."id" = p."cronogramaId"
          LEFT JOIN "CPContrato" ct ON ct."id" = c."contratoId"
          LEFT JOIN "CPEntidadPublica" e ON e."id" = ct."entidadId"
          LEFT JOIN "User" u ON u."id" = p."supervisorUserId"
         WHERE c."companyId" = ${companyId} AND d."fecha" >= ${desdeAnterior}::date AND d."fecha" <= ${hoy}::date`,
      this.prisma.$queryRaw<{ puestoId: number; fecha: Date; estado: string | null; supervisor: string }[]>`
        SELECT v."puestoId", v."fecha", g."estado", v."supervisorNombre" AS supervisor FROM "CPSupervisionVisita" v
          LEFT JOIN "CPSupervisionVisitaGeo" g ON g."visitaId" = v."id"
         WHERE v."companyId" = ${companyId} AND v."fecha" >= ${desdeAnterior}::date AND v."fecha" <= ${hoy}::date`,
    ]);
    // Visitas por «puesto|día» con su ubicación (una visita fuera del puesto marca el día como «fuera»).
    const hechas = new Map<string, { fuera: boolean }>();
    for (const v of visitas) {
      const k = `${v.puestoId}|${aIsoFecha(v.fecha)}`;
      const h = hechas.get(k) ?? { fuera: false };
      if (v.estado === 'FUERA') h.fuera = true;
      hechas.set(k, h);
    }
    const pct = (a: number, b: number) => (b === 0 ? null : Math.round((a / b) * 100));
    const serie = serieDelPeriodo(desde, hoy, n);
    type Grupo = {
      clave: string;
      nombre: string;
      guardiaId: number | null;
      planificadas: number;
      cumplidas: number;
      fuera: number;
      puestos: Set<number>;
      faltas: Map<number, { puesto: string; dias: number }>;
    };
    const grupos = new Map<string, Grupo>();
    const faltantes: { puestoId: number; puesto: string; contrato: string | null; entidad: string | null; fecha: string; supervisor: string | null }[] = [];
    let planificadas = 0;
    let cumplidas = 0;
    // Visitas planeadas para hoy que aún no se hicieron: el día no ha terminado, así que no cuentan como faltas (se informan aparte).
    let pendientesHoy = 0;
    let planAnt = 0;
    let cumpAnt = 0;
    for (const f of plan) {
      const iso = aIsoFecha(f.fecha);
      const hecha = hechas.get(`${f.puestoId}|${iso}`);
      if (iso < desde) {
        planAnt++;
        if (hecha) cumpAnt++;
        continue;
      }
      if (iso === hoy && !hecha) {
        pendientesHoy++;
        continue;
      }
      const b = serie.find((x) => iso >= x.inicio && iso <= x.fin);
      if (b) {
        b.planificadas++;
        if (hecha) b.cumplidas++;
      }
      const nombre = (f.usuario || f.nombre || '').trim();
      const clave = f.guardiaId ? `g${f.guardiaId}` : f.userId ? `u${f.userId}` : nombre ? `n${nombre.toLowerCase()}` : 'sin';
      const g = grupos.get(clave) ?? {
        clave,
        nombre: nombre || 'Sin supervisor asignado',
        guardiaId: f.guardiaId,
        planificadas: 0,
        cumplidas: 0,
        fuera: 0,
        puestos: new Set<number>(),
        faltas: new Map(),
      };
      g.planificadas++;
      g.puestos.add(f.puestoId);
      planificadas++;
      if (hecha) {
        g.cumplidas++;
        cumplidas++;
        if (hecha.fuera) g.fuera++;
      } else {
        const fa = g.faltas.get(f.puestoId) ?? { puesto: f.puesto, dias: 0 };
        fa.dias++;
        g.faltas.set(f.puestoId, fa);
        faltantes.push({ puestoId: f.puestoId, puesto: f.puesto, contrato: f.contrato, entidad: f.entidad, fecha: iso, supervisor: nombre || null });
      }
      grupos.set(clave, g);
    }
    // Dónde estaba el supervisor al registrar las visitas del periodo, y quiénes en cada caso.
    const ubicaciones = { DENTRO: 0, FUERA: 0, SIN_REFERENCIA: 0, SIN_UBICACION: 0 };
    const quienes: Record<keyof typeof ubicaciones, Map<string, number>> = {
      DENTRO: new Map(),
      FUERA: new Map(),
      SIN_REFERENCIA: new Map(),
      SIN_UBICACION: new Map(),
    };
    let visitasPeriodo = 0;
    for (const v of visitas) {
      if (aIsoFecha(v.fecha) < desde) continue;
      visitasPeriodo++;
      const e = (v.estado ?? 'SIN_UBICACION') as keyof typeof ubicaciones;
      if (!(e in ubicaciones)) continue;
      ubicaciones[e]++;
      quienes[e].set(v.supervisor, (quienes[e].get(v.supervisor) ?? 0) + 1);
    }
    const top = (m: Map<string, number>) =>
      [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([nombre, n]) => ({ nombre, n }));
    const sin = await this.puestosSinVisita(companyId);
    faltantes.sort((a, b) => b.fecha.localeCompare(a.fecha) || a.puesto.localeCompare(b.puesto));
    return {
      desde,
      hasta: hoy,
      pendientesHoy,
      dias: n,
      total: { planificadas, cumplidas, sinVisita: planificadas - cumplidas, cumplimiento: pct(cumplidas, planificadas) },
      anterior: { planificadas: planAnt, cumplidas: cumpAnt, cumplimiento: pct(cumpAnt, planAnt) },
      porSupervisor: [...grupos.values()]
        .map((g) => ({
          clave: g.clave,
          nombre: g.nombre,
          guardiaId: g.guardiaId,
          planificadas: g.planificadas,
          cumplidas: g.cumplidas,
          sinVisita: g.planificadas - g.cumplidas,
          fuera: g.fuera,
          puestos: g.puestos.size,
          cumplimiento: pct(g.cumplidas, g.planificadas),
          faltas: [...g.faltas.values()].sort((a, b) => b.dias - a.dias || a.puesto.localeCompare(b.puesto)).slice(0, 5),
        }))
        .sort((a, b) => (a.cumplimiento ?? 101) - (b.cumplimiento ?? 101) || a.nombre.localeCompare(b.nombre)),
      serie: { unidad: unidadDeSerie(n), puntos: serie.map((x) => ({ ...x, cumplimiento: pct(x.cumplidas, x.planificadas) })) },
      visitas: {
        total: visitasPeriodo,
        ubicaciones,
        quienes: { DENTRO: top(quienes.DENTRO), FUERA: top(quienes.FUERA), SIN_REFERENCIA: top(quienes.SIN_REFERENCIA), SIN_UBICACION: top(quienes.SIN_UBICACION) },
      },
      faltantes,
      puestosSinVisita: sin,
    };
  }

  /** Puestos con supervisor fijo sin visitas en los últimos N días (N de los ajustes; la última visita puede ser de cualquiera). */
  async puestosSinVisita(companyId: number) {
    const cfg = await this.supervision.config(companyId);
    const hoy = hoyEcuador();
    const filas = await this.prisma.$queryRaw<
      { puestoId: number; puesto: string; contrato: string; entidad: string; supervisor: string | null; ultima: Date | null }[]
    >`
      SELECT ps."id" AS "puestoId", ps."nombre" AS puesto, ct."numero" AS contrato, e."nombre" AS entidad,
             (SELECT g."nombre" FROM "CPSupervisorPuesto" sp JOIN "OpGuardia" g ON g."id" = sp."opGuardiaId"
               WHERE sp."puestoId" = ps."id" AND g."activo" = true ORDER BY (sp."rol" = 'TITULAR') DESC, sp."id" LIMIT 1) AS supervisor,
             (SELECT MAX(v."fecha") FROM "CPSupervisionVisita" v WHERE v."puestoId" = ps."id") AS ultima
        FROM "CPPuestoServicio" ps
        JOIN "CPContrato" ct ON ct."id" = ps."contratoId"
        JOIN "CPEntidadPublica" e ON e."id" = ct."entidadId"
       WHERE ps."companyId" = ${companyId} AND ct."estado" = 'ACTIVO' AND e."archivada" = false
         AND EXISTS (SELECT 1 FROM "CPSupervisorPuesto" sp JOIN "OpGuardia" g ON g."id" = sp."opGuardiaId"
                      WHERE sp."puestoId" = ps."id" AND g."activo" = true)
       ORDER BY e."nombre", ps."nombre"`;
    const limite = new Date(aFechaUtc(hoy).getTime() - (cfg.diasSinVisita - 1) * MS_DIA);
    const lista = filas
      .filter((f) => !f.ultima || f.ultima < limite)
      .map((f) => ({
        puestoId: f.puestoId,
        puesto: f.puesto,
        contrato: f.contrato,
        entidad: f.entidad,
        supervisor: f.supervisor,
        ultimaVisita: f.ultima ? aIsoFecha(f.ultima) : null,
        diasSin: f.ultima ? Math.round((aFechaUtc(hoy).getTime() - f.ultima.getTime()) / MS_DIA) : null,
      }))
      .sort((a, b) => (b.diasSin ?? 9999) - (a.diasSin ?? 9999) || a.puesto.localeCompare(b.puesto));
    return { dias: cfg.diasSinVisita, avisosActivos: cfg.avisosActivos, total: filas.length, lista };
  }

  /** Avisa a quienes escriben en Operaciones (una vez al día por persona). Devuelve cuántos avisos nuevos dejó. */
  async avisar(companyId: number, opciones: { dryRun?: boolean } = {}): Promise<{ puestos: number; avisos: number }> {
    const sin = await this.puestosSinVisita(companyId);
    if (!sin.avisosActivos || sin.lista.length === 0) return { puestos: sin.lista.length, avisos: 0 };
    const destinatarios = await this.permissions.getCompanyUserIdsWithWriteAccess(companyId, 'OPERACIONES');
    if (opciones.dryRun || destinatarios.length === 0) return { puestos: sin.lista.length, avisos: 0 };
    const nombres = sin.lista.slice(0, 3).map((p) => `${p.puesto} (${p.entidad})`).join(', ');
    const mensaje =
      `${sin.lista.length} ${sin.lista.length === 1 ? 'puesto lleva' : 'puestos llevan'} ${sin.dias} ${sin.dias === 1 ? 'día' : 'días'} o más sin visita de supervisión` +
      ` (${nombres}${sin.lista.length > 3 ? ' y otros' : ''}).`;
    const desde = new Date(aFechaUtc(hoyEcuador()).getTime() + 5 * 3_600_000);
    let avisos = 0;
    for (const userId of destinatarios) {
      const ya = await this.prisma.notification.findFirst({
        where: { userId, companyId, title: TITULO_AVISO_SIN_VISITA, createdAt: { gte: desde } },
        select: { id: true },
      });
      if (ya) continue;
      try {
        await this.notifications.create({ userId, companyId, title: TITULO_AVISO_SIN_VISITA, message: mensaje, link: ENLACE_AVISO_SIN_VISITA });
        avisos++;
      } catch (err) {
        this.logger.warn(`No se pudo avisar al usuario ${userId}: ${(err as Error).message}`);
      }
    }
    return { puestos: sin.lista.length, avisos };
  }

  /** Desde la pantalla: revisa y avisa como mucho una vez al día por empresa (el Cloud Scheduler hace lo mismo todos los días). */
  async avisarSiToca(companyId: number) {
    const hoy = hoyEcuador();
    if (this.revisadoHoy.get(companyId) === hoy) return;
    this.revisadoHoy.set(companyId, hoy);
    try {
      await this.avisar(companyId);
    } catch (err) {
      this.logger.warn(`No se pudieron revisar los puestos sin visita: ${(err as Error).message}`);
    }
  }

  /** Empresas con puestos fijos asignados (las que usan el aviso). Para el cron. */
  async avisarTodas(opciones: { dryRun?: boolean } = {}) {
    const empresas = await this.prisma.$queryRaw<{ companyId: number }[]>`SELECT DISTINCT "companyId" FROM "CPSupervisorPuesto"`;
    const resultados: { companyId: number; puestos: number; avisos: number }[] = [];
    for (const { companyId } of empresas) {
      try {
        resultados.push({ companyId, ...(await this.avisar(companyId, opciones)) });
      } catch (err) {
        this.logger.error(`Aviso de supervisión: falló la empresa ${companyId}: ${(err as Error).message}`);
      }
    }
    return { fecha: hoyEcuador(), empresas: resultados };
  }
}
