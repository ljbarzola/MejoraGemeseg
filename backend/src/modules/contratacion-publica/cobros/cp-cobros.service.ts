import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { PermissionsService } from '../../permissions/permissions.service';
import { hoyEcuador } from '../../bitacora/bitacora-fecha.util';
import { cargarOrdenes, fechasEfectivas, validarLigaOrden } from './cp-cobros.liga';
import {
  AREA_DEL_PASO, AREA_DEL_PASO_AVISO, ETIQUETA_PASO, ETIQUETA_PASO_AVISO, PASOS, PASOS_AVISO, TOLERANCIA,
  diasEnPaso, diasEntre, esMesValido, esPaso, estaDetenido, estadoDelMes, explicarPaso, mensajeAviso, nombreMes, periodosDeOrden, plazoDelPaso, r2, sumarMeses, valorMensualOrden,
  type CurMes, type EstadoMes, type FacturaMes, type Paso, type PasoAviso, type PlazosCobro,
} from './cp-cobros.util';

type Usuario = { userId: number; companyId: number | null };

export interface ConfigCobros extends PlazosCobro {
  /** AAAA-MM: los meses anteriores no se cuentan como detenidos (no avisan ni suman en el Dashboard). */
  contarDesde: string;
  ultimaRevision: string | null;
}

export interface MesCobro {
  mes: string;
  etiqueta: string;
  desde: string;
  hasta: string;
  cerrado: boolean;
  enCurso: boolean;
  estado: EstadoMes;
  /** Días que lleva en su paso (null si no se puede saber). */
  dias: number | null;
  detenido: boolean;
  /** El mes es anterior a «contar desde»: se muestra pero no se cuenta ni avisa. */
  anteriorAlSeguimiento: boolean;
  /** Valor sin IVA que correspondería facturar ese mes (valor mensual × parte del mes con servicio). */
  valorEsperado: number | null;
  factura: { ids: number[]; numeros: string[]; total: number; saldo: number; fechaEmision: string | null; emitidas: number; borradores: number } | null;
  cur: CurMes | null;
  pago: { fecha: string | null; monto: number; completo: boolean } | null;
}

export interface ItemCobro {
  contratoId: number;
  numero: string;
  entidadId: number;
  entidad: string;
  tipoEntidad: string;
  region: string | null;
  mes: string;
  etiquetaMes: string;
  paso: PasoAviso;
  etiquetaPaso: string;
  area: string;
  dias: number | null;
  plazo: number;
  detenido: boolean;
  valor: number;
  facturas: string[];
  curNumero: string | null;
}

export interface FiltroCobros {
  tipo?: string;
  region?: string;
}

const dia = (d: Date | string | null) => (d ? (typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10)) : null);

@Injectable()
export class CPCobrosService {
  private readonly logger = new Logger(CPCobrosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly permisos: PermissionsService,
    private readonly notificaciones: NotificationsService,
  ) {}

  private empresa(user: Usuario): number {
    if (!user.companyId) throw new BadRequestException('Entra con un usuario de una empresa para ver los cobros.');
    return user.companyId;
  }

  // ───────────── Configuración ─────────────

