import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { diaDDMMAAAA, diaEcuador } from '../../common/utils/viaje-fechas.util';
import { ordenarPendientes, plural, type Pendiente } from '../../common/utils/pendientes.util';
import { r2 } from '../ventas/cotizador-precios.util';
import { ContabilidadService } from './contabilidad.service';
import { FacturacionService } from './facturacion.service';
import { FacturacionFase3Service } from './facturacion-fase3.service';
import { CajaChicaService } from './caja-chica.service';
import { EmisoresService } from './emisores.service';
import { AtsService } from './ats.service';

const filtroEmisor = (ids?: number[]) => ids ?? null;

/** Promedio de días pesado por monto (los cobros grandes pesan más que los chicos). */
function promedioPesado(filas: { monto: number; dias: number }[]) {
  const total = filas.reduce((s, f) => s + f.monto, 0);
  if (filas.length === 0 || total <= 0) return { dias: null as number | null, cobros: filas.length, monto: r2(total) };
  return { dias: Math.round((filas.reduce((s, f) => s + f.monto * f.dias, 0) / total) * 10) / 10, cobros: filas.length, monto: r2(total) };
}

/**
 * Indicadores de resumen de Contabilidad (2026-12-15): días promedio de cobro público/privado (M-042), balance APROXIMADO de activo y
 * pasivo (M-068) y el panel «Pendientes y recomendaciones» (M-055). Solo lectura: nada de aquí escribe en la base.
 */
@Injectable()
export class ContabilidadResumenService {
  private readonly logger = new Logger(ContabilidadResumenService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly conta: ContabilidadService,
    private readonly fact: FacturacionService,
    private readonly fase3: FacturacionFase3Service,
    private readonly cajas: CajaChicaService,
    private readonly emisores: EmisoresService,
    private readonly ats: AtsService,
  ) {}

  // ───────────── M-042 · días promedio de cobro y de pago a proveedores ─────────────

  /**
   * Días entre la emisión de la factura y cada cobro del periodo (sin retenciones: no es dinero que entra), pesado por monto,
   * separado por sector del cliente (público / privado / sin definir). Y los días entre la factura de un proveedor a crédito y
   * cada pago que se le hizo en el periodo.
   */
  async dias(companyId: number, desde: string, hasta: string, emisorIds?: number[]) {
    const cobros = await this.prisma.$queryRaw<{ monto: number; dias: number; sector: string | null }[]>`
      SELECT c."monto"::float8 AS "monto", (c."fecha" - f."fechaEmision")::int AS "dias", NULLIF(cl."extra"->>'sector', '') AS "sector"
      FROM "ContabCobro" c JOIN "ContabFactura" f ON f."id" = c."facturaId"
        LEFT JOIN "SalesClient" cl ON cl."id" = f."salesClientId" AND cl."companyId" = f."companyId"
      WHERE c."companyId" = ${companyId} AND f."estado" = 'EMITIDA' AND c."forma" <> 'RETENCION' AND f."fechaEmision" IS NOT NULL
        AND c."fecha" BETWEEN ${desde}::date AND ${hasta}::date
        AND (${filtroEmisor(emisorIds)}::int[] IS NULL OR f."emisorId" = ANY(${filtroEmisor(emisorIds)}::int[]))`;
    const ok = cobros.map((c) => ({ monto: c.monto, dias: Math.max(0, c.dias), sector: c.sector }));
    const pagos = await this.prisma.$queryRaw<{ monto: number; dias: number }[]>`
      SELECT p."monto"::float8 AS "monto", (p."fecha" - g."fechaEmision")::int AS "dias"
      FROM "ContabPagoGasto" p JOIN "ContabGasto" g ON g."id" = p."gastoId"
      WHERE p."companyId" = ${companyId} AND g."estado" <> 'ANULADO' AND g."formaPago" = 'CREDITO' AND NOT p."automatico" AND p."medio" <> 'RETENCION'
        AND p."fecha" BETWEEN ${desde}::date AND ${hasta}::date
        AND (${filtroEmisor(emisorIds)}::int[] IS NULL OR g."emisorId" = ANY(${filtroEmisor(emisorIds)}::int[]))`;
    return {
      desde, hasta,
      cobro: {
        publico: promedioPesado(ok.filter((c) => c.sector === 'PUBLICO')),
        privado: promedioPesado(ok.filter((c) => c.sector === 'PRIVADO')),
        sinDefinir: promedioPesado(ok.filter((c) => c.sector !== 'PUBLICO' && c.sector !== 'PRIVADO')),
        todos: promedioPesado(ok),
      },
      pagoProveedores: promedioPesado(pagos.map((p) => ({ monto: p.monto, dias: Math.max(0, p.dias) }))),
    };
  }

