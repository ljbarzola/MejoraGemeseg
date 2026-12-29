import { BadRequestException, Injectable, Optional } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  calcularEstadoContrato,
  hoyEcuador,
  parseDiaContrato,
  type EstadoContrato,
} from './agreement-status.util';
import { type CicloVida } from './client-lifecycle.util';
import { VentasCicloService } from './ventas-ciclo.service';
import {
  conversionEmbudo,
  diasEntre,
  resumirMuestra,
} from './ventas-metricas.util';
import { ETAPA_GANADA } from './stage-outcome.util';
import { KINDS_MOTIVO_PERDIDA, MOTIVO_SIN_INFORMACION } from './motivo-perdida.util';
import {
  AGRUPACIONES_EMBUDO,
  canalDeClic,
  clavesCualificadas,
  cotizoOportunidad,
  embudoUnico,
  faseMarketing,
  serviciosDelEmbudo,
  ciudadesDelEmbudo,
  type AgruparEmbudo,
  type ClicParaEmbudo,
  type ContactoParaEmbudo,
  type FaseMarketing,
  type OrigenEmbudo,
} from './ventas-marketing.util';
import { VentasWhatsappClicsService, type ClicDeLead } from './ventas-whatsapp-clics.service';
import { ciudadDeNumero, responsableDe } from './whatsapp-clics.util';
import { ETIQUETA_KIND, MOTIVO_KINDS } from './ventas-motivos.service';
import { agruparMapa, vistaValida } from './ventas-mapa.util';
import { rangoDiasEcuador } from './fecha-llegada.util';
import { Prisma } from '@prisma/client';
import { armarSegmento, intersectar, type FiltrosSegmento, type Segmento } from './ventas-segmento.util';

// Desde cuándo existe el historial de cambios de etapa (SalesClientStageChange
// empezó a guardarse ese día). Lo anterior se mide solo cuando hay datos
// completos y el tablero lo dice: «medido en N de M».
export const FECHA_INICIO_HISTORIAL = '2026-09-30';

const DIA_MS = 24 * 60 * 60 * 1000;
const HORAS_ECUADOR_MS = 5 * 60 * 60 * 1000;
const dia = (d: Date) => d.toISOString().slice(0, 10);
// El día de Ecuador (UTC-5) de un instante: lo que muestran las columnas «Llegó», «Creado»... de las listas.
const diaEc = (d: Date) => dia(new Date(d.getTime() - HORAS_ECUADOR_MS));
const diaUtc = (s: string) => new Date(`${s}T00:00:00.000Z`);
const sumarDiasStr = (s: string, n: number) =>
  dia(new Date(diaUtc(s).getTime() + n * DIA_MS));

// Lunes (UTC) de la semana de un día 'YYYY-MM-DD'.
function lunesDe(s: string): string {
  const d = diaUtc(s);
  const dow = (d.getUTCDay() + 6) % 7;
  return dia(new Date(d.getTime() - dow * DIA_MS));
}

const VIGENTES: EstadoContrato[] = ['VIGENTE', 'POR_VENCER', 'POR_INICIAR'];

// A quién se miran las cifras. Todo el que tiene acceso a Ventas puede elegir «toda la empresa» (es solo lectura de
// cifras y el Resumen del Dashboard ya funcionaba así); elegir a OTRO vendedor es solo de ADMIN y MANAGER. Sin elegir
// nada, un empleado ve lo suyo y un ADMIN/MANAGER ve a toda la empresa. Antes un empleado veía estas pestañas
// siempre en 0 aunque eligiera «toda la empresa», mientras el Resumen sí le mostraba datos (2026-10-21).
export interface AlcanceAnalitica {
  userId: number;
  role: string;
  alcance?: string; // 'mine' | 'all' | id de un vendedor
  // Filtros del Dashboard (2026-11-17): tipo de negocio, público/privado, servicio, provincia y ciudad.
  filtros?: FiltrosSegmento;
}

