import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { diasDelMes, mesActualEcuador } from '../../common/utils/viaje-fechas.util';
import { r2 } from '../ventas/cotizador-precios.util';
import { basesPorTarifa } from './facturacion-fase3.service';
import { EmisoresService } from './emisores.service';
import { TIPOS_CON_AUTORIZACION, problemaIdentificacionProveedor } from './gastos.util';
import {
  CASILLA_IVA, construirXmlAts, razonSocialAts, totalRetIva, totalRetRenta,
  type AnuladoAts, type CompraAts, type DatosAts, type RetencionAts, type VentaAts,
} from './ats.util';

export interface ProblemaAts {
  nivel: 'ERROR' | 'AVISO';
  seccion: 'INFORMANTE' | 'COMPRAS' | 'VENTAS' | 'ANULADOS';
  documento: string;
  detalle: string;
  enlace: string | null;
}

/** Tipos de comprobante que el ATS acepta en compras (tabla 4 del SRI). */
const TIPOS_ATS_COMPRAS = ['01', '02', '03', '04', '05', '08', '09', '11', '12', '20', '41'];
const NUMERO_SERIE = /^(\d{3})-(\d{3})-(\d{1,9})$/;
const ENLACE_SRI = '/contabilidad/configuracion?pestana=empresas';
const ENLACE_FACTURAS = '/contabilidad/facturas';

const CODIGO_ID_CLIENTE: Record<string, string> = { RUC: '04', CEDULA: '05', PASAPORTE: '06', CONSUMIDOR_FINAL: '07', EXTERIOR: '08' };
const CODIGO_ID_PROV: Record<string, string> = { RUC: '01', CEDULA: '02', PASAPORTE: '03' };
const FORMA_PAGO: Record<string, string> = { EFECTIVO: '01', TARJETA: '19' };

interface GastoAts {
  id: number; tipoComprobante: string; numero: string; autorizacion: string; fechaEmision: string; sustento: string;
  subtotal15: number; subtotal5: number; subtotal0: number; subtotalNoObjeto: number; subtotalExento: number; iva: number; total: number;
  proveedorId: number; proveedorNombre: string; proveedorTipoId: string; proveedorIdentificacion: string;
}
interface RetencionFila {
  id: number; gastoId: number; establecimiento: string; puntoEmision: string; secuencial: number; fecha: string; autorizacion: string;
}
interface LineaRetFila { retencionId: number; impuesto: string; codigo: string; base: number; porcentaje: number; valor: number }

/**
 * Etapa 2 · ATS en XML (2026-12-07). Lee compras (gastos), ventas (facturas internas y notas de crédito), retenciones
 * emitidas y recibidas de un mes, valida lo que el SRI exige y arma el XML con `ats.util.ts`. Todo por companyId.
 */
@Injectable()
export class AtsService {
  constructor(private readonly prisma: PrismaService, private readonly emisores: EmisoresService) {}