  // ───────────── M-068 · balance aproximado ─────────────

  /**
   * Composición APROXIMADA de lo que la empresa tiene (activo) y debe (pasivo) con lo que la plataforma ya sabe. No es el balance
   * contable: no hay plan de cuentas, inventarios, activos fijos ni patrimonio. El balance exacto llega con el plan de cuentas.
   */
  async balanceAproximado(companyId: number, emisorIds?: number[]) {
    const hoy = diaEcuador(new Date());
    const mesActual = hoy.slice(0, 7);
    const [a, m] = hoy.split('-').map(Number);
    const mesAnterior = new Date(Date.UTC(a, m - 2, 1)).toISOString().slice(0, 7);
    const primerDiaAnterior = `${mesAnterior}-01`;
    const emisor = filtroEmisor(emisorIds);

    const [cartera, cajasLista, banco, proveedores, retenciones, iva, personal] = await Promise.all([
      this.fase3.reporteCartera(companyId, emisorIds),
      this.cajas.listar(companyId, emisorIds).then((l) => l as unknown as { estado: string; saldo: number }[]),
      this.prisma.$queryRaw<{ neto: number }[]>`
        SELECT COALESCE(SUM(m."monto"), 0)::float8 AS "neto"
        FROM "ContabExtractoMov" m JOIN "ContabExtracto" e ON e."id" = m."extractoId"
        WHERE m."companyId" = ${companyId} AND m."estado" = 'CONCILIADO'
          AND (${emisor}::int[] IS NULL OR e."emisorId" = ANY(${emisor}::int[]))`,
      this.prisma.$queryRaw<{ saldo: number }[]>`
        SELECT COALESCE(SUM(GREATEST(g."total" - COALESCE((SELECT SUM(x."monto") FROM "ContabPagoGasto" x WHERE x."gastoId" = g."id"), 0), 0)), 0)::float8 AS "saldo"
        FROM "ContabGasto" g WHERE g."companyId" = ${companyId} AND g."estado" <> 'ANULADO'
          AND (${emisor}::int[] IS NULL OR g."emisorId" = ANY(${emisor}::int[]))`,
      this.prisma.$queryRaw<{ total: number }[]>`
        SELECT COALESCE(SUM("total"), 0)::float8 AS "total" FROM "ContabRetencionEmitida"
        WHERE "companyId" = ${companyId} AND "estado" = 'EMITIDA' AND "fecha" >= ${primerDiaAnterior}::date
          AND (${emisor}::int[] IS NULL OR "emisorId" = ANY(${emisor}::int[]))`,
      this.prisma.$queryRaw<{ ventas: number; compras: number }[]>`
        SELECT
          (COALESCE((SELECT SUM(f."iva") FROM "ContabFactura" f WHERE f."companyId" = ${companyId} AND f."estado" = 'EMITIDA' AND to_char(f."fechaEmision", 'YYYY-MM') = ${mesActual}
              AND (${emisor}::int[] IS NULL OR f."emisorId" = ANY(${emisor}::int[]))), 0)
           - COALESCE((SELECT SUM(n."iva") FROM "ContabNotaCredito" n WHERE n."companyId" = ${companyId} AND to_char(n."fecha", 'YYYY-MM') = ${mesActual}
              AND (${emisor}::int[] IS NULL OR n."emisorId" = ANY(${emisor}::int[]))), 0))::float8 AS "ventas",
          COALESCE((SELECT SUM(g."iva") FROM "ContabGasto" g WHERE g."companyId" = ${companyId} AND g."estado" <> 'ANULADO' AND to_char(g."fechaEmision", 'YYYY-MM') = ${mesActual}
              AND g."sustento" IN ('01', '03', '06')
              AND (${emisor}::int[] IS NULL OR g."emisorId" = ANY(${emisor}::int[]))), 0)::float8 AS "compras"`,
      this.conta.getDashboard(companyId, undefined, '2020-01-01', hoy, {}, emisorIds).then((x: any) => Number(x?.kpis?.por_pagar_usd ?? 0)).catch(() => 0),
    ]);

    const caja = r2(cajasLista.filter((c) => c.estado === 'ABIERTA').reduce((s, c) => s + c.saldo, 0));
    const bancos = r2(Math.max(0, banco[0]?.neto ?? 0));
    const ivaMes = r2(Math.max(0, (iva[0]?.ventas ?? 0) - (iva[0]?.compras ?? 0)));
    const activo = [
      { clave: 'cartera', etiqueta: 'Cartera por cobrar', monto: r2(cartera.totales.total), nota: 'Lo que los clientes deben hoy por facturas emitidas.' },
      { clave: 'caja', etiqueta: 'Caja chica', monto: caja, nota: 'Efectivo que queda en las cajas chicas abiertas.' },
      { clave: 'bancos', etiqueta: 'Bancos (lo conciliado hasta hoy)', monto: bancos, nota: 'Suma neta (entradas menos salidas) de todos los movimientos ya conciliados, de todos los estados de cuenta y sin importar el periodo elegido. No es el saldo del banco.' },
    ];
    const pasivo = [
      { clave: 'proveedores', etiqueta: 'Cuentas por pagar a proveedores', monto: r2(proveedores[0]?.saldo ?? 0), nota: 'Saldo de los comprobantes de gasto sin pagar.' },
      { clave: 'personal', etiqueta: 'Por pagar al personal de custodia', monto: r2(Math.max(0, personal)), nota: 'Viajes ya hechos que todavía no se pagan.' },
      { clave: 'retenciones', etiqueta: 'Retenciones por pagar al SRI', monto: r2(retenciones[0]?.total ?? 0), nota: `Retenciones emitidas desde el ${diaDDMMAAAA(primerDiaAnterior)}: se asumen sin declarar.` },
      { clave: 'iva', etiqueta: 'IVA del mes por pagar', monto: ivaMes, nota: 'IVA de ventas del mes menos el IVA de compras que da crédito tributario (sustento 01, 03 y 06); estimado.' },
    ];
    const sum = (l: { monto: number }[]) => r2(l.reduce((s, x) => s + x.monto, 0));
    return {
      fecha: hoy,
      aviso: 'Aproximado: el balance exacto llega con el plan de cuentas.',
      activo: { items: activo, total: sum(activo) },
      pasivo: { items: pasivo, total: sum(pasivo) },
      diferencia: r2(sum(activo) - sum(pasivo)),
      noIncluye: 'Inventarios, activos fijos, anticipos, aportes ni patrimonio.',
    };
  }