@Injectable()
export class VentasAnaliticaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ciclos: VentasCicloService,
    // Opcional para no romper quien arma este servicio a mano (pruebas): sin él no hay tramo de WhatsApp.
    @Optional() private readonly clics?: VentasWhatsappClicsService,
  ) {}

  private requireCompany(companyId: number | null): number {
    if (!companyId) throw new BadRequestException('Se requiere una empresa');
    return companyId;
  }

  // null = toda la empresa; número = solo lo de ese vendedor.
  private vendedor(a: AlcanceAnalitica): number | null {
    const privilegiado = a.role === 'ADMIN' || a.role === 'MANAGER';
    if (a.alcance === 'all') return null;
    if (a.alcance === 'mine') return a.userId;
    if (!privilegiado) return a.userId; // sin elegir, o pidiendo a otra persona: solo lo suyo
    if (!a.alcance) return null;
    const id = Number(a.alcance);
    return Number.isInteger(id) && id > 0 ? id : null;
  }

  // Periodo del tablero (2026-10-28): UN solo periodo para todas las pestañas. Sin fechas, es el mes en curso
  // (del 1 a hoy; el «Este mes» del frontend va hasta el último día desde 2026-12-28). Los días son los de Ecuador (UTC-5):
  // `desde` y `hastaFin` son INSTANTES (inicio del primer día y último milisegundo del último, hora de Ecuador),
  // para comparar contra columnas con hora (receivedAt, createdAt...); `desdeStr`/`hastaStr` son los días tal cual,
  // para columnas de solo-día (inicio y fin de los contratos).
  private rango(desde?: string, hasta?: string, diasPorDefecto?: number) {
    const hoy = hoyEcuador();
    const fin = hasta ? parseDiaContrato(hasta) : diaUtc(hoy);
    if (hasta && !fin) throw new BadRequestException('La fecha «hasta» no es válida.');
    const ini = desde
      ? parseDiaContrato(desde)
      : diaUtc(diasPorDefecto === undefined ? `${hoy.slice(0, 8)}01` : sumarDiasStr(hoy, -diasPorDefecto));
    if (desde && !ini) throw new BadRequestException('La fecha «desde» no es válida.');
    if (ini!.getTime() > fin!.getTime()) {
      throw new BadRequestException('La fecha «desde» no puede ser posterior a «hasta».');
    }
    // `hasta` incluye todo ese día.
    return {
      desde: new Date(ini!.getTime() + HORAS_ECUADOR_MS),
      hasta: fin!,
      hastaFin: new Date(fin!.getTime() + DIA_MS + HORAS_ECUADOR_MS - 1),
      desdeStr: dia(ini!),
      hastaStr: dia(fin!),
    };
  }

  // Las empresas o personas «de» un vendedor: las que tienen una oportunidad a su nombre, más las que aún traen su
  // nombre del sistema anterior. Desde 2026-10-16 el responsable es de la OPORTUNIDAD; mirar solo el de la
  // empresa dejaba la cartera de un vendedor casi vacía aunque llevara oportunidades. Es la misma regla del
  // Resumen del Dashboard (VentasClientesService.getDashboard).
  private async idsClientes(companyId: number, vendedor: number | null) {
    if (vendedor === null) return null;
    const cs = await this.prisma.salesClient.findMany({
      where: {
        companyId,
        OR: [{ assignedUserId: vendedor }, { opportunities: { some: { assignedUserId: vendedor } } }],
      },
      select: { id: true },
    });
    return cs.map((c) => c.id);
  }

  /** Segmento de los filtros del Dashboard (vacío si no hay filtros). */
  private segmento(cid: number, a: AlcanceAnalitica): Promise<Segmento> {
    return armarSegmento(this.prisma, cid, a.filtros);
  }

  /** Empresas o personas del alcance Y de los filtros del Dashboard (null = todas). */
  private async idsConFiltros(cid: number, a: AlcanceAnalitica, seg: Segmento) {
    return intersectar(await this.idsClientes(cid, this.vendedor(a)), seg.clientes);
  }

  /** Ids de las empresas o personas del alcance (null = toda la empresa). Los usan las pantallas a las que lleva el Dashboard. */
  async clientesDelAlcance(companyId: number | null, a: AlcanceAnalitica): Promise<{ ids: number[] | null }> {
    const cid = this.requireCompany(companyId);
    return { ids: await this.idsClientes(cid, this.vendedor(a)) };
  }

  // ---------------------------------------------------------------------
  // Cartera y contratos
  // ---------------------------------------------------------------------

  // Con periodo (desde/hasta, lo que manda el Dashboard) cada cifra usa la fecha que le corresponde:
  //  · Clientes por relación: las empresas o personas REGISTRADAS en el Directorio en el periodo (su relación de hoy).
  //  · Contratos y Servicios más contratados: los contratos que estuvieron en pie en algún momento del periodo
  //    (se solapan con él), con su estado de hoy. En Servicios una renovación no cuenta doble con el contrato que reemplaza.
  //  · Bajas y reducciones: las que ocurrieron en el periodo (fin de cobertura / fecha del motivo registrado).
  //  · «Renovaciones próximas» y «Vencidos sin renovar» son de HOY: no dependen del periodo.
  // Sin periodo (la investigación del Agente de Ventas pide la foto completa) todo es la foto de hoy: Directorio
  // entero, todos los contratos, reducciones de los últimos 90 días y bajas del mes en curso.
  async cartera(companyId: number | null, a: AlcanceAnalitica, desdeRaw?: string, hastaRaw?: string) {
    const cid = this.requireCompany(companyId);
    const ids = await this.idsConFiltros(cid, a, await this.segmento(cid, a));
    const filtroCliente = ids ? { in: ids } : undefined;
    const hoy = hoyEcuador();
    const hoyD = diaUtc(hoy);
    const conPeriodo = !!(desdeRaw || hastaRaw);
    const per = conPeriodo ? this.rango(desdeRaw, hastaRaw) : null;
    const reduccionesDesde = per ? per.desde : new Date(hoyD.getTime() - 90 * DIA_MS);
    const reduccionesHasta = per ? per.hastaFin : undefined;

    const [clientes, contratos, entradas, reducciones, ciclos] = await Promise.all([
      this.prisma.salesClient.findMany({
        where: { companyId: cid, ...(filtroCliente ? { id: filtroCliente } : {}) },
        select: { id: true, name: true, createdAt: true },
      }),
      this.prisma.salesAgreement.findMany({
        // Las ventas únicas no vencen ni se renuevan: no entran en estas cifras.
        where: { companyId: cid, kind: { not: 'PRODUCTO' }, ...(filtroCliente ? { salesClientId: filtroCliente } : {}) },
        include: { services: { include: { service: { select: { id: true, name: true } } } } },
      }),
      this.prisma.salesReasonEntry.findMany({
        where: {
          companyId: cid,
          kind: { in: ['CONTRATO_CANCELADO', 'CONTRATO_NO_RENOVADO'] },
          agreementId: { not: null },
        },
        orderBy: { createdAt: 'desc' },
        select: { agreementId: true, reasonLabel: true },
      }),
      this.prisma.salesReasonEntry.findMany({
        where: {
          companyId: cid,
          kind: 'CONTRATO_REDUCCION',
          createdAt: { gte: reduccionesDesde, ...(reduccionesHasta ? { lte: reduccionesHasta } : {}) },
          ...(filtroCliente ? { salesClientId: filtroCliente } : {}),
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true, salesClientId: true, reasonLabel: true, source: true, detail: true, createdAt: true },
      }),
      this.ciclos.calcular(cid, ids ?? undefined),
    ]);

    const nombre = new Map(clientes.map((c) => [c.id, c.name]));
    const motivoCierre = new Map<number, string>();
    for (const e of entradas) {
      if (e.agreementId && !motivoCierre.has(e.agreementId)) motivoCierre.set(e.agreementId, e.reasonLabel);
    }

    // ---- ciclo de vida ----
    const porCiclo: Record<CicloVida, number> = {
      SOLO_DATOS: 0, PROSPECTO: 0, CLIENTE: 0, EN_RIESGO: 0, EX_CLIENTE: 0, PERDIDO: 0,
    };
    const registradosEnPeriodo = clientes.filter(
      (c) => !per || (c.createdAt >= per.desde && c.createdAt <= per.hastaFin),
    );
    for (const c of registradosEnPeriodo) {
      const rel = ciclos.get(c.id);
      if (rel) porCiclo[rel.ciclo]++;
    }

    // ---- contratos ----
    // Todos (con su estado de hoy): de aquí salen las cifras «de hoy» (renovaciones próximas, vencidos sin renovar).
    const conEstado = contratos.map((c) => ({ c, estado: calcularEstadoContrato(c) }));
    // Los del periodo: los que estuvieron en pie en algún momento de él (un cancelado cubre hasta su cancelación).
    const estuvoEnPie = (c: (typeof contratos)[number]) => {
      if (!per) return true;
      if (dia(c.startDate) > per.hastaStr) return false;
      const fin = c.status === 'CANCELADO' ? dia(c.cancelledAt ?? c.startDate) : c.endDate ? dia(c.endDate) : null;
      return fin === null || fin >= per.desdeStr;
    };
    const delPeriodo = conEstado.filter((x) => estuvoEnPie(x.c));
    const vigentes = delPeriodo.filter((x) => VIGENTES.includes(x.estado));
    const enCurso = delPeriodo.filter((x) => x.estado === 'VIGENTE' || x.estado === 'POR_VENCER');
    const valorMensual = enCurso.reduce((s, x) => s + (x.c.monthlyValue ? Number(x.c.monthlyValue) : 0), 0);
    const sinValor = enCurso.filter((x) => x.c.monthlyValue === null).length;

    // ---- renovaciones próximas ----
    const diasHasta = (fin: Date) => Math.round((fin.getTime() - hoyD.getTime()) / DIA_MS);
    // Son de HOY: salen de todos los contratos en curso, no solo de los del periodo.
    const proximas = conEstado
      .filter((x) => x.estado === 'VIGENTE' || x.estado === 'POR_VENCER')
      .filter((x) => x.c.endDate && diasHasta(x.c.endDate) >= 0 && diasHasta(x.c.endDate) <= 90)
      .map((x) => ({
        id: x.c.id,
        clienteId: x.c.salesClientId,
        cliente: nombre.get(x.c.salesClientId) ?? '—',
        titulo: x.c.title,
        fin: dia(x.c.endDate!),
        dias: diasHasta(x.c.endDate!),
        valorMensual: x.c.monthlyValue === null ? null : Number(x.c.monthlyValue),
      }))
      .sort((p, q) => p.dias - q.dias);
    const renovaciones = {
      d30: proximas.filter((p) => p.dias <= 30).length,
      d60: proximas.filter((p) => p.dias <= 60).length,
      d90: proximas.length,
      proximas: proximas.slice(0, 15),
    };

    // ---- vencidos sin renovar ----
    const vencidos = conEstado
      .filter((x) => x.estado === 'VENCIDO')
      .map((x) => {
        const diasVencido = -diasHasta(x.c.endDate!);
        return {
          id: x.c.id,
          clienteId: x.c.salesClientId,
          cliente: nombre.get(x.c.salesClientId) ?? '—',
          titulo: x.c.title,
          fin: dia(x.c.endDate!),
          diasVencido,
          enGracia: diasVencido <= x.c.graceDays,
          valorMensual: x.c.monthlyValue === null ? null : Number(x.c.monthlyValue),
          motivoCierre: motivoCierre.get(x.c.id) ?? null,
        };
      })
      .sort((p, q) => p.diasVencido - q.diasVencido);

    // ---- servicios y venta cruzada ----
    const porServicio = new Map<string, { contratos: number; clientes: Set<number> }>();
    const serviciosPorCliente = new Map<number, Set<number>>();
    // Un contrato renovado dentro del periodo no cuenta doble: se omite el que reemplaza la renovación que también cae en él.
    const reemplazados = new Set(delPeriodo.map((x) => x.c.renewedFromId).filter((id): id is number => id !== null));
    for (const x of delPeriodo.filter((y) => !reemplazados.has(y.c.id))) {
      for (const s of x.c.services) {
        const e = porServicio.get(s.service.name) ?? { contratos: 0, clientes: new Set<number>() };
        e.contratos++;
        e.clientes.add(x.c.salesClientId);
        porServicio.set(s.service.name, e);
        const set = serviciosPorCliente.get(x.c.salesClientId) ?? new Set<number>();
        set.add(s.service.id);
        serviciosPorCliente.set(x.c.salesClientId, set);
      }
    }
    const masContratados = [...porServicio.entries()]
      .map(([servicio, e]) => ({ servicio, contratos: e.contratos, clientes: e.clientes.size }))
      .sort((p, q) => q.contratos - p.contratos)
      .slice(0, 10);
    const conUno = [...serviciosPorCliente.values()].filter((s) => s.size === 1).length;
    const conVarios = [...serviciosPorCliente.values()].filter((s) => s.size > 1).length;

    // ---- bajas: clientes cuya cobertura terminó dentro del periodo (sin periodo, en el mes en curso) ----
    const bajasDesde = per ? per.desdeStr : `${hoy.slice(0, 8)}01`;
    const bajasHasta = per ? per.hastaStr : hoy;
    const bajas = this.bajasDeClientes(contratos, hoy).filter(
      (b) => b.fin >= bajasDesde && b.fin <= bajasHasta && b.fin < hoy,
    );

    return {
      ciclo: { ...porCiclo, total: registradosEnPeriodo.length },
      contratos: {
        vigentes: vigentes.length,
        porVencer: delPeriodo.filter((x) => x.estado === 'POR_VENCER').length,
        vencidosSinRenovar: delPeriodo.filter((x) => x.estado === 'VENCIDO').length,
        cancelados: delPeriodo.filter((x) => x.estado === 'CANCELADO').length,
        valorMensualVigente: valorMensual,
        sinValor,
      },
      renovaciones,
      vencidos: vencidos.slice(0, 30),
      servicios: { masContratados, clientesConUnServicio: conUno, clientesConVarios: conVarios },
      reducciones: {
        total: reducciones.length,
        recientes: reducciones.slice(0, 10).map((r) => ({
          id: r.id,
          cliente: r.salesClientId ? (nombre.get(r.salesClientId) ?? '—') : '—',
          motivo: r.reasonLabel,
          source: r.source,
          detail: r.detail,
          fecha: dia(r.createdAt),
        })),
      },
      bajas: {
        total: bajas.length,
        clientes: bajas.slice(0, 10).map((b) => ({
          id: b.clienteId,
          cliente: nombre.get(b.clienteId) ?? '—',
          fin: b.fin,
        })),
      },
      hoy,
    };
  }

  // Fin de la cobertura continua de cada cliente: el último día que tuvo algún
  // contrato en pie (un contrato cancelado cubre hasta su fecha de cancelación;
  // uno sin fecha de fin no termina nunca). Solo devuelve a los clientes que ya
  // no están cubiertos hoy.
  private bajasDeClientes(
    contratos: { salesClientId: number; status: string; startDate: Date; endDate: Date | null; cancelledAt: Date | null }[],
    hoy: string,
  ): { clienteId: number; fin: string }[] {
    const finPorCliente = new Map<number, string | 'SIN_FIN'>();
    for (const c of contratos) {
      let fin: string | 'SIN_FIN';
      if (c.status === 'CANCELADO') fin = dia(c.cancelledAt ?? c.startDate);
      else fin = c.endDate ? dia(c.endDate) : 'SIN_FIN';
      const actual = finPorCliente.get(c.salesClientId);
      if (actual === 'SIN_FIN') continue;
      if (fin === 'SIN_FIN' || !actual || fin > actual) finPorCliente.set(c.salesClientId, fin);
    }
    return [...finPorCliente.entries()]
      .filter(([, fin]) => fin !== 'SIN_FIN' && fin < hoy)
      .map(([clienteId, fin]) => ({ clienteId, fin: fin as string }));
  }

  // ---------------------------------------------------------------------
  // Retención (en clientes y en dinero) y % de renovación
  // ---------------------------------------------------------------------

  async retencion(
    companyId: number | null,
    a: AlcanceAnalitica,
    desdeRaw?: string,
    hastaRaw?: string,
  ) {
    const cid = this.requireCompany(companyId);
    const r = this.rango(desdeRaw, hastaRaw);
    const ids = await this.idsConFiltros(cid, a, await this.segmento(cid, a));
    const contratos = await this.prisma.salesAgreement.findMany({
      where: { companyId: cid, kind: { not: 'PRODUCTO' }, ...(ids ? { salesClientId: { in: ids } } : {}) },
    });

    // ¿El contrato cubre ese día? (cancelado: hasta su fecha de cancelación)
    const cubre = (c: (typeof contratos)[number], d: string) => {
      if (dia(c.startDate) > d) return false;
      if (c.status === 'CANCELADO') return d <= dia(c.cancelledAt ?? c.startDate);
      return !c.endDate || dia(c.endDate) >= d;
    };
    const valor = (c: (typeof contratos)[number]) => (c.monthlyValue === null ? null : Number(c.monthlyValue));

    // Cohorte: clientes cubiertos al inicio del periodo.
    const cohorte = new Map<number, typeof contratos>();
    for (const c of contratos) {
      if (cubre(c, r.desdeStr)) cohorte.set(c.salesClientId, [...(cohorte.get(c.salesClientId) ?? []), c]);
    }
    let mrr0 = 0;
    let mrr1 = 0;
    let retenidoBruto = 0;
    let sinValorEnCohorte = 0;
    let clientesRetenidos = 0;
    // «Este mes» llega hasta el último día: la retención se mide como está hoy, no contra un fin que aún no pasa.
    const corte = r.hastaStr < hoyEcuador() ? r.hastaStr : hoyEcuador();
    for (const [clienteId, cs0] of cohorte) {
      const cs1 = contratos.filter((c) => c.salesClientId === clienteId && cubre(c, corte));
      if (cs1.length > 0) clientesRetenidos++;
      // Solo se mide el dinero de clientes cuyos contratos del inicio tienen valor.
      if (cs0.some((c) => valor(c) === null)) {
        sinValorEnCohorte++;
        continue;
      }
      const v0 = cs0.reduce((s, c) => s + (valor(c) ?? 0), 0);
      const v1 = cs1.reduce((s, c) => s + (valor(c) ?? 0), 0);
      mrr0 += v0;
      mrr1 += v1;
      retenidoBruto += Math.min(v0, v1);
    }

    // Renovación: contratos cuyo fin cayó dentro del periodo.
    const terminan = contratos.filter(
      (c) => c.endDate && dia(c.endDate) >= r.desdeStr && dia(c.endDate) <= r.hastaStr,
    );
    const renovados = terminan.filter((c) => c.status === 'RENOVADO');
    const cancelados = terminan.filter((c) => c.status === 'CANCELADO');
    const sinRenovar = terminan.filter(
      (c) => c.status === 'ACTIVO' && calcularEstadoContrato(c) === 'VENCIDO',
    );
    const decididos = renovados.length + cancelados.length + sinRenovar.length;
    const suma = (cs: typeof contratos) => cs.reduce((s, c) => s + (valor(c) ?? 0), 0);
    const decididosDinero = suma(renovados) + suma(cancelados) + suma(sinRenovar);

    return {
      periodo: { desde: r.desdeStr, hasta: r.hastaStr },
      clientes: {
        cohorte: cohorte.size,
        retenidos: clientesRetenidos,
        tasa: cohorte.size === 0 ? null : Math.round((clientesRetenidos / cohorte.size) * 1000) / 10,
      },
      dinero: {
        mrrInicial: mrr0,
        mrrFinal: mrr1,
        retencionBruta: mrr0 === 0 ? null : Math.round((retenidoBruto / mrr0) * 1000) / 10,
        retencionNeta: mrr0 === 0 ? null : Math.round((mrr1 / mrr0) * 1000) / 10,
        clientesSinValor: sinValorEnCohorte,
      },
      renovacion: {
        contratosQueTerminan: terminan.length,
        renovados: renovados.length,
        cancelados: cancelados.length,
        vencidosSinRenovar: sinRenovar.length,
        tasa: decididos === 0 ? null : Math.round((renovados.length / decididos) * 1000) / 10,
        tasaEnDinero:
          decididosDinero === 0 ? null : Math.round((suma(renovados) / decididosDinero) * 1000) / 10,
      },
    };
  }

  // ---------------------------------------------------------------------
  // Embudo, tiempos y velocidad (se leen del historial de cambios de etapa)
  // ---------------------------------------------------------------------

  async embudo(
    companyId: number | null,
    a: AlcanceAnalitica,
    desdeRaw?: string,
    hastaRaw?: string,
  ) {
    const cid = this.requireCompany(companyId);
    const r = this.rango(desdeRaw, hastaRaw);
    const vend = this.vendedor(a);
    const seg = await this.segmento(cid, a);
    const [etapas, opps] = await Promise.all([
      this.prisma.salesClientStage.findMany({ where: { companyId: cid }, orderBy: { order: 'asc' } }),
      this.prisma.salesOpportunity.findMany({
        where: {
          AND: [seg.oportunidad],
          companyId: cid,
          receivedAt: { gte: r.desde, lte: r.hastaFin },
          // Un cliente que ya venía contratando y se registró a mano no es una venta nueva. Una
          // renovación (la abre sola el sistema, sin responsable) tampoco: contarla falsearía el
          // tiempo de respuesta y la conversión del embudo de ventas nuevas.
          originType: { notIn: ['HISTORICO', 'RENOVACION'] },
          ...(vend !== null ? { assignedUserId: vend } : {}),
        },
        include: { stageChanges: { orderBy: { createdAt: 'asc' } } },
      }),
    ]);

    // Camino del embudo: las etapas que no son finales, en orden, y la de ganada.
    const camino = etapas.filter((e) => !e.isFinal).map((e) => e.key);
    if (etapas.some((e) => e.key === ETAPA_GANADA)) camino.push(ETAPA_GANADA);
    const etiqueta = new Map(etapas.map((e) => [e.key, e.label]));
    const inicial = etapas.find((e) => e.isInitial)?.key ?? camino[0];
    const inicioHistorial = diaUtc(FECHA_INICIO_HISTORIAL);

    // Una oportunidad migrada anterior al inicio del historial no tiene todos
    // sus cambios: se cuenta en el embudo por lo que se sabe, pero no en los
    // tiempos (mediríamos mal).
    const conHistorialCompleto = (o: (typeof opps)[number]) =>
      o.originType !== 'MIGRADA' || o.receivedAt >= inicioHistorial;

    const posicion = (o: (typeof opps)[number]) => {
      const alcanzadas = new Set<string>([inicial, ...o.stageChanges.map((c) => c.toStatus)]);
      if (o.status) alcanzadas.add(o.status);
      let max = 0;
      camino.forEach((k, i) => {
        if (alcanzadas.has(k)) max = i;
      });
      if (o.outcome === 'GANADA') max = camino.length - 1;
      return max;
    };
    const conversion = conversionEmbudo(
      camino,
      opps.map((o) => ({ posicionMaxima: posicion(o) })),
    ).map((p) => ({ ...p, etiqueta: etiqueta.get(p.etapa) ?? p.etapa }));

    // Tiempo en cada etapa (días): de la entrada a la salida, solo tramos cerrados.
    const duraciones = new Map<string, number[]>();
    for (const o of opps.filter(conHistorialCompleto)) {
      const eventos = [
        { status: o.stageChanges[0]?.fromStatus ?? inicial, at: o.receivedAt },
        ...o.stageChanges.map((c) => ({ status: c.toStatus, at: c.createdAt })),
      ];
      for (let i = 0; i < eventos.length - 1; i++) {
        const lista = duraciones.get(eventos[i].status) ?? [];
        lista.push(diasEntre(eventos[i].at, eventos[i + 1].at));
        duraciones.set(eventos[i].status, lista);
      }
    }
    // Aceptado es el final del camino, no una etapa donde la oportunidad espera:
    // medirle el tiempo no tiene sentido.
    const tiempoPorEtapa = camino
      .filter((k) => k !== ETAPA_GANADA)
      .map((k) => ({
      etapa: k,
      etiqueta: etiqueta.get(k) ?? k,
      ...resumirMuestra(duraciones.get(k) ?? []),
    }));

    // Velocidad: respuesta (Recibido→Leído), cotización (Recibido→Cotizado) y ciclo.
    const completas = opps.filter(conHistorialCompleto);
    const primera = (o: (typeof opps)[number], etapa: string) =>
      o.stageChanges.find((c) => c.toStatus === etapa)?.createdAt ?? null;
    const respuesta: number[] = [];
    const cotizacion: number[] = [];
    const ciclo: number[] = [];
    for (const o of completas) {
      const leido = primera(o, 'LEIDO');
      if (leido) respuesta.push(diasEntre(o.receivedAt, leido));
      const cot = primera(o, 'COTIZADO');
      const quotedAt = o.quotedAt ? new Date(`${dia(o.quotedAt)}T12:00:00.000Z`) : null;
      const marca = cot && quotedAt ? (cot < quotedAt ? cot : quotedAt) : (cot ?? quotedAt);
      if (marca) cotizacion.push(Math.max(0, diasEntre(o.receivedAt, marca)));
      if (o.outcome === 'GANADA' && o.closedAt) ciclo.push(diasEntre(o.receivedAt, o.closedAt));
    }

    return {
      periodo: { desde: r.desdeStr, hasta: r.hastaStr },
      oportunidades: opps.length,
      conversion,
      tiempoPorEtapa,
      velocidad: {
        respuestaDias: resumirMuestra(respuesta),
        cotizacionDias: resumirMuestra(cotizacion),
        cicloDias: resumirMuestra(ciclo),
      },
      cobertura: {
        medidas: completas.length,
        de: opps.length,
        historialDesde: FECHA_INICIO_HISTORIAL,
      },
    };
  }

  // ---------------------------------------------------------------------
  // Mapa de Ecuador: dónde se cotiza (2026-10-19)
  // ---------------------------------------------------------------------

  // Las oportunidades que tienen Ubicación, agrupadas por ciudad y provincia. Las renovaciones (las abre
  // sola el sistema) y los clientes históricos no son demanda nueva, así que no cuentan. Quien no es
  // ADMIN/MANAGER solo ve las suyas (por el responsable de la oportunidad, como el resto del Resumen).
  // `desde`/`hasta` ('YYYY-MM-DD', días de Ecuador, opcionales): solo las que LLEGARON en ese periodo
  // (`receivedAt`), igual que el filtro «Llegó» de la lista de Oportunidades a la que lleva cada botón del mapa.
  // Paridad con esa lista: el mapa deja fuera RENOVACION e HISTORICO; la lista los trae, así que el botón
  // «Ver en oportunidades» abre la lista con el origen «Ventas nuevas» (todo menos esos dos) ya puesto.
  async mapa(
    companyId: number | null,
    a: AlcanceAnalitica,
    vistaRaw?: string,
    desde?: string,
    hasta?: string,
  ) {
    const cid = this.requireCompany(companyId);
    const vend = this.vendedor(a);
    const vista = vistaValida(vistaRaw);
    const llegada = rangoDiasEcuador(desde, hasta);
    const seg = await this.segmento(cid, a);
    const where: Prisma.SalesOpportunityWhereInput = {
      AND: [seg.oportunidad],
      companyId: cid,
      originType: { notIn: ['HISTORICO', 'RENOVACION'] },
      ...(vend !== null ? { assignedUserId: vend } : {}),
      ...(llegada.gte || llegada.lte ? { receivedAt: llegada } : {}),
    };
    if (vista === 'abiertas') where.closedAt = null;
    else if (vista === 'aceptadas') where.outcome = 'GANADA';
    else if (vista === 'perdidas') where.outcome = 'PERDIDA';
    else if (vista === 'cotizadas') where.OR = [{ quotedAmount: { not: null } }, { quotedAt: { not: null } }];

    const filas = await this.prisma.salesOpportunity.findMany({
      where,
      select: {
        id: true,
        locationName: true,
        locationLat: true,
        locationLng: true,
        locationCity: true,
        locationProvince: true,
        quotedAmount: true,
        outcome: true,
        closedAt: true,
      },
    });
    return {
      vista,
      ...agruparMapa(
        filas.map((f) => ({ ...f, quotedAmount: f.quotedAmount === null ? null : Number(f.quotedAmount) })),
      ),
    };
  }

  /** Provincias y ciudades que tienen las oportunidades (para los filtros del Dashboard), de la más usada a la menos. */
  async lugares(companyId: number | null) {
    const cid = this.requireCompany(companyId);
    const filas = await this.prisma.salesOpportunity.findMany({
      where: { companyId: cid, OR: [{ locationProvince: { not: null } }, { locationCity: { not: null } }] },
      select: { locationProvince: true, locationCity: true },
    });
    const contar = (valores: (string | null)[]) => {
      const m = new Map<string, number>();
      for (const v of valores) {
        const t = (v ?? '').trim();
        if (t) m.set(t, (m.get(t) ?? 0) + 1);
      }
      return [...m.entries()].sort((p, q) => q[1] - p[1] || p[0].localeCompare(q[0], 'es')).map(([nombre]) => nombre);
    };
    return { provincias: contar(filas.map((f) => f.locationProvince)), ciudades: contar(filas.map((f) => f.locationCity)) };
  }

  // ---------------------------------------------------------------------
  // Clientes nuevos, impactados y recurrentes (2026-11-17, asesor comercial)
  // ---------------------------------------------------------------------

  // Venta = oportunidad aceptada (GANADA) en el periodo (fecha de cierre), sin las históricas importadas: la misma
  // regla de Metas y de la Tabla dinámica. «Impactados» = empresas o personas con al menos una venta en el periodo;
  // de ellas, «nuevos» compraron por primera vez (sin venta anterior ni contrato que empezara antes, regla de Metas)
  // y «recurrentes» ya habían comprado antes. Impactados = nuevos + recurrentes.
  async clientesImpactados(companyId: number | null, a: AlcanceAnalitica, desdeRaw?: string, hastaRaw?: string) {
    const cid = this.requireCompany(companyId);
    const r = this.rango(desdeRaw, hastaRaw);
    const vend = this.vendedor(a);
    const seg = await this.segmento(cid, a);
    const ventas = await this.prisma.salesOpportunity.findMany({
      where: {
        AND: [seg.oportunidad],
        companyId: cid,
        outcome: 'GANADA',
        closedAt: { gte: r.desde, lte: r.hastaFin },
        originType: { not: 'HISTORICO' },
        ...(vend !== null ? { assignedUserId: vend } : {}),
      },
      select: { id: true, salesClientId: true, quotedAmount: true, salesClient: { select: { name: true } } },
    });
    const ids = [...new Set(ventas.map((v) => v.salesClientId))];
    const conCompraPrevia = new Set<number>();
    if (ids.length) {
      const idsVentas = ventas.map((v) => v.id);
      const [previas, contratos] = await Promise.all([
        this.prisma.salesOpportunity.findMany({
          where: {
            companyId: cid,
            salesClientId: { in: ids },
            outcome: 'GANADA',
            id: { notIn: idsVentas },
            OR: [{ originType: 'HISTORICO' }, { closedAt: { lt: r.desde } }],
          },
          select: { salesClientId: true },
        }),
        this.prisma.salesAgreement.findMany({
          where: {
            companyId: cid,
            salesClientId: { in: ids },
            startDate: { lt: diaUtc(r.desdeStr) },
            OR: [{ opportunityId: null }, { opportunityId: { notIn: idsVentas } }],
          },
          select: { salesClientId: true },
        }),
      ]);
      for (const p of previas) conCompraPrevia.add(p.salesClientId);
      for (const c of contratos) conCompraPrevia.add(c.salesClientId);
    }
    const porCliente = new Map<number, { id: number; nombre: string; ventas: number; monto: number; recurrente: boolean }>();
    for (const v of ventas) {
      const f = porCliente.get(v.salesClientId) ?? {
        id: v.salesClientId,
        nombre: v.salesClient.name,
        ventas: 0,
        monto: 0,
        recurrente: conCompraPrevia.has(v.salesClientId),
      };
      f.ventas++;
      f.monto += v.quotedAmount === null ? 0 : Number(v.quotedAmount);
      porCliente.set(v.salesClientId, f);
    }
    const lista = [...porCliente.values()]
      .map((f) => ({ ...f, monto: Math.round(f.monto * 100) / 100 }))
      .sort((p, q) => q.monto - p.monto || p.nombre.localeCompare(q.nombre, 'es'));
    const recurrentes = lista.filter((f) => f.recurrente).length;
    return {
      periodo: { desde: r.desdeStr, hasta: r.hastaStr },
      impactados: lista.length,
      nuevos: lista.length - recurrentes,
      recurrentes,
      clientes: lista,
    };
  }

  // Velocidad típica de la empresa (últimos 12 meses): contra ella compara el
  // expediente de un cliente cuánto tardó en responderse y cotizarse.
  async velocidadEmpresa(companyId: number) {
    const hoy = hoyEcuador();
    const e = await this.embudo(
      companyId,
      { userId: 0, role: 'ADMIN', alcance: 'all' },
      sumarDiasStr(hoy, -365),
      hoy,
    );
    return e.velocidad;
  }

  // ---------------------------------------------------------------------
  // Aceptación por fuente, servicio, responsable y referidor
  // ---------------------------------------------------------------------

  async aceptacion(
    companyId: number | null,
    a: AlcanceAnalitica,
    desdeRaw?: string,
    hastaRaw?: string,
  ) {
    const cid = this.requireCompany(companyId);
    const r = this.rango(desdeRaw, hastaRaw);
    const vend = this.vendedor(a);
    const seg = await this.segmento(cid, a);
    // Cohorte: las oportunidades que LLEGARON en el periodo (la misma fecha «Llegó» de la lista de Oportunidades y la
    // misma regla del Resumen) y que hoy están cerradas, ganadas o perdidas. Antes se contaba por la fecha de cierre.
    const cerradas = await this.prisma.salesOpportunity.findMany({
      where: {
        AND: [seg.oportunidad],
        companyId: cid,
        outcome: { in: ['GANADA', 'PERDIDA'] },
        receivedAt: { gte: r.desde, lte: r.hastaFin },
        originType: { not: 'HISTORICO' },
        ...(vend !== null ? { assignedUserId: vend } : {}),
      },
      include: { services: { include: { service: { select: { name: true } } } } },
    });
    const usuarios = await this.prisma.user.findMany({
      where: { companyId: cid },
      select: { id: true, fullName: true },
    });
    const nombreUsuario = new Map(usuarios.map((u) => [u.id, u.fullName]));

    // Cada grupo lleva su identificador (`id`), con el que la pantalla abre esas mismas oportunidades. `id` null = sin dato.
    type Clave = { id: string | null; nombre: string };
    type Grupo = Clave & { ganadas: number; perdidas: number };
    const agrupar = (clavesDe: (o: (typeof cerradas)[number]) => Clave[]) => {
      const m = new Map<string | null, Grupo>();
      for (const o of cerradas) {
        for (const k of clavesDe(o)) {
          const g = m.get(k.id) ?? { ...k, ganadas: 0, perdidas: 0 };
          if (o.outcome === 'GANADA') g.ganadas++;
          else g.perdidas++;
          m.set(k.id, g);
        }
      }
      return [...m.values()]
        .map((g) => ({
          ...g,
          n: g.ganadas + g.perdidas,
          tasa: Math.round((g.ganadas / (g.ganadas + g.perdidas)) * 1000) / 10,
          pocasMuestras: g.ganadas + g.perdidas < 5,
        }))
        .sort((p, q) => q.n - p.n)
        .slice(0, 10);
    };

    const persona = (id: number | null, sinDato: string): Clave => ({
      id: id === null ? null : String(id),
      nombre: id === null ? sinDato : (nombreUsuario.get(id) ?? sinDato),
    });
    const privilegiado = a.role === 'ADMIN' || a.role === 'MANAGER';
    return {
      periodo: { desde: r.desdeStr, hasta: r.hastaStr },
      cerradas: cerradas.length,
      porFuente: agrupar((o) => [{ id: o.source || null, nombre: o.source || 'Sin fuente' }]),
      porServicio: agrupar((o) =>
        o.services.length
          ? o.services.map((s) => ({ id: String(s.serviceId), nombre: s.service.name }))
          : [{ id: null, nombre: 'Sin servicio' }],
      ),
      // Ver a todos los vendedores y referidores es solo para ADMIN/MANAGER.
      porResponsable: privilegiado ? agrupar((o) => [persona(o.assignedUserId, 'Sin responsable')]) : [],
      porReferidor: privilegiado
        ? agrupar((o) => (o.referredByUserId ? [persona(o.referredByUserId, 'Referidor')] : []))
        : [],
    };
  }

  // ---------------------------------------------------------------------
  // Motivos de cierre (pareto)
  // ---------------------------------------------------------------------

  async motivos(
    companyId: number | null,
    a: AlcanceAnalitica,
    desdeRaw?: string,
    hastaRaw?: string,
  ) {
    const cid = this.requireCompany(companyId);
    const r = this.rango(desdeRaw, hastaRaw);
    const vend = this.vendedor(a);
    const seg = await this.segmento(cid, a);
    const ids = await this.idsConFiltros(cid, a, seg);
    // Un posible cliente descartado aún no es una empresa del Directorio (no tiene salesClientId): para un vendedor
    // cuentan los que tenía asignados. Con filtros del Dashboard no cuentan (no tienen tipo de negocio, servicio ni lugar).
    const leadsDelVendedor = vend === null || seg.activo
      ? []
      : (await this.prisma.salesLead.findMany({ where: { companyId: cid, assignedUserId: vend }, select: { id: true } })).map((l) => l.id);
    const registradas = await this.prisma.salesReasonEntry.findMany({
      where: {
        companyId: cid,
        createdAt: { gte: r.desde, lte: r.hastaFin },
        ...(ids ? { OR: [{ salesClientId: { in: ids } }, { leadId: { in: leadsDelVendedor } }] } : {}),
      },
      select: { kind: true, reasonLabel: true, source: true, opportunityId: true, createdAt: true },
    });
    // Una oportunidad reabierta ya no está perdida (2026-10-22): su motivo viejo no cuenta, para que la dona siga
    // sumando lo mismo que el medidor. Y si se perdió dos veces, solo cuenta el último motivo.
    const entradaDePerdida = (e: { kind: string; opportunityId?: number | null }) =>
      e.opportunityId != null && KINDS_MOTIVO_PERDIDA.includes(e.kind);
    const idsConMotivo = [...new Set(registradas.filter(entradaDePerdida).map((e) => e.opportunityId as number))];
    const siguenPerdidas = idsConMotivo.length
      ? new Set(
          (
            await this.prisma.salesOpportunity.findMany({
              where: { companyId: cid, id: { in: idsConMotivo }, outcome: 'PERDIDA' },
              select: { id: true },
            })
          ).map((o) => o.id),
        )
      : new Set<number>();
    const ultimoMotivo = new Map<number, number>();
    for (const e of registradas.filter(entradaDePerdida)) {
      const t = e.createdAt.getTime();
      if (t > (ultimoMotivo.get(e.opportunityId as number) ?? 0)) ultimoMotivo.set(e.opportunityId as number, t);
    }
    const entradas: { kind: string; reasonLabel: string; source: string | null }[] = registradas.filter(
      (e) =>
        !entradaDePerdida(e) ||
        (siguenPerdidas.has(e.opportunityId as number) && e.createdAt.getTime() === ultimoMotivo.get(e.opportunityId as number)),
    );
    // Lo perdido o descartado ANTES de que el sistema pidiera un motivo no tiene registro: cuenta como «Sin información»
    // para que la dona sume lo mismo que el medidor de Aceptación y que la lista a la que lleva (2026-10-21).
    const [perdidasSinMotivo, descartadosSinMotivo] = await Promise.all([
      this.perdidasSinMotivo(cid, ids, r.desde, r.hastaFin),
      seg.activo ? Promise.resolve(0) : this.descartadosSinMotivo(cid, vend, r.desde, r.hastaFin),
    ]);
    entradas.push(
      ...Array.from({ length: perdidasSinMotivo }, () => ({ kind: 'OPP_PERDIDA', reasonLabel: MOTIVO_SIN_INFORMACION, source: null })),
      ...Array.from({ length: descartadosSinMotivo }, () => ({ kind: 'LEAD_DESCARTE', reasonLabel: MOTIVO_SIN_INFORMACION, source: null })),
    );
    const pct = (n: number, t: number) => (t === 0 ? 0 : Math.round((n / t) * 1000) / 10);
    return {
      periodo: { desde: r.desdeStr, hasta: r.hastaStr },
      porCierre: MOTIVO_KINDS.map((kind) => {
        const lista = entradas.filter((e) => e.kind === kind);
        const cuenta = new Map<string, number>();
        for (const e of lista) cuenta.set(e.reasonLabel, (cuenta.get(e.reasonLabel) ?? 0) + 1);
        const items = [...cuenta.entries()]
          .map(([label, count]) => ({ label, count, pct: pct(count, lista.length) }))
          .sort((p, q) => q.count - p.count);
        const sinInfo = lista.filter((e) => e.source === null).length;
        return {
          kind,
          etiqueta: ETIQUETA_KIND[kind],
          total: lista.length,
          items,
          // Cuánto de lo registrado no se sabe, y cuánto es solo opinión del
          // vendedor: sin esto la gráfica parecería más segura de lo que es.
          sinInformacionPct: pct(sinInfo, lista.length),
          segunVendedorPct: pct(lista.filter((e) => e.source === 'VENDEDOR').length, lista.length),
          segunClientePct: pct(lista.filter((e) => e.source === 'CLIENTE').length, lista.length),
        };
      }),
    };
  }

  // Oportunidades perdidas en el periodo y dentro del alcance que no tienen ningún motivo registrado.
  private async perdidasSinMotivo(cid: number, ids: number[] | null, desde: Date, hasta: Date): Promise<number> {
    const perdidas = await this.prisma.salesOpportunity.findMany({
      where: {
        companyId: cid,
        outcome: 'PERDIDA',
        closedAt: { gte: desde, lte: hasta },
        ...(ids ? { salesClientId: { in: ids } } : {}),
      },
      select: { id: true },
    });
    if (perdidas.length === 0) return 0;
    const conMotivo = await this.prisma.salesReasonEntry.findMany({
      where: { companyId: cid, kind: { in: KINDS_MOTIVO_PERDIDA }, opportunityId: { in: perdidas.map((o) => o.id) } },
      select: { opportunityId: true },
    });
    const con = new Set(conMotivo.map((e) => e.opportunityId));
    return perdidas.filter((o) => !con.has(o.id)).length;
  }

  // Posibles clientes descartados en el periodo (para un vendedor, los suyos) sin motivo registrado.
  private async descartadosSinMotivo(cid: number, vend: number | null, desde: Date, hasta: Date): Promise<number> {
    const descartados = await this.prisma.salesLead.findMany({
      where: { companyId: cid, status: 'DESCARTADO', ...(vend !== null ? { assignedUserId: vend } : {}) },
      select: { id: true, triagedAt: true, updatedAt: true },
    });
    const delPeriodo = descartados.filter((l) => {
      const cuando = l.triagedAt ?? l.updatedAt;
      return cuando >= desde && cuando <= hasta;
    });
    if (delPeriodo.length === 0) return 0;
    const conMotivo = await this.prisma.salesReasonEntry.findMany({
      where: { companyId: cid, kind: 'LEAD_DESCARTE', leadId: { in: delPeriodo.map((l) => l.id) } },
      select: { leadId: true },
    });
    const con = new Set(conMotivo.map((e) => e.leadId));
    return delPeriodo.filter((l) => !con.has(l.id)).length;
  }

  // ---------------------------------------------------------------------
  // Actividad del equipo por vendedor y semana
  // ---------------------------------------------------------------------

  async actividad(
    companyId: number | null,
    a: AlcanceAnalitica,
    desdeRaw?: string,
    hastaRaw?: string,
  ) {
    const cid = this.requireCompany(companyId);
    const r = this.rango(desdeRaw, hastaRaw);
    const vend = this.vendedor(a);
    const [actividades, cambios, usuarios] = await Promise.all([
      this.prisma.salesClientActivity.findMany({
        where: {
          companyId: cid,
          createdAt: { gte: r.desde, lte: r.hastaFin },
          ...(vend !== null ? { createdBy: vend } : {}),
        },
        select: { createdBy: true, createdAt: true },
      }),
      this.prisma.salesOpportunityStageChange.findMany({
        where: {
          companyId: cid,
          createdAt: { gte: r.desde, lte: r.hastaFin },
          ...(vend !== null ? { changedBy: vend } : {}),
        },
        select: { changedBy: true, createdAt: true },
      }),
      this.prisma.user.findMany({
        where: { companyId: cid },
        select: { id: true, fullName: true },
      }),
    ]);
    const nombre = new Map(usuarios.map((u) => [u.id, u.fullName]));

    // Semanas (lunes) del periodo, de la más vieja a la más nueva.
    const semanas: string[] = [];
    const ultimoDia = r.hastaStr < hoyEcuador() ? r.hastaStr : hoyEcuador(); // sin semanas que aún no llegan
    for (let s = lunesDe(r.desdeStr); s <= ultimoDia; s = sumarDiasStr(s, 7)) semanas.push(s);

    const filas = new Map<number, { actividades: number; cambios: number; porSemana: Record<string, number> }>();
    const fila = (id: number) => {
      let f = filas.get(id);
      if (!f) {
        f = { actividades: 0, cambios: 0, porSemana: Object.fromEntries(semanas.map((s) => [s, 0])) };
        filas.set(id, f);
      }
      return f;
    };
    for (const x of actividades) {
      const f = fila(x.createdBy);
      f.actividades++;
      const s = lunesDe(diaEc(x.createdAt));
      if (s in f.porSemana) f.porSemana[s]++;
    }
    for (const x of cambios) {
      const f = fila(x.changedBy);
      f.cambios++;
      const s = lunesDe(diaEc(x.createdAt));
      if (s in f.porSemana) f.porSemana[s]++;
    }
    return {
      periodo: { desde: r.desdeStr, hasta: r.hastaStr },
      semanas,
      vendedores: [...filas.entries()]
        .map(([id, f]) => ({
          id,
          nombre: nombre.get(id) ?? `Usuario ${id}`,
          ...f,
          total: f.actividades + f.cambios,
        }))
        .sort((p, q) => q.total - p.total),
    };
  }

  // ---------------------------------------------------------------------
  // Embudo de marketing por canal, campaña o landing (2026-10-08)
  // ---------------------------------------------------------------------

  // Un solo embudo (2026-11-06): contactos -> en evaluación -> cotización -> contrataron, con los clics del botón de
  // WhatsApp aparte. Un contacto es un posible cliente que llegó en el periodo (formulario, anuncio o WhatsApp con
  // su código) y cuenta según la oportunidad a la que pasó (ver ventas-marketing.util.ts). «Interacciones» (las
  // visitas a la página) no existe en el CRM: solo lo ve Google.
  async marketing(
    companyId: number | null,
    a: AlcanceAnalitica,
    agruparRaw: string | undefined,
    desdeRaw?: string,
    hastaRaw?: string,
    origenRaw?: string,
    servicioRaw?: string,
    ciudadRaw?: string,
  ) {
    const cid = this.requireCompany(companyId);
    const r = this.rango(desdeRaw, hastaRaw);
    const vend = this.vendedor(a);
    const agrupar: AgruparEmbudo = (AGRUPACIONES_EMBUDO as string[]).includes(agruparRaw ?? '')
      ? (agruparRaw as AgruparEmbudo)
      : 'channel';
    const origen: OrigenEmbudo = origenRaw === 'whatsapp' || origenRaw === 'otros' ? origenRaw : 'todos';
    const servicio = (servicioRaw ?? '').trim() || null;
    const ciudad = (ciudadRaw ?? '').trim() || null;
    // Ciudad de cada número de WhatsApp (varios números pueden ser de una misma ciudad).
    const ciudadPorNumero = (await this.clics?.ciudadPorNumero(cid)) ?? {};
    const responsables = (await this.clics?.responsablesDeCiudades(cid)) ?? { porCiudad: {}, porCampana: {} };
    const leads = await this.prisma.salesLead.findMany({
      where: {
        companyId: cid,
        createdAt: { gte: r.desde, lte: r.hastaFin },
        // Un lead de servicio es el que cuenta para marketing; spam, empleo y
        // proveedores no son clientes potenciales.
        OR: [{ contactReason: null }, { contactReason: 'SERVICIO' }],
        ...(vend !== null ? { assignedUserId: vend } : {}),
      },
      select: {
        id: true,
        channel: true,
        campaign: true,
        extra: true,
        convertedOpportunityId: true,
      },
    });
    const clicPorLead = new Map<number, ClicDeLead>();
    for (const c of (await this.clics?.clicsDeLeads(cid, leads.map((l) => l.id))) ?? []) {
      if (!clicPorLead.has(c.leadId)) clicPorLead.set(c.leadId, c);
    }
    const fasePorOpp = await this.fasesDeOportunidades(
      cid,
      leads.map((l) => l.convertedOpportunityId),
    );
    const contactos: ContactoParaEmbudo[] = leads.map((l) => {
      const extra = (l.extra ?? {}) as Record<string, unknown>;
      const texto = (k: string) => extra[k]?.toString() ?? null;
      const clic = clicPorLead.get(l.id);
      const o = l.convertedOpportunityId !== null ? fasePorOpp.get(l.convertedOpportunityId) : undefined;
      // Quien llegó por el botón de WhatsApp conserva la atribución de su clic (guía §11).
      const atributos = clic
        ? {
            canal: canalDeClic(clic),
            campana: clic.utmCampaign || l.campaign,
            landing: clic.landingPage,
            servicio: clic.serviceName,
            grupo: clic.serviceGroup,
            ciudad: ciudadDeNumero(clic.whatsappNumber, ciudadPorNumero),
          }
        : {
            canal: l.channel,
            campana: l.campaign,
            landing: texto('landing'),
            servicio: texto('servicio') ?? texto('servicio_requerido'),
            grupo: texto('lineaComercial'),
            // El formulario trae la ciudad (`sede`) desde el plugin de la web; sin ella queda «Sin dato».
            ciudad: texto('sede'),
          };
      return {
        ...atributos,
        responsable: responsableDe(atributos.ciudad, atributos.campana, responsables),
        porClic: !!clic,
        fase: o?.fase ?? null,
        cotizo: o?.cotizo ?? false,
        vendido: o?.vendido ?? 0,
      };
    });
    // Los clics no tienen vendedor: al ver «lo mío» o a otra persona no se muestra este tramo.
    const conClics = vend === null && !!this.clics;
    const clicsDelPeriodo = conClics ? await this.clics!.clicsDelPeriodo(cid, r.desde, r.hastaFin) : [];
    const clics: ClicParaEmbudo[] = clicsDelPeriodo.map((c) => ({
      canal: canalDeClic(c),
      campana: c.utmCampaign,
      landing: c.landingPage,
      servicio: c.serviceName,
      grupo: c.serviceGroup,
      ciudad: ciudadDeNumero(c.whatsappNumber, ciudadPorNumero),
      responsable: responsableDe(ciudadDeNumero(c.whatsappNumber, ciudadPorNumero), c.utmCampaign, responsables),
      escribio: c.leadId !== null,
    }));
    return {
      periodo: { desde: r.desdeStr, hasta: r.hastaStr },
      agrupadoPor: agrupar,
      origen,
      servicio,
      servicios: serviciosDelEmbudo(contactos, clics),
      ciudad,
      ciudades: ciudadesDelEmbudo(contactos, clics),
      conClics,
      ...embudoUnico(contactos, clics, agrupar, { origen, servicio, ciudad }),
    };
  }

  // Fase de marketing (sin procesar / cualificado / convertido) de cada oportunidad, si llegó a cotizarse y,
  // si se ganó, su monto cotizado.
  private async fasesDeOportunidades(
    cid: number,
    ids: (number | null)[],
  ): Promise<Map<number, { fase: FaseMarketing; cotizo: boolean; vendido: number }>> {
    const idsOpp = [...new Set(ids.filter((x): x is number => x !== null))];
    const opps = idsOpp.length
      ? await this.prisma.salesOpportunity.findMany({
          where: { companyId: cid, id: { in: idsOpp } },
          select: {
            id: true,
            outcome: true,
            status: true,
            quotedAt: true,
            quotedAmount: true,
            stageChanges: { select: { toStatus: true } },
          },
        })
      : [];
    // Las etapas propias de la empresa (p. ej. «Propuesta enviada») también cuentan como cualificado.
    const cualificadas = clavesCualificadas(
      await this.prisma.salesClientStage.findMany({
        where: { companyId: cid },
        select: { key: true, isInitial: true, isFinal: true },
      }),
    );
    return new Map(
      opps.map((o) => {
        const base = {
          outcome: o.outcome,
          status: o.status,
          quotedAt: o.quotedAt,
          etapasAlcanzadas: o.stageChanges.map((c) => c.toStatus),
        };
        return [
          o.id,
          {
            fase: faseMarketing(base, cualificadas),
            cotizo: cotizoOportunidad(base),
            vendido: o.outcome === 'GANADA' ? Number(o.quotedAmount ?? 0) : 0,
          },
        ];
      }),
    );
  }
}