  async getConfig(companyId: number): Promise<ConfigCobros> {
    const hoy = hoyEcuador();
    // Primera vez: los meses se cuentan desde el mes anterior, para no llenar la pantalla con todo el pasado.
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO "CPCobroConfig" ("companyId", "contarDesde") VALUES ($1, $2) ON CONFLICT ("companyId") DO NOTHING`,
      companyId,
      sumarMeses(hoy.slice(0, 7), -1),
    );
    const [c] = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT "diasSinFactura", "diasSinCur", "diasSinPago", "contarDesde", "ultimaRevision"::text AS "ultimaRevision" FROM "CPCobroConfig" WHERE "companyId" = $1`,
      companyId,
    );
    return {
      diasSinFactura: c.diasSinFactura,
      diasSinCur: c.diasSinCur,
      diasSinPago: c.diasSinPago,
      contarDesde: c.contarDesde ?? sumarMeses(hoy.slice(0, 7), -1),
      ultimaRevision: c.ultimaRevision,
    };
  }

  async setConfig(user: Usuario, dto: Record<string, unknown>): Promise<ConfigCobros> {
    const companyId = this.empresa(user);
    const actual = await this.getConfig(companyId);
    const dias = (v: unknown, previo: number, nombre: string) => {
      if (v === undefined) return previo;
      const n = Number(v);
      if (!Number.isInteger(n) || n < 0 || n > 365) throw new BadRequestException(`${nombre}: escribe un número de días entre 0 y 365.`);
      return n;
    };
    const diasSinFactura = dias(dto.diasSinFactura, actual.diasSinFactura, 'Días sin factura');
    const diasSinCur = dias(dto.diasSinCur, actual.diasSinCur, 'Días sin CUR');
    const diasSinPago = dias(dto.diasSinPago, actual.diasSinPago, 'Días sin pago');
    let contarDesde = actual.contarDesde;
    if (dto.contarDesde !== undefined) {
      if (!esMesValido(dto.contarDesde)) throw new BadRequestException('Elige el mes desde el que se cuentan los avisos.');
      contarDesde = dto.contarDesde;
    }
    await this.prisma.$executeRawUnsafe(
      `UPDATE "CPCobroConfig" SET "diasSinFactura" = $2, "diasSinCur" = $3, "diasSinPago" = $4, "contarDesde" = $5, "updatedAt" = now() WHERE "companyId" = $1`,
      companyId, diasSinFactura, diasSinCur, diasSinPago, contarDesde,
    );
    return this.getConfig(companyId);
  }

  // ───────────── Lectura ─────────────

  private async facturasPorMes(companyId: number, contratoId?: number): Promise<Map<string, FacturaMes>> {
    const filas = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT f."cpContratoId" AS "contratoId", f."cpMes" AS mes, f.id, f.numero, f.estado,
              COALESCE(f."fechaEmision", (f."createdAt" AT TIME ZONE 'America/Guayaquil')::date)::text AS "fechaEmision",
              f.total::float8 AS total,
              COALESCE((SELECT SUM(c.monto) FROM "ContabCobro" c WHERE c."facturaId" = f.id), 0)::float8 AS cobrado,
              COALESCE((SELECT SUM(n.total) FROM "ContabNotaCredito" n WHERE n."facturaId" = f.id), 0)::float8 AS acreditado,
              (SELECT MAX(c.fecha) FROM "ContabCobro" c WHERE c."facturaId" = f.id)::text AS "ultimoCobro"
         FROM "ContabFactura" f
        WHERE f."companyId" = $1 AND f."cpContratoId" IS NOT NULL AND f.estado <> 'ANULADA' AND ($2::int IS NULL OR f."cpContratoId" = $2::int)
        ORDER BY f.id`,
      companyId,
      contratoId ?? null,
    );
    const mapa = new Map<string, FacturaMes>();
    for (const f of filas) {
      const clave = `${f.contratoId}|${f.mes}`;
      const a = mapa.get(clave) ?? { emitidas: 0, borradores: 0, total: 0, cobrado: 0, acreditado: 0, saldo: 0, primeraEmision: null, ultimoCobro: null, numeros: [], ids: [] };
      a.ids.push(f.id);
      if (f.estado === 'EMITIDA') {
        a.emitidas += 1;
        a.total = r2(a.total + f.total);
        a.cobrado = r2(a.cobrado + f.cobrado);
        a.acreditado = r2(a.acreditado + f.acreditado);
        a.saldo = r2(a.saldo + (f.total - f.cobrado - f.acreditado));
        if (!a.primeraEmision || f.fechaEmision < a.primeraEmision) a.primeraEmision = f.fechaEmision;
        if (f.ultimoCobro && (!a.ultimoCobro || f.ultimoCobro > a.ultimoCobro)) a.ultimoCobro = f.ultimoCobro;
        if (f.numero) a.numeros.push(f.numero);
      } else {
        a.borradores += 1;
      }
      mapa.set(clave, a);
    }
    return mapa;
  }

  private async curPorMes(companyId: number, contratoId?: number): Promise<Map<string, CurMes>> {
    const filas = await this.prisma.$queryRawUnsafe<any[]>(
      `SELECT "contratoId", mes, "curNumero", "curFecha"::text AS "curFecha", "porConfirmar" FROM "CPCobroMes"
        WHERE "companyId" = $1 AND ($2::int IS NULL OR "contratoId" = $2::int)`,
      companyId,
      contratoId ?? null,
    );
    // Un CUR sin número o sin fecha cuenta siempre como «dato por confirmar», aunque la marca no esté puesta.
    return new Map(filas.map((f) => [`${f.contratoId}|${f.mes}`, { numero: f.curNumero, fecha: f.curFecha, porConfirmar: !!f.porConfirmar || !f.curNumero || !f.curFecha }]));
  }

  /** Cada orden con sus meses ya evaluados. Una sola lectura de órdenes, facturas y CUR. */
  async ordenesConMeses(companyId: number, hoy: string, config: ConfigCobros, contratoId?: number) {
    const [ordenes, facturas, curs] = await Promise.all([cargarOrdenes(this.prisma, companyId, contratoId), this.facturasPorMes(companyId, contratoId), this.curPorMes(companyId, contratoId)]);
    return ordenes.map((o) => {
      const { inicio, fin } = fechasEfectivas(o, hoy);
      const sigue = !o.relleno && !o.baja;
      const mensual = valorMensualOrden({ inicio, fin, valorTotal: o.valorTotal, duracionMeses: o.duracionMeses });
      const meses: MesCobro[] = sigue
        ? periodosDeOrden({ inicio, fin, diaCorte: o.diaCorte }, hoy).map((p) => {
            const f = facturas.get(`${o.id}|${p.mes}`) ?? null;
            const c = curs.get(`${o.id}|${p.mes}`) ?? null;
            const estado = estadoDelMes(p, f, c);
            const dias = diasEnPaso(estado, p, f, c, hoy);
            const anterior = p.mes < config.contarDesde;
            return {
              mes: p.mes, etiqueta: nombreMes(p.mes), desde: p.desde, hasta: p.hasta, cerrado: p.cerrado, enCurso: p.enCurso,
              estado, dias, detenido: !anterior && estaDetenido(estado, dias, config), anteriorAlSeguimiento: anterior,
              valorEsperado: mensual != null ? r2(mensual * p.fraccion) : null,
              factura: f ? { ids: f.ids, numeros: f.numeros, total: f.total, saldo: f.saldo, fechaEmision: f.primeraEmision, emitidas: f.emitidas, borradores: f.borradores } : null,
              cur: c,
              pago: f && f.emitidas > 0 && f.cobrado > TOLERANCIA ? { fecha: f.ultimoCobro, monto: f.cobrado, completo: f.saldo <= TOLERANCIA } : null,
            };
          })
        : [];
      return { orden: o, inicio, fin, mensual, sigue, meses };
    });
  }

  /** La pestaña «Cobros» de una orden. */
  async cobrosDeOrden(user: Usuario, contratoId: number) {
    const companyId = this.empresa(user);
    const hoy = hoyEcuador();
    const config = await this.getConfig(companyId);
    const [r] = await this.ordenesConMeses(companyId, hoy, config, contratoId);
    if (!r) throw new NotFoundException('Orden no encontrada.');
    return {
      contratoId,
      numero: r.orden.numero,
      entidad: r.orden.entidad,
      valorMensual: r.mensual != null ? r2(r.mensual) : null,
      hoy,
      config,
      aviso: !r.sigue ? (r.orden.baja ? 'Esta orden está dada de baja: no se sigue su cobro.' : 'Esta orden todavía no tiene fechas reales: completa sus datos para ver sus meses.') : null,
      meses: r.meses,
      explicacion: PASOS_AVISO.map((p) => ({ paso: p, etiqueta: ETIQUETA_PASO_AVISO[p], texto: explicarPaso(p, config) })),
    };
  }

  /** Meses en espera de su siguiente paso (con filtros del Dashboard) y sus totales por paso. */
  async pendientes(companyId: number, filtro: FiltroCobros = {}, hoy = hoyEcuador()) {
    const config = await this.getConfig(companyId);
    const lista = await this.ordenesConMeses(companyId, hoy, config);
    const items: ItemCobro[] = [];
    for (const { orden: o, meses } of lista) {
      if (filtro.tipo && o.tipoEntidad !== filtro.tipo) continue;
      if (filtro.region && (o.region ?? 'SIN_REGION') !== filtro.region) continue;
      for (const m of meses) {
        if (m.anteriorAlSeguimiento) continue;
        // CUR por confirmar (aviso aparte, para Contratación Pública): cuenta desde el fin del mes y no suma dinero.
        if (m.cur?.porConfirmar) {
          const diasPc = Math.max(0, diasEntre(m.hasta, hoy));
          items.push({
            contratoId: o.id, numero: o.numero, entidadId: o.entidadId, entidad: o.entidad, tipoEntidad: o.tipoEntidad, region: o.region,
            mes: m.mes, etiquetaMes: m.etiqueta, paso: 'CUR_POR_CONFIRMAR', etiquetaPaso: ETIQUETA_PASO_AVISO.CUR_POR_CONFIRMAR, area: AREA_DEL_PASO_AVISO.CUR_POR_CONFIRMAR, dias: diasPc,
            plazo: config.diasSinCur, detenido: m.cerrado && diasPc > config.diasSinCur, valor: 0, facturas: m.factura?.numeros ?? [], curNumero: m.cur.numero,
          });
        }
        if (!esPaso(m.estado)) continue;
        const paso = m.estado;
        const valor = paso === 'SIN_FACTURA' ? (m.valorEsperado ?? 0) : paso === 'SIN_CUR' ? (m.factura?.total ?? 0) : Math.max(0, m.factura?.saldo ?? 0);
        items.push({
          contratoId: o.id, numero: o.numero, entidadId: o.entidadId, entidad: o.entidad, tipoEntidad: o.tipoEntidad, region: o.region,
          mes: m.mes, etiquetaMes: m.etiqueta, paso, etiquetaPaso: ETIQUETA_PASO[paso], area: AREA_DEL_PASO[paso], dias: m.dias,
          plazo: plazoDelPaso(paso, config), detenido: m.detenido, valor: r2(valor), facturas: m.factura?.numeros ?? [], curNumero: m.cur?.numero ?? null,
        });
      }
    }
    items.sort((a, b) => Number(b.detenido) - Number(a.detenido) || (b.dias ?? -1) - (a.dias ?? -1) || a.entidad.localeCompare(b.entidad, 'es'));
    const totales = Object.fromEntries(
      PASOS_AVISO.map((p) => {
        const de = items.filter((i) => i.paso === p);
        const det = de.filter((i) => i.detenido);
        return [p, { meses: de.length, valor: r2(de.reduce((s, i) => s + i.valor, 0)), detenidos: det.length, valorDetenido: r2(det.reduce((s, i) => s + i.valor, 0)), ordenes: new Set(det.map((i) => i.contratoId)).size }];
      }),
    ) as Record<PasoAviso, { meses: number; valor: number; detenidos: number; valorDetenido: number; ordenes: number }>;
    return { hoy, config, totales, items, explicacion: PASOS_AVISO.map((p) => ({ paso: p, etiqueta: ETIQUETA_PASO_AVISO[p], area: AREA_DEL_PASO_AVISO[p], texto: explicarPaso(p, config) })) };
  }

  /** Dashboard de Contratación Pública. De paso revisa los avisos si hoy aún no se hizo. */
  async detenidos(user: Usuario, filtro: FiltroCobros) {
    const companyId = this.empresa(user);
    const r = await this.pendientes(companyId, filtro);
    void this.revisarSiToca(companyId).catch((e) => this.logger.warn(`No se pudieron revisar los avisos de cobro: ${(e as Error).message}`));
    return r;
  }

  /** Contabilidad: lo que falta cobrar a las entidades públicas, agrupado por entidad. */
  async porCobrarEntidades(user: Usuario) {
    const companyId = this.empresa(user);
    const todo = await this.pendientes(companyId, { tipo: 'PUBLICA' });
    // Contabilidad ve solo los pasos del dinero; el CUR por confirmar es de Contratación Pública.
    const r = { ...todo, items: todo.items.filter((i) => i.paso !== 'CUR_POR_CONFIRMAR'), explicacion: todo.explicacion.filter((e) => e.paso !== 'CUR_POR_CONFIRMAR') };
    const porEntidad = new Map<number, { entidadId: number; entidad: string; items: ItemCobro[] }>();
    for (const i of r.items) {
      const e = porEntidad.get(i.entidadId) ?? { entidadId: i.entidadId, entidad: i.entidad, items: [] };
      e.items.push(i);
      porEntidad.set(i.entidadId, e);
    }
    const resumen = (items: ItemCobro[], paso: PasoAviso) => {
      const x = items.filter((i) => i.paso === paso);
      return { meses: x.length, valor: r2(x.reduce((s, i) => s + i.valor, 0)), detenidos: x.filter((i) => i.detenido).length };
    };
    const entidades = [...porEntidad.values()]
      .map((e) => ({
        entidadId: e.entidadId, entidad: e.entidad, ordenes: new Set(e.items.map((i) => i.contratoId)).size,
        sinFactura: resumen(e.items, 'SIN_FACTURA'), sinCur: resumen(e.items, 'SIN_CUR'), sinPago: resumen(e.items, 'SIN_PAGO'),
        total: r2(e.items.reduce((s, i) => s + i.valor, 0)), detenidos: e.items.filter((i) => i.detenido).length, items: e.items,
      }))
      .sort((a, b) => b.total - a.total);
    const { CUR_POR_CONFIRMAR: _fuera, ...totales } = r.totales;
    return { hoy: r.hoy, config: r.config, totales, entidades, explicacion: r.explicacion };
  }

  // ───────────── CUR (lo registra Contratación Pública) ─────────────

  async guardarCur(user: Usuario, contratoId: number, mes: string, dto: Record<string, unknown>) {
    const companyId = this.empresa(user);
    if (!esMesValido(mes)) throw new BadRequestException('El mes no es válido.');
    const numero = typeof dto.numero === 'string' ? dto.numero.trim().slice(0, 60) : '';
    if (!numero) throw new BadRequestException('Escribe el número del CUR.');
    // La fecha puede faltar: el CUR queda «por confirmar» y Contratación Pública recibe un aviso para completarla.
    const fecha = typeof dto.fecha === 'string' ? dto.fecha.trim() : '';
    if (fecha && (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(`${fecha}T00:00:00Z`)))) throw new BadRequestException('La fecha del CUR no es válida.');
    const hoy = hoyEcuador();
    if (fecha > hoy) throw new BadRequestException('La fecha del CUR no puede ser futura.');
    await this.exigirMes(companyId, contratoId, mes, hoy);
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO "CPCobroMes" ("contratoId", mes, "companyId", "curNumero", "curFecha", "porConfirmar", "updatedBy")
       VALUES ($1, $2, $3, $4, $5::date, $7, $6)
       ON CONFLICT ("contratoId", mes) DO UPDATE SET "curNumero" = EXCLUDED."curNumero", "curFecha" = EXCLUDED."curFecha",
         "porConfirmar" = EXCLUDED."porConfirmar", "updatedBy" = EXCLUDED."updatedBy", "updatedAt" = now()`,
      contratoId, mes, companyId, numero, fecha || null, user.userId, !fecha,
    );
    return this.cobrosDeOrden(user, contratoId);
  }

  async quitarCur(user: Usuario, contratoId: number, mes: string) {
    const companyId = this.empresa(user);
    if (!esMesValido(mes)) throw new BadRequestException('El mes no es válido.');
    await this.exigirMes(companyId, contratoId, mes, hoyEcuador(), true);
    await this.prisma.$executeRawUnsafe(`DELETE FROM "CPCobroMes" WHERE "contratoId" = $1 AND mes = $2 AND "companyId" = $3`, contratoId, mes, companyId);
    return this.cobrosDeOrden(user, contratoId);
  }

  /** La orden es de la empresa y el mes es uno de sus meses (hasta el actual). `permitirViejo`: al quitar, basta que la orden exista. */
  private async exigirMes(companyId: number, contratoId: number, mes: string, hoy: string, permitirViejo = false) {
    const [o] = await cargarOrdenes(this.prisma, companyId, contratoId);
    if (!o) throw new NotFoundException('Orden no encontrada.');
    if (permitirViejo) return;
    const { inicio, fin } = fechasEfectivas(o, hoy);
    if (o.relleno || !periodosDeOrden({ inicio, fin, diaCorte: o.diaCorte }, hoy).some((p) => p.mes === mes)) {
      throw new BadRequestException('Ese mes no es de esta orden o todavía no empieza.');
    }
  }

  // ───────────── Avisos en la campana ─────────────

  private async revisarSiToca(companyId: number) {
    const hoy = hoyEcuador();
    const cfg = await this.getConfig(companyId);
    if (cfg.ultimaRevision === hoy) return;
    await this.revisarAvisos(companyId);
  }

  /**
   * Avisa a cada área lo que le toca: sin factura y sin pago a Contabilidad, sin CUR a Contratación Pública. Un mes se avisa UNA vez
   * por paso (tabla `CPCobroAviso`) y cada persona recibe un solo aviso por paso con los meses nuevos. Sin correos.
   */
  async revisarAvisos(companyId: number, opciones: { simular?: boolean } = {}) {
    const hoy = hoyEcuador();
    const { items } = await this.pendientes(companyId, {}, hoy);
    const avisados = await this.prisma.$queryRawUnsafe<{ contratoId: number; mes: string; paso: string }[]>(
      `SELECT "contratoId", mes, paso FROM "CPCobroAviso" WHERE "companyId" = $1`,
      companyId,
    );
    const ya = new Set(avisados.map((a) => `${a.contratoId}|${a.mes}|${a.paso}`));
    const resumen: { paso: PasoAviso; area: string; nuevos: number; personas: number }[] = [];
    for (const paso of PASOS_AVISO) {
      const nuevos = items.filter((i) => i.paso === paso && i.detenido && !ya.has(`${i.contratoId}|${i.mes}|${i.paso}`));
      if (!nuevos.length) continue;
      const area = AREA_DEL_PASO_AVISO[paso];
      const destino = await this.permisos.getCompanyUserIdsWithWriteAccess(companyId, area);
      resumen.push({ paso, area, nuevos: nuevos.length, personas: destino.length });
      if (opciones.simular || !destino.length) continue;
      const { titulo, mensaje } = mensajeAviso(paso, nuevos.map((i) => ({ paso, entidad: i.entidad, numero: i.numero, mes: i.mes })));
      const link = area === 'CONTABILIDAD' ? '/contabilidad/facturas?pestana=entidades' : nuevos.length === 1 ? `/contratacion-publica/contratos/${nuevos[0].contratoId}?tab=COBROS` : '/contratacion-publica?tab=cur';
      for (const userId of destino) {
        try {
          await this.notificaciones.create({ userId, companyId, title: titulo, message: mensaje, link });
        } catch (e) {
          this.logger.warn(`No se pudo avisar a la persona ${userId}: ${(e as Error).message}`);
        }
      }
      for (const i of nuevos) {
        await this.prisma.$executeRawUnsafe(
          `INSERT INTO "CPCobroAviso" ("contratoId", mes, paso, "companyId") VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
          i.contratoId, i.mes, i.paso, companyId,
        );
      }
    }
    if (!opciones.simular) {
      await this.prisma.$executeRawUnsafe(`UPDATE "CPCobroConfig" SET "ultimaRevision" = $2::date WHERE "companyId" = $1`, companyId, hoy);
    }
    return { hoy, simulado: !!opciones.simular, avisos: resumen };
  }

  /** Para Cloud Scheduler (job NO creado): revisa todas las empresas que usan Contratación Pública. */
  async revisarTodas(opciones: { simular?: boolean } = {}) {
    const empresas = await this.prisma.$queryRawUnsafe<{ companyId: number }[]>(`SELECT DISTINCT "companyId" FROM "CPContrato"`);
    const out: unknown[] = [];
    for (const e of empresas) {
      try {
        await this.getConfig(e.companyId);
        out.push({ companyId: e.companyId, ...(await this.revisarAvisos(e.companyId, opciones)) });
      } catch (err) {
        this.logger.warn(`Avisos de cobro de la empresa ${e.companyId}: ${(err as Error).message}`);
      }
    }
    return { empresas: out.length, detalle: out };
  }

  // ───────────── Sugerencia para Contabilidad ─────────────

  /**
   * Al facturar a un cliente que es una entidad de Contratación Pública: sus órdenes y qué meses ya tienen factura. El cliente se
   * reconoce por el RUC y, si no lo tiene, por el nombre (solo para SUGERIR: lo que se guarda en la factura son ids).
   */
  async sugerirOrdenes(user: Usuario, q: { salesClientId?: number | null; identificacion?: string; nombre?: string; facturaId?: number | null }) {
    const companyId = this.empresa(user);
    const hoy = hoyEcuador();
    const solo = (s?: string | null) => (s ?? '').replace(/\D/g, '');
    const norm = (s?: string | null) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    let ruc = solo(q.identificacion);
    const nombres = new Set<string>([norm(q.nombre)]);
    if (q.salesClientId) {
      const [c] = await this.prisma.$queryRawUnsafe<{ name: string; ruc: string | null; razonSocial: string | null }[]>(
        `SELECT name, ruc, "razonSocial" FROM "SalesClient" WHERE id = $1 AND "companyId" = $2`, q.salesClientId, companyId,
      );
      if (c) {
        ruc = ruc || solo(c.ruc);
        nombres.add(norm(c.name));
        nombres.add(norm(c.razonSocial));
      }
    }
    nombres.delete('');
    const entidades = await this.prisma.$queryRawUnsafe<{ id: number; nombre: string; ruc: string | null }[]>(
      `SELECT id, nombre, ruc FROM "CPEntidadPublica" WHERE "companyId" = $1 AND archivada = false`, companyId,
    );
    const ids = new Set(entidades.filter((e) => (ruc.length >= 10 && solo(e.ruc) === ruc) || nombres.has(norm(e.nombre))).map((e) => e.id));
    if (!ids.size) return { ordenes: [] };
    const config = await this.getConfig(companyId);
    const lista = (await this.ordenesConMeses(companyId, hoy, config)).filter((r) => ids.has(r.orden.entidadId) && r.sigue && r.meses.length);
    const otras = await this.prisma.$queryRawUnsafe<{ cpContratoId: number; cpMes: string; numero: string | null }[]>(
      `SELECT "cpContratoId", "cpMes", numero FROM "ContabFactura" WHERE "companyId" = $1 AND "cpContratoId" IS NOT NULL AND estado <> 'ANULADA' AND ($2::int IS NULL OR id <> $2::int)`,
      companyId, q.facturaId ?? null,
    );
    const conFactura = new Map(otras.map((f) => [`${f.cpContratoId}|${f.cpMes}`, f.numero ?? 'borrador']));
    const ordenes = lista.map((r) => {
      const meses = r.meses.map((m) => ({ mes: m.mes, etiqueta: m.etiqueta, cerrado: m.cerrado, enCurso: m.enCurso, facturaNumero: conFactura.get(`${r.orden.id}|${m.mes}`) ?? null, conCur: !!m.cur }));
      const sugerido = meses.find((m) => !m.facturaNumero && !m.conCur)?.mes ?? null;
      return { contratoId: r.orden.id, numero: r.orden.numero, entidad: r.orden.entidad, estado: r.orden.estado, sugerido, meses };
    });
    ordenes.sort((a, b) => Number(!!b.sugerido) - Number(!!a.sugerido) || a.numero.localeCompare(b.numero, 'es'));
    return { ordenes };
  }

  /** Liga (o desliga con `contratoId` null) una factura ya hecha a una orden y un mes. */
  async ligarFactura(user: Usuario, facturaId: number, dto: Record<string, unknown>) {
    const companyId = this.empresa(user);
    const liga = await validarLigaOrden(this.prisma, companyId, dto.contratoId, dto.mes, hoyEcuador());
    const n = await this.prisma.$executeRawUnsafe(
      `UPDATE "ContabFactura" SET "cpContratoId" = $3, "cpMes" = $4 WHERE id = $1 AND "companyId" = $2`,
      facturaId, companyId, liga?.contratoId ?? null, liga?.mes ?? null,
    );
    if (!n) throw new NotFoundException('Factura no encontrada.');
    return { ok: true, contratoId: liga?.contratoId ?? null, mes: liga?.mes ?? null };
  }
}
