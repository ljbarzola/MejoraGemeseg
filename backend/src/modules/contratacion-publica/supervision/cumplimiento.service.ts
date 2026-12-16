import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { PermissionsService } from '../../permissions/permissions.service';
import { SupervisionService } from './supervision.service';
import { aFechaUtc, aIsoFecha, hoyEcuador } from './supervision.util';

export const TITULO_AVISO_SIN_VISITA = 'Puestos sin visita de supervisión';
export const ENLACE_AVISO_SIN_VISITA = '/operaciones/supervision?pestana=cumplimiento';
const MS_DIA = 86_400_000;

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
    const n = Math.min(Math.max(Math.trunc(dias) || 30, 1), 92);
    const hoy = hoyEcuador();
    const hoyMs = aFechaUtc(hoy).getTime();
    const desde = aIsoFecha(new Date(hoyMs - n * MS_DIA));
    const desdeAnterior = aIsoFecha(new Date(hoyMs - 2 * n * MS_DIA));
    // Evolución: 12 semanas (lunes a domingo) y 6 meses hasta ayer, sin importar el periodo elegido.
    const lunesActual = hoyMs - ((new Date(hoyMs).getUTCDay() + 6) % 7) * MS_DIA;
    const inicioSemanas = lunesActual - 11 * 7 * MS_DIA;
    const h = new Date(hoyMs);
    const inicioMeses = Date.UTC(h.getUTCFullYear(), h.getUTCMonth() - 5, 1);
    const inicio = aIsoFecha(new Date(Math.min(aFechaUtc(desdeAnterior).getTime(), inicioSemanas, inicioMeses)));
    const [plan, visitas] = await Promise.all([
      this.prisma.$queryRaw<
        { puestoId: number; fecha: Date; guardiaId: number | null; userId: number | null; nombre: string | null; usuario: string | null }[]
      >`
        SELECT p."puestoId", d."fecha", p."supervisorGuardiaId" AS "guardiaId", p."supervisorUserId" AS "userId", p."supervisorNombre" AS nombre, u."fullName" AS usuario
          FROM "CPSupervisionPlanDia" d
          JOIN "CPSupervisionPunto" p ON p."id" = d."puntoId"
          JOIN "CPSupervisionCronograma" c ON c."id" = p."cronogramaId"
          LEFT JOIN "User" u ON u."id" = p."supervisorUserId"
         WHERE c."companyId" = ${companyId} AND d."fecha" >= ${inicio}::date AND d."fecha" < ${hoy}::date`,
      this.prisma.$queryRaw<{ puestoId: number; fecha: Date; estado: string | null }[]>`
        SELECT v."puestoId", v."fecha", g."estado" FROM "CPSupervisionVisita" v
          LEFT JOIN "CPSupervisionVisitaGeo" g ON g."visitaId" = v."id"
         WHERE v."companyId" = ${companyId} AND v."fecha" >= ${inicio}::date AND v."fecha" < ${hoy}::date`,
    ]);
    const hechas = new Set(visitas.map((v) => `${v.puestoId}|${aIsoFecha(v.fecha)}`));
    const pct = (a: number, b: number) => (b === 0 ? null : Math.round((a / b) * 100));
    const grupos = new Map<string, { clave: string; nombre: string; guardiaId: number | null; planificadas: number; cumplidas: number }>();
    const semanas = Array.from({ length: 12 }, (_, i) => ({ inicio: aIsoFecha(new Date(inicioSemanas + i * 7 * MS_DIA)), planificadas: 0, cumplidas: 0 }));
    const meses = Array.from({ length: 6 }, (_, i) => ({
      mes: aIsoFecha(new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth() - 5 + i, 1))).slice(0, 7),
      planificadas: 0,
      cumplidas: 0,
    }));
    let planificadas = 0;
    let cumplidas = 0;
    let planAnt = 0;
    let cumpAnt = 0;
    for (const f of plan) {
      const iso = aIsoFecha(f.fecha);
      const ok = hechas.has(`${f.puestoId}|${iso}`);
      const s = Math.floor((f.fecha.getTime() - inicioSemanas) / (7 * MS_DIA));
      if (s >= 0 && s < 12) {
        semanas[s].planificadas++;
        if (ok) semanas[s].cumplidas++;
      }
      const m = meses.find((x) => x.mes === iso.slice(0, 7));
      if (m) {
        m.planificadas++;
        if (ok) m.cumplidas++;
      }
      if (iso >= desdeAnterior && iso < desde) {
        planAnt++;
        if (ok) cumpAnt++;
      }
      if (iso < desde) continue;
      const nombre = (f.usuario || f.nombre || '').trim() || 'Sin supervisor asignado';
      const clave = f.guardiaId ? `g${f.guardiaId}` : f.userId ? `u${f.userId}` : f.nombre?.trim() ? `n${f.nombre.trim().toLowerCase()}` : 'sin';
      const g = grupos.get(clave) ?? { clave, nombre, guardiaId: f.guardiaId, planificadas: 0, cumplidas: 0 };
      g.planificadas++;
      planificadas++;
      if (ok) {
        g.cumplidas++;
        cumplidas++;
      }
      grupos.set(clave, g);
    }
    // Dónde estaba el supervisor al registrar las visitas del periodo.
    const ubicaciones = { DENTRO: 0, FUERA: 0, SIN_REFERENCIA: 0, SIN_UBICACION: 0 };
    let visitasPeriodo = 0;
    for (const v of visitas) {
      if (aIsoFecha(v.fecha) < desde) continue;
      visitasPeriodo++;
      const e = (v.estado ?? 'SIN_UBICACION') as keyof typeof ubicaciones;
      if (e in ubicaciones) ubicaciones[e]++;
    }
    const sin = await this.puestosSinVisita(companyId);
    return {
      desde,
      hasta: aIsoFecha(new Date(hoyMs - MS_DIA)),
      dias: n,
      total: { planificadas, cumplidas, sinVisita: planificadas - cumplidas, cumplimiento: pct(cumplidas, planificadas) },
      anterior: { planificadas: planAnt, cumplidas: cumpAnt, cumplimiento: pct(cumpAnt, planAnt) },
      porSupervisor: [...grupos.values()]
        .map((g) => ({ ...g, sinVisita: g.planificadas - g.cumplidas, cumplimiento: pct(g.cumplidas, g.planificadas) }))
        .sort((a, b) => (a.cumplimiento ?? 101) - (b.cumplimiento ?? 101) || a.nombre.localeCompare(b.nombre)),
      evolucion: {
        semanas: semanas.map((x) => ({ ...x, fin: aIsoFecha(new Date(aFechaUtc(x.inicio).getTime() + 6 * MS_DIA)), cumplimiento: pct(x.cumplidas, x.planificadas) })),
        meses: meses.map((x) => ({ ...x, cumplimiento: pct(x.cumplidas, x.planificadas) })),
      },
      visitas: { total: visitasPeriodo, ubicaciones },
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