  // ───────────── M-055 · pendientes y recomendaciones ─────────────

  async pendientes(companyId: number, emisorIds?: number[]): Promise<{ generado: string; pendientes: Pendiente[]; revisadas: number }> {
    const hoy = diaEcuador(new Date());
    const emisor = filtroEmisor(emisorIds);
    const reglas: (() => Promise<Pendiente[]>)[] = [
      // Facturas vencidas (saldo > 0 y fecha de vencimiento pasada)
      async () => {
        const cartera = await this.fase3.reporteCartera(companyId, emisorIds);
        const vencidas = cartera.facturas.filter((f) => (f.diasVencida ?? 0) > 0);
        const monto = r2(vencidas.reduce((s, f) => s + f.saldo, 0));
        const peor = vencidas.reduce((mx, f) => Math.max(mx, f.diasVencida ?? 0), 0);
        return [{
          clave: 'facturas-vencidas', titulo: plural(vencidas.length, 'factura vencida', 'facturas vencidas'),
          detalle: `Los clientes deben ${'$' + monto.toFixed(2)} fuera de plazo; la más antigua lleva ${peor} días. Conviene cobrar o enviar un recordatorio.`,
          cantidad: vencidas.length, monto, gravedad: peor > 60 ? 'alta' : 'media',
          enlace: '/contabilidad/facturas?pestana=facturas&todas=1&cobro=VENCIDA', accion: 'Ver facturas vencidas',
        }];
      },
      // Borradores sin emitir
      async () => {
        const [r] = await this.prisma.$queryRaw<{ n: number; viejo: number | null }[]>`
          SELECT COUNT(*)::int AS "n", MAX(${hoy}::date - f."createdAt"::date)::int AS "viejo" FROM "ContabFactura" f
          WHERE f."companyId" = ${companyId} AND f."estado" = 'BORRADOR' AND (${emisor}::int[] IS NULL OR f."emisorId" = ANY(${emisor}::int[]))`;
        return [{
          clave: 'borradores', titulo: plural(r.n, 'borrador de factura sin emitir', 'borradores de factura sin emitir'),
          detalle: `Mientras sigan en borrador no cuentan como venta ni se pueden cobrar${r.viejo ? `; el más viejo tiene ${r.viejo} días` : ''}. Revísalos y emítelos o elimínalos.`,
          cantidad: r.n, gravedad: (r.viejo ?? 0) > 7 ? 'media' : 'baja',
          enlace: '/contabilidad/facturas?pestana=facturas&todas=1&estado=BORRADOR', accion: 'Ver borradores',
        }];
      },
      // Ventas ganadas sin factura
      async () => {
        const n = (await this.fact.porFacturar(companyId, emisorIds)).filter((p) => p.facturaBorradorId === null).length;
        return [{
          clave: 'por-facturar', titulo: plural(n, 'venta ganada sin factura', 'ventas ganadas sin factura'),
          detalle: 'Ventas cerradas en Ventas y CRM que todavía no se facturan.',
          cantidad: n, gravedad: 'media', enlace: '/contabilidad/facturas?pestana=por-facturar', accion: 'Facturar',
        }];
      },
      // Viajes sin tarifa
      async () => {
        const dash: any = await this.conta.getDashboard(companyId, undefined, '2020-01-01', hoy, {}, emisorIds);
        const n = Number(dash?.kpis?.viajes_sin_tarifa ?? 0);
        return [{
          clave: 'viajes-sin-tarifa', titulo: plural(n, 'viaje sin tarifa definida', 'viajes sin tarifa definida'),
          detalle: 'Se cuentan como $0 en lo que se paga al personal hasta que se defina la tarifa de su tipo de custodia.',
          cantidad: n, gravedad: 'alta', enlace: '/contabilidad/configuracion?pestana=tarifas', accion: 'Definir tarifas',
        }];
      },
      // Retenciones emitidas sin autorización del SRI
      async () => {
        const [r] = await this.prisma.$queryRaw<{ n: number; total: number }[]>`
          SELECT COUNT(*)::int AS "n", COALESCE(SUM("total"), 0)::float8 AS "total" FROM "ContabRetencionEmitida"
          WHERE "companyId" = ${companyId} AND "estado" = 'EMITIDA' AND COALESCE("autorizacion", '') = ''
            AND (${emisor}::int[] IS NULL OR "emisorId" = ANY(${emisor}::int[]))`;
        return [{
          clave: 'retenciones-sin-autorizar', titulo: plural(r.n, 'retención emitida sin autorización del SRI', 'retenciones emitidas sin autorización del SRI'),
          detalle: 'Anota el número de autorización de cada retención: sin él el ATS lo reclama y el proveedor no puede usarla.',
          cantidad: r.n, monto: r2(r.total), gravedad: 'media', enlace: '/contabilidad/gastos?pestana=retenciones', accion: 'Ver retenciones',
        }];
      },
      // Certificado digital por vencer o vencido
      async () => {
        const lista = (await this.emisores.listar(companyId)).filter((e) => e.activo && e.certificado?.venceEl && (!emisorIds || emisorIds.includes(e.id)));
        const dias = (iso: string) => Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000);
        const cerca = lista.filter((e) => dias(e.certificado!.venceEl as string) <= 30);
        const peor = cerca.length ? Math.min(...cerca.map((e) => dias(e.certificado!.venceEl as string))) : 0;
        return [{
          clave: 'certificado', titulo: cerca.length === 1 ? `El certificado de ${cerca[0].nombre} ${peor < 0 ? 'está vencido' : `vence en ${peor} días`}` : plural(cerca.length, 'certificado por vencer o vencido', 'certificados por vencer o vencidos'),
          detalle: 'Sin certificado vigente no se pueden firmar comprobantes electrónicos. Renuévalo con la entidad certificadora y súbelo en la empresa.',
          cantidad: cerca.length, gravedad: peor <= 7 ? 'alta' : 'media', enlace: '/contabilidad/configuracion?pestana=empresas', accion: 'Ver empresas',
        }];
      },
      // Movimientos del banco sin conciliar
      async () => {
        const [r] = await this.prisma.$queryRaw<{ n: number }[]>`
          SELECT COUNT(*)::int AS "n" FROM "ContabExtractoMov" m JOIN "ContabExtracto" e ON e."id" = m."extractoId"
          WHERE m."companyId" = ${companyId} AND m."estado" = 'PENDIENTE' AND (${emisor}::int[] IS NULL OR e."emisorId" = ANY(${emisor}::int[]))`;
        return [{
          clave: 'sin-conciliar', titulo: plural(r.n, 'movimiento del banco sin conciliar', 'movimientos del banco sin conciliar'),
          detalle: 'Empareja cada movimiento con su cobro o pago, o márcalo «sin pareja» con una nota.',
          cantidad: r.n, gravedad: 'media', enlace: '/contabilidad/conciliacion', accion: 'Conciliar',
        }];
      },
      // Cuentas por pagar vencidas
      async () => {
        const [r] = await this.prisma.$queryRaw<{ n: number; saldo: number }[]>`
          SELECT COUNT(*)::int AS "n", COALESCE(SUM(s."saldo"), 0)::float8 AS "saldo" FROM (
            SELECT g."total" - COALESCE((SELECT SUM(x."monto") FROM "ContabPagoGasto" x WHERE x."gastoId" = g."id"), 0) AS "saldo", g."fechaVencimiento"
            FROM "ContabGasto" g WHERE g."companyId" = ${companyId} AND g."estado" <> 'ANULADO' AND g."fechaVencimiento" IS NOT NULL
              AND (${emisor}::int[] IS NULL OR g."emisorId" = ANY(${emisor}::int[]))) s
          WHERE s."saldo" > 0.009 AND s."fechaVencimiento" < ${hoy}::date`;
        return [{
          clave: 'proveedores-vencidos', titulo: plural(r.n, 'comprobante de proveedor vencido', 'comprobantes de proveedores vencidos'),
          detalle: 'Facturas de proveedores a crédito cuyo plazo ya pasó y siguen con saldo.',
          cantidad: r.n, monto: r2(r.saldo), gravedad: 'media', enlace: '/contabilidad/gastos?pestana=por-pagar', accion: 'Ver cuentas por pagar',
        }];
      },
      // ATS con errores (mes anterior, por empresa activa)
      async () => {
        // El ATS de un mes se presenta el mes siguiente: se revisa el del mes anterior (por presentar) y el del mes en curso (se va armando).
        const [a, m] = hoy.split('-').map(Number);
        const meses = [new Date(Date.UTC(a, m - 2, 1)).toISOString().slice(0, 7), hoy.slice(0, 7)];
        const activas = (await this.emisores.basicos(companyId)).filter((e) => e.activo && (!emisorIds || emisorIds.includes(e.id))).slice(0, 6);
        let errores = 0;
        const nombres: string[] = [];
        const mesesConError: string[] = [];
        for (const mes of meses) {
          for (const e of activas) {
            try {
              const v = await this.ats.validar(companyId, e.id, mes);
              const n = v.problemas.filter((p: { nivel: string }) => p.nivel === 'ERROR').length;
              if (n > 0) { errores += n; if (!nombres.includes(e.nombre)) nombres.push(e.nombre); if (!mesesConError.includes(mes)) mesesConError.push(mes); }
            } catch { /* empresa sin datos para el ATS: no es un error que reportar aquí */ }
          }
        }
        return [{
          clave: 'ats-errores', titulo: `${plural(errores, 'error', 'errores')} en el ATS de ${mesesConError.map((x) => x.split('-').reverse().join('/')).join(' y ')}`,
          detalle: `Hay que corregirlos antes de presentarlo al SRI${nombres.length ? ` (${nombres.join(', ')})` : ''}.`,
          cantidad: errores, gravedad: 'alta', enlace: '/contabilidad?pestana=reportes&reporte=ats', accion: 'Revisar el ATS',
        }];
      },
    ];
    const salidas = await Promise.all(reglas.map((r) => r().catch((err) => { this.logger.warn(`Regla de pendientes falló: ${(err as Error).message}`); return [] as Pendiente[]; })));
    return { generado: new Date().toISOString(), pendientes: ordenarPendientes(salidas.flat()), revisadas: reglas.length };
  }
}