  private mesValido(mes?: string): string {
    const m = (mes ?? '').trim() || mesActualEcuador();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m) || m < '2015-01') throw new BadRequestException('Elige el mes con el formato AAAA-MM (ejemplo: 2026-12).');
    return m;
  }

  /** Junta los datos del mes y los problemas. Lo comparten la validación y el XML. */
  private async preparar(companyId: number, emisorId: number, mesIn?: string) {
    const mes = this.mesValido(mesIn);
    const { desde, hasta } = diasDelMes(mes);
    const problemas: ProblemaAts[] = [];
    const error = (seccion: ProblemaAts['seccion'], documento: string, detalle: string, enlace: string | null) =>
      problemas.push({ nivel: 'ERROR', seccion, documento, detalle, enlace });
    const aviso = (seccion: ProblemaAts['seccion'], documento: string, detalle: string, enlace: string | null) =>
      problemas.push({ nivel: 'AVISO', seccion, documento, detalle, enlace });

    // ───── Informante ─────
    // El ATS es una declaración por RUC: se arma SOLO con lo de la empresa elegida, nunca mezclando dos RUC.
    const sri = await this.emisores.fila(companyId, emisorId);
    const ruc = (sri?.ruc ?? '').trim();
    const razonSocial = (sri?.razonSocial ?? '').trim();
    if (!/^\d{13}$/.test(ruc)) error('INFORMANTE', `Datos de ${sri.nombre}`, `Falta el RUC de ${sri.nombre} (13 dígitos). Escríbelo en Configuración → Empresas.`, ENLACE_SRI);
    if (!razonSocialAts(razonSocial)) error('INFORMANTE', `Datos de ${sri.nombre}`, `Falta la razón social de ${sri.nombre}. Escríbela en Configuración → Empresas.`, ENLACE_SRI);

    // ───── Compras ─────
    const gastos = await this.prisma.$queryRaw<GastoAts[]>`
      SELECT g."id", g."tipoComprobante", g."numero", g."autorizacion", g."fechaEmision"::text AS "fechaEmision", g."sustento",
        g."subtotal15"::float8 AS "subtotal15", g."subtotal5"::float8 AS "subtotal5", g."subtotal0"::float8 AS "subtotal0",
        g."subtotalNoObjeto"::float8 AS "subtotalNoObjeto", g."subtotalExento"::float8 AS "subtotalExento",
        g."iva"::float8 AS "iva", g."total"::float8 AS "total", g."proveedorId", p."razonSocial" AS "proveedorNombre",
        p."tipoIdentificacion" AS "proveedorTipoId", p."identificacion" AS "proveedorIdentificacion"
      FROM "ContabGasto" g JOIN "ContabProveedor" p ON p."id" = g."proveedorId"
      WHERE g."companyId" = ${companyId} AND g."emisorId" = ${emisorId} AND g."estado" <> 'ANULADO' AND g."fechaEmision" >= ${desde}::date AND g."fechaEmision" <= ${hasta}::date
      ORDER BY g."fechaEmision", g."numero", g."id"`;
    const gastoIds = gastos.map((g) => g.id);
    const retenciones = gastoIds.length
      ? await this.prisma.$queryRaw<RetencionFila[]>`
          SELECT "id", "gastoId", "establecimiento", "puntoEmision", "secuencial", "fecha"::text AS "fecha", "autorizacion"
          FROM "ContabRetencionEmitida" WHERE "companyId" = ${companyId} AND "estado" = 'EMITIDA' AND "gastoId" = ANY(${gastoIds}::int[])`
      : [];
    const lineasRet = retenciones.length
      ? await this.prisma.$queryRaw<LineaRetFila[]>`
          SELECT "retencionId", "impuesto", "codigo", "base"::float8 AS "base", "porcentaje"::float8 AS "porcentaje", "valor"::float8 AS "valor"
          FROM "ContabRetencionEmitidaLinea" WHERE "retencionId" = ANY(${retenciones.map((r) => r.id)}::int[]) ORDER BY "orden", "id"`
      : [];
    const pagos = gastoIds.length
      ? await this.prisma.$queryRaw<{ gastoId: number; medio: string; monto: number }[]>`
          SELECT "gastoId", "medio", SUM("monto")::float8 AS "monto" FROM "ContabPagoGasto"
          WHERE "gastoId" = ANY(${gastoIds}::int[]) AND "medio" <> 'RETENCION' GROUP BY "gastoId", "medio" ORDER BY "gastoId", SUM("monto") DESC`
      : [];

    const compras: CompraAts[] = [];
    const proveedoresMalos = new Map<number, { nombre: string; id: string; motivo: string; gastos: number }>();
    for (const g of gastos) {
      if (!TIPOS_ATS_COMPRAS.includes(g.tipoComprobante)) continue;
      const doc = `Gasto ${g.numero} · ${g.proveedorNombre}`;
      const enlace = `/contabilidad/gastos?gasto=${g.id}`;
      let bien = true;

      // Proveedor
      if (g.proveedorTipoId === 'EXTERIOR') {
        proveedoresMalos.set(g.proveedorId, { nombre: g.proveedorNombre, id: g.proveedorIdentificacion, gastos: (proveedoresMalos.get(g.proveedorId)?.gastos ?? 0) + 1,
          motivo: 'es un proveedor del exterior: los pagos al exterior no se incluyen en este ATS. Decláralos aparte en el programa DIMM del SRI (donde se cargan los anexos antes de enviarlos).' });
        bien = false;
      } else {
        const prob = problemaIdentificacionProveedor(g.proveedorTipoId, g.proveedorIdentificacion);
        if (prob) {
          proveedoresMalos.set(g.proveedorId, { nombre: g.proveedorNombre, id: g.proveedorIdentificacion, gastos: (proveedoresMalos.get(g.proveedorId)?.gastos ?? 0) + 1, motivo: prob });
          bien = false;
        }
      }

      // Número y autorización
      const m = NUMERO_SERIE.exec(g.numero);
      if (!m) {
        error('COMPRAS', doc, `El número «${g.numero}» no tiene la forma 001-001-000000123 (establecimiento, punto de emisión y secuencial). Corrige el gasto.`, enlace);
        bien = false;
      }
      if (!g.autorizacion) {
        error('COMPRAS', doc, TIPOS_CON_AUTORIZACION.includes(g.tipoComprobante)
          ? 'Falta el número de autorización del SRI del comprobante. Ábrelo y escríbelo (está en la factura o en su XML).'
          : 'El comprobante no tiene número de autorización y el ATS lo exige. Ábrelo y escríbelo (está en el comprobante).', enlace);
        bien = false;
      }

      // Retención vigente
      let retencion: RetencionAts | null = null;
      const r = retenciones.find((x) => x.gastoId === g.id);
      if (r) {
        retencion = {
          establecimiento: r.establecimiento, puntoEmision: r.puntoEmision, secuencial: r.secuencial, fecha: r.fecha, autorizacion: r.autorizacion,
          air: [], iva: { bien10: 0, serv20: 0, bienes30: 0, serv50: 0, servicios70: 0, serv100: 0 },
        };
        for (const l of lineasRet.filter((x) => x.retencionId === r.id)) {
          if (l.impuesto === 'RENTA') retencion.air.push({ codigo: l.codigo, base: l.base, porcentaje: l.porcentaje, valor: l.valor });
          else {
            const casilla = CASILLA_IVA[l.codigo];
            if (casilla) retencion.iva[casilla] = r2(retencion.iva[casilla] + l.valor);
            else if (l.valor > 0) {
              error('COMPRAS', doc, `La retención de IVA usa el código ${l.codigo}, que el ATS no reconoce (solo 9, 10, 1, 11, 2 y 3). Anula la retención y emítela con un código válido.`, enlace);
              bien = false;
            }
          }
        }
        if (!r.autorizacion) {
          error('COMPRAS', doc, `Escribe la autorización de la retención ${r.establecimiento}-${r.puntoEmision}-${String(r.secuencial).padStart(9, '0')} (si la emitiste por fuera de esta app, copia su número y autorización) o anúlala.`, `/contabilidad/gastos?pestana=retenciones&retencion=${r.id}`);
          bien = false;
        }
      }
      if (!bien) continue;

      const medios = pagos.filter((p) => p.gastoId === g.id).map((p) => FORMA_PAGO[p.medio] ?? '20');
      compras.push({
        codSustento: g.sustento, tpIdProv: CODIGO_ID_PROV[g.proveedorTipoId] ?? '01', idProv: g.proveedorIdentificacion,
        denoProv: razonSocialAts(g.proveedorNombre), tipoComprobante: g.tipoComprobante,
        fechaRegistro: g.fechaEmision, fechaEmision: g.fechaEmision,
        establecimiento: m![1], puntoEmision: m![2], secuencial: String(Number(m![3])), autorizacion: g.autorizacion,
        baseNoGraIva: g.subtotalNoObjeto, baseImponible: g.subtotal0, baseImpGrav: r2(g.subtotal15 + g.subtotal5), baseImpExe: g.subtotalExento,
        montoIva: g.iva, total: g.total, formasPago: medios.length ? [...new Set(medios)] : ['20'], retencion,
      });
    }
    for (const [id, p] of proveedoresMalos) {
      error('COMPRAS', `Proveedor ${p.nombre} · ${p.id}`, `${p.motivo.replace(/\.$/, '')} (afecta ${p.gastos} ${p.gastos === 1 ? 'compra' : 'compras'} del mes).`, `/contabilidad/proveedores?proveedor=${id}`);
    }

    // Caja chica sin comprobante: no va al ATS.
    const sinComprobante = await this.prisma.$queryRaw<{ id: number; nombre: string; n: number; total: number }[]>`
      SELECT c."id", c."nombre", COUNT(*)::int AS "n", SUM(m."total")::float8 AS "total"
      FROM "ContabCajaChicaMovimiento" m JOIN "ContabCajaChica" c ON c."id" = m."cajaId"
      WHERE m."companyId" = ${companyId} AND m."emisorId" = ${emisorId} AND NOT m."conComprobante" AND m."estado" <> 'ANULADO'
        AND m."fecha" >= ${desde}::date AND m."fecha" <= ${hasta}::date
      GROUP BY c."id", c."nombre" ORDER BY c."nombre"`.catch(() => []);
    for (const c of sinComprobante) {
      aviso('COMPRAS', `Caja chica ${c.nombre}`, `${c.n} ${c.n === 1 ? 'gasto menor' : 'gastos menores'} sin comprobante por $${r2(c.total).toFixed(2)} no ${c.n === 1 ? 'va' : 'van'} al ATS (no es compra deducible).`, '/contabilidad/caja-chica');
    }

    // ───── Ventas ─────
    const facturas = await this.prisma.$queryRaw<{
      id: number; numero: string; establecimiento: string; clienteTipoId: string; clienteIdentificacion: string; clienteNombre: string;
      descuentoTipo: string; descuentoValor: number; iva: number; total: number;
    }[]>`
      SELECT "id", COALESCE("numero", '') AS "numero", "establecimiento", "clienteTipoId", "clienteIdentificacion", "clienteNombre",
        "descuentoTipo", "descuentoValor"::float8 AS "descuentoValor", "iva"::float8 AS "iva", "total"::float8 AS "total"
      FROM "ContabFactura"
      WHERE "companyId" = ${companyId} AND "emisorId" = ${emisorId} AND "estado" = 'EMITIDA' AND "fechaEmision" >= ${desde}::date AND "fechaEmision" <= ${hasta}::date
      ORDER BY "numero"`;
    const notas = await this.prisma.$queryRaw<{
      id: number; numero: string; establecimiento: string; clienteTipoId: string; clienteIdentificacion: string; clienteNombre: string;
      descuentoTipo: string; descuentoValor: number; iva: number; total: number;
    }[]>`
      SELECT n."id", n."numero", n."establecimiento", f."clienteTipoId", f."clienteIdentificacion", f."clienteNombre",
        n."descuentoTipo", n."descuentoValor"::float8 AS "descuentoValor", n."iva"::float8 AS "iva", n."total"::float8 AS "total"
      FROM "ContabNotaCredito" n JOIN "ContabFactura" f ON f."id" = n."facturaId"
      WHERE n."companyId" = ${companyId} AND n."emisorId" = ${emisorId} AND n."fecha" >= ${desde}::date AND n."fecha" <= ${hasta}::date
      ORDER BY n."numero"`;
    type Linea = { cantidad: number; precioUnitario: number; ivaPct: number };
    const lineasFacturas = new Map<number, Linea[]>();
    if (facturas.length) {
      const filas = await this.prisma.$queryRaw<(Linea & { dueno: number })[]>`
        SELECT "facturaId" AS "dueno", "cantidad"::float8 AS "cantidad", "precioUnitario"::float8 AS "precioUnitario", "ivaPct"::float8 AS "ivaPct"
        FROM "ContabFacturaLinea" WHERE "facturaId" = ANY(${facturas.map((f) => f.id)}::int[]) ORDER BY "orden", "id"`;
      for (const l of filas) lineasFacturas.set(l.dueno, [...(lineasFacturas.get(l.dueno) ?? []), l]);
    }
    const lineasNotas = new Map<number, Linea[]>();
    if (notas.length) {
      const filas = await this.prisma.$queryRaw<(Linea & { dueno: number })[]>`
        SELECT "notaCreditoId" AS "dueno", "cantidad"::float8 AS "cantidad", "precioUnitario"::float8 AS "precioUnitario", "ivaPct"::float8 AS "ivaPct"
        FROM "ContabNotaCreditoLinea" WHERE "notaCreditoId" = ANY(${notas.map((n) => n.id)}::int[]) ORDER BY "orden", "id"`;
      for (const l of filas) lineasNotas.set(l.dueno, [...(lineasNotas.get(l.dueno) ?? []), l]);
    }
    const retRecibidas = await this.prisma.$queryRaw<{ clienteTipoId: string; clienteIdentificacion: string; clienteNombre: string; ivaValor: number; rentaValor: number }[]>`
      SELECT f."clienteTipoId", f."clienteIdentificacion", f."clienteNombre", r."ivaValor"::float8 AS "ivaValor", r."rentaValor"::float8 AS "rentaValor"
      FROM "ContabRetencion" r JOIN "ContabFactura" f ON f."id" = r."facturaId"
      WHERE r."companyId" = ${companyId} AND r."emisorId" = ${emisorId} AND r."fecha" >= ${desde}::date AND r."fecha" <= ${hasta}::date`;

    const filasVenta = new Map<string, VentaAts & { nombre: string }>();
    const clientesMalos = new Map<string, { documento: string; prob: string }>();
    const clavesConFacturas = new Set<string>();
    const idCliente = (tipo: string, id: string) => (tipo === 'CONSUMIDOR_FINAL' ? '9999999999999' : id.trim());
    const filaDe = (tipoId: string, id: string, nombre: string, comprobante: string) => {
      const tp = CODIGO_ID_CLIENTE[tipoId] ?? '05';
      const idc = idCliente(tipoId, id);
      const clave = `${tp}|${idc}|${comprobante}`;
      let f = filasVenta.get(clave);
      if (!f) {
        f = { tpIdCliente: tp, idCliente: idc, denoCli: razonSocialAts(nombre), tipoComprobante: comprobante, numeroComprobantes: 0,
          baseNoGraIva: 0, baseImponible: 0, baseImpGrav: 0, montoIva: 0, valorRetIva: 0, valorRetRenta: 0, nombre };
        filasVenta.set(clave, f);
      }
      if (tipoId !== 'CONSUMIDOR_FINAL') {
        const prob = problemaIdentificacionProveedor(tipoId === 'EXTERIOR' ? 'EXTERIOR' : tipoId, idc);
        if (prob) clientesMalos.set(`${tipoId}|${idc}`, { documento: `Cliente ${nombre} · ${idc || 'sin identificación'}`, prob });
      }
      return f;
    };

    const ventasPorEstab = new Map<string, number>();
    const estabsUsados = new Set<string>();
    for (const f of facturas) {
      const b = basesPorTarifa(lineasFacturas.get(f.id) ?? [], f.descuentoTipo, f.descuentoValor);
      const fila = filaDe(f.clienteTipoId, f.clienteIdentificacion, f.clienteNombre, '18');
      clavesConFacturas.add(`${fila.tpIdCliente}|${fila.idCliente}`);
      fila.numeroComprobantes += 1;
      fila.baseImponible = r2(fila.baseImponible + b.base0);
      fila.baseImpGrav = r2(fila.baseImpGrav + b.baseGravada);
      fila.montoIva = r2(fila.montoIva + f.iva);
      ventasPorEstab.set(f.establecimiento, r2((ventasPorEstab.get(f.establecimiento) ?? 0) + b.base0 + b.baseGravada));
      estabsUsados.add(f.establecimiento);
      if (f.clienteTipoId === 'CONSUMIDOR_FINAL' && f.total > 50) {
        aviso('VENTAS', `Factura ${f.numero} · ${f.clienteNombre}`, `Venta a consumidor final por $${f.total.toFixed(2)}: de más de $50 el SRI pide identificar al comprador.`, ENLACE_FACTURAS);
      }
    }
    for (const n of notas) {
      const b = basesPorTarifa(lineasNotas.get(n.id) ?? [], n.descuentoTipo, n.descuentoValor);
      const fila = filaDe(n.clienteTipoId, n.clienteIdentificacion, n.clienteNombre, '04');
      fila.numeroComprobantes += 1;
      fila.baseImponible = r2(fila.baseImponible + b.base0);
      fila.baseImpGrav = r2(fila.baseImpGrav + b.baseGravada);
      fila.montoIva = r2(fila.montoIva + n.iva);
      ventasPorEstab.set(n.establecimiento, r2((ventasPorEstab.get(n.establecimiento) ?? 0) - b.base0 - b.baseGravada));
      estabsUsados.add(n.establecimiento);
    }
    let retencionesOtroMes = 0;
    for (const rr of retRecibidas) {
      const fila = filaDe(rr.clienteTipoId, rr.clienteIdentificacion, rr.clienteNombre, '18');
      if (!clavesConFacturas.has(`${fila.tpIdCliente}|${fila.idCliente}`)) retencionesOtroMes += 1;
      fila.valorRetIva = r2(fila.valorRetIva + rr.ivaValor);
      fila.valorRetRenta = r2(fila.valorRetRenta + rr.rentaValor);
    }
    for (const { documento, prob } of clientesMalos.values()) {
      error('VENTAS', documento, `${prob.replace(/\.$/, '')}. Corrige la identificación del cliente en sus facturas.`, ENLACE_FACTURAS);
    }
    if (retencionesOtroMes > 0) {
      aviso('VENTAS', 'Retenciones recibidas', `${retencionesOtroMes} ${retencionesOtroMes === 1 ? 'retención recibida corresponde' : 'retenciones recibidas corresponden'} a facturas de otro mes: se declaran en una fila del cliente sin comprobantes del mes.`, '/contabilidad/cobros');
    }
    if (facturas.length) {
      aviso('VENTAS', `Facturas internas del mes (${facturas.length})`, 'Las facturas de esta app son internas, sin validez tributaria: se reportan como emitidas en físico (no como facturas electrónicas). Las facturas electrónicas emitidas por fuera de esta app no están en este ATS: agrégalas aparte.', ENLACE_FACTURAS);
    }

    // ───── Anulados (retenciones emitidas anuladas en el mes con autorización) ─────
    const anuladas = await this.prisma.$queryRaw<{ id: number; establecimiento: string; puntoEmision: string; secuencial: number; autorizacion: string }[]>`
      SELECT "id", "establecimiento", "puntoEmision", "secuencial", "autorizacion" FROM "ContabRetencionEmitida"
      WHERE "companyId" = ${companyId} AND "emisorId" = ${emisorId} AND "estado" = 'ANULADA' AND "autorizacion" <> ''
        AND ("anuladoAt" AT TIME ZONE 'America/Guayaquil')::date >= ${desde}::date AND ("anuladoAt" AT TIME ZONE 'America/Guayaquil')::date <= ${hasta}::date
      ORDER BY "establecimiento", "puntoEmision", "secuencial"`;
    const anulados: AnuladoAts[] = anuladas.map((a) => ({
      tipoComprobante: '07', establecimiento: a.establecimiento, puntoEmision: a.puntoEmision,
      secuencialInicio: a.secuencial, secuencialFin: a.secuencial, autorizacion: a.autorizacion,
    }));

    // ───── Establecimientos ─────
    const estabsRet = await this.prisma.$queryRaw<{ establecimiento: string }[]>`
      SELECT DISTINCT "establecimiento" FROM "ContabRetencionEmitida"
      WHERE "companyId" = ${companyId} AND "emisorId" = ${emisorId} AND "estado" = 'EMITIDA' AND "fecha" >= ${desde}::date AND "fecha" <= ${hasta}::date`;
    for (const e of estabsRet) estabsUsados.add(e.establecimiento);
    for (const c of compras) if (c.retencion) estabsUsados.add(c.retencion.establecimiento);
    const numEstabRuc = Math.max(1, estabsUsados.size);
    const ventasEstablecimiento = [...ventasPorEstab.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([codEstab, ventasEstab]) => ({ codEstab, ventasEstab: r2(ventasEstab) }));

    const ventas: VentaAts[] = [...filasVenta.values()]
      .sort((a, b) => a.tipoComprobante.localeCompare(b.tipoComprobante) || a.tpIdCliente.localeCompare(b.tpIdCliente) || a.idCliente.localeCompare(b.idCliente))
      .map(({ nombre: _n, ...v }) => v);
    const totalVentas = r2(ventasEstablecimiento.reduce((s, e) => s + e.ventasEstab, 0));

    const datos: DatosAts = { ruc, razonSocial, mes, numEstabRuc, totalVentas, compras, ventas, ventasEstablecimiento, anulados };

    const suma = (xs: number[]) => r2(xs.reduce((s, x) => s + x, 0));
    const vFac = ventas.filter((v) => v.tipoComprobante === '18');
    const vNc = ventas.filter((v) => v.tipoComprobante === '04');
    const resumen = {
      compras: {
        documentos: compras.length,
        baseImponible: suma(compras.map((c) => c.baseImponible)),
        baseImpGrav: suma(compras.map((c) => c.baseImpGrav)),
        baseNoGraIva: suma(compras.map((c) => c.baseNoGraIva)),
        baseImpExe: suma(compras.map((c) => c.baseImpExe)),
        montoIva: suma(compras.map((c) => c.montoIva)),
        retenidoRenta: suma(compras.map((c) => totalRetRenta(c.retencion))),
        retenidoIva: suma(compras.map((c) => totalRetIva(c.retencion))),
      },
      ventas: {
        clientes: new Set(vFac.map((v) => `${v.tpIdCliente}|${v.idCliente}`)).size,
        documentos: vFac.reduce((s, v) => s + v.numeroComprobantes, 0),
        baseImponible: suma(vFac.map((v) => v.baseImponible)),
        baseImpGrav: suma(vFac.map((v) => v.baseImpGrav)),
        montoIva: suma(vFac.map((v) => v.montoIva)),
        retenidoIva: suma(vFac.map((v) => v.valorRetIva)),
        retenidoRenta: suma(vFac.map((v) => v.valorRetRenta)),
      },
      notasCredito: { documentos: vNc.reduce((s, v) => s + v.numeroComprobantes, 0), total: suma(notas.map((n) => n.total)) },
      anulados: anulados.length,
      totalVentas,
    };
    problemas.sort((a, b) => (a.nivel === b.nivel ? 0 : a.nivel === 'ERROR' ? -1 : 1));
    return { mes, datos, resumen, problemas, numEstabRuc };
  }

  /** El emisor del ATS: el pedido (`emisorId`) o, si no, el único marcado en el filtro de empresas. Nunca varios a la vez. */
  async emisorDelAts(companyId: number, emisorId?: string, filtro?: string): Promise<number> {
    const pedido = Number(emisorId);
    if (Number.isInteger(pedido) && pedido > 0) return (await this.emisores.fila(companyId, pedido)).id;
    const ids = await this.emisores.resolver(companyId, filtro);
    if (ids.length === 1) return ids[0];
    throw new BadRequestException('El ATS se presenta por RUC: elige UNA empresa. No se mezclan dos RUC en el mismo archivo.');
  }

  async validar(companyId: number, emisorId: number, mes?: string) {
    const p = await this.preparar(companyId, emisorId, mes);
    return {
      mes: p.mes,
      informante: { ruc: p.datos.ruc, razonSocial: p.datos.razonSocial, establecimientos: p.numEstabRuc },
      resumen: p.resumen,
      problemas: p.problemas,
      puedeGenerar: !p.problemas.some((x) => x.nivel === 'ERROR'),
    };
  }

  async generarXml(companyId: number, emisorId: number, mes?: string) {
    const p = await this.preparar(companyId, emisorId, mes);
    const errores = p.problemas.filter((x) => x.nivel === 'ERROR').length;
    if (errores > 0) {
      throw new BadRequestException(errores === 1 ? 'Corrige primero el problema que marca la validación.' : `Corrige primero los ${errores} problemas que marca la validación.`);
    }
    return { nombre: `ATS-${p.datos.ruc || emisorId}-${p.mes}.xml`, xml: construirXmlAts(p.datos) };
  }
}
