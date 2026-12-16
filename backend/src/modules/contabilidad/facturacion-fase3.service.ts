import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { diaEcuador, resolverPeriodo } from '../../common/utils/viaje-fechas.util';
import { r2 } from '../ventas/cotizador-precios.util';
import {
  COLUMNAS,
  FacturacionService,
  TOLERANCIA,
  calcularTotalesFactura,
  derivar,
  fechaValida,
  texto,
  type FacturaFila,
} from './facturacion.service';
import { EmisoresService } from './emisores.service';
import { empresaHeredada, proximoNumero } from './emisores.util';

/** Días de calendario entre dos días AAAA-MM-DD (positivo si `hasta` es posterior). */
const diferenciaDias = (desde: string, hasta: string) =>
  Math.round((new Date(`${hasta.slice(0, 10)}T00:00:00Z`).getTime() - new Date(`${desde.slice(0, 10)}T00:00:00Z`).getTime()) / 86400000);

export interface NotaCreditoDto {
  fecha?: string;
  motivo?: string;
  descuentoTipo?: string;
  descuentoValor?: number;
  /** `facturaLineaId` (opcional): la línea de la factura original que se acredita. Sin él se busca por descripción e IVA. */
  lineas?: { facturaLineaId?: number; codigo?: string; descripcion: string; cantidad: number; precioUnitario: number; ivaPct: number }[];
}

export interface RetencionDto {
  fecha?: string;
  numeroComprobante?: string;
  autorizacion?: string;
  ivaPct?: number;
  rentaPct?: number;
}

/** Base a tarifa 0% y base gravada de una lista de líneas, con el descuento repartido como en la factura. */
export function basesPorTarifa(
  lineas: { cantidad: number; precioUnitario: number; ivaPct: number }[],
  descuentoTipo: string,
  descuentoValor: number,
): { base0: number; baseGravada: number; iva: number } {
  const brutos = lineas.map((l) => (Number(l.cantidad) || 0) * (Number(l.precioUnitario) || 0));
  const bruto = brutos.reduce((s, b) => s + b, 0);
  const t = calcularTotalesFactura(lineas, descuentoTipo, descuentoValor);
  let base0 = 0;
  let gravada = 0;
  lineas.forEach((l, i) => {
    const parte = bruto > 0 ? (t.descuento * brutos[i]) / bruto : 0;
    const neto = brutos[i] - parte;
    if ((Number(l.ivaPct) || 0) > 0) gravada += neto;
    else base0 += neto;
  });
  return { base0: r2(base0), baseGravada: r2(gravada), iva: t.iva };
}

type LineaNC = { cantidad: number; precioUnitario: number; ivaPct: number; descripcion: string };
const normTexto = (t: string) => (t ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
/** Una línea se reconoce por su descripción y su tarifa de IVA (así se agrupan líneas repetidas de la factura). */
const claveLinea = (l: { descripcion: string; ivaPct: number }) => `${normTexto(l.descripcion)}|${Number(l.ivaPct) || 0}`;

const COMPROBANTE_RETENCION = /^\d{3}-?\d{3}-?\d{9}$/;

/**
 * Facturación propia, Fase 3 (2026-12-01): notas de crédito, retenciones recibidas, reportes (ventas, cartera, estado de
 * cuenta) y el anexo mensual de apoyo para el SRI. Todo por companyId; los importes siempre los recalcula el servidor.
 */
@Injectable()
export class FacturacionFase3Service {
  private readonly logger = new Logger(FacturacionFase3Service.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly facturas: FacturacionService,
    private readonly emisores: EmisoresService,
  ) {}

  /** Nombres de las empresas incluidas en un reporte (para el encabezado de la pantalla y del Excel). */
  async nombresEmpresas(companyId: number, emisorIds?: number[]): Promise<string[]> {
    const todas = await this.emisores.basicos(companyId);
    return todas.filter((e) => !emisorIds || emisorIds.includes(e.id)).map((e) => e.nombre);
  }

  // ───────────── Notas de crédito ─────────────

  async crearNotaCredito(companyId: number, userId: number, facturaId: number, dto: NotaCreditoDto) {
    const motivo = texto(dto?.motivo, 500);
    if (motivo.length < 3) throw new BadRequestException('Escribe el motivo de la nota de crédito.');
    const n = this.facturas.normalizar({
      descuentoTipo: dto?.descuentoTipo,
      descuentoValor: dto?.descuentoValor,
      lineas: dto?.lineas,
    });
    if (!n.lineas.length) throw new BadRequestException('Agrega al menos una línea a la nota de crédito.');
    const totales = calcularTotalesFactura(n.lineas, n.descuentoTipo, n.descuentoValor);
    if (totales.total <= 0) throw new BadRequestException('El total de la nota de crédito debe ser mayor a 0.');
    const hoy = diaEcuador(new Date());
    const fecha = dto?.fecha || hoy;
    if (!fechaValida(fecha)) throw new BadRequestException('La fecha de la nota de crédito no es válida.');
    if (fecha > hoy) throw new BadRequestException('La fecha de la nota de crédito no puede ser futura.');

    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const [f] = await tx.$queryRaw<{ estado: string; total: number; cobrado: number; acreditado: number; emision: string | null; emisorId: number | null }[]>`
          SELECT f."estado", f."emisorId", f."total"::float8 AS "total", f."fechaEmision"::text AS "emision",
            COALESCE((SELECT SUM(c."monto") FROM "ContabCobro" c WHERE c."facturaId" = f."id"), 0)::float8 AS "cobrado",
            COALESCE((SELECT SUM(x."total") FROM "ContabNotaCredito" x WHERE x."facturaId" = f."id"), 0)::float8 AS "acreditado"
          FROM "ContabFactura" f WHERE f."id" = ${facturaId} AND f."companyId" = ${companyId} FOR UPDATE OF f`;
        if (!f) throw new NotFoundException('Factura no encontrada.');
        if (f.estado !== 'EMITIDA') throw new BadRequestException('Solo se emite una nota de crédito sobre una factura emitida.');
        if (f.emision && fecha < f.emision) throw new BadRequestException('La nota de crédito no puede ser anterior a la factura.');
        const saldo = r2(f.total - f.cobrado - f.acreditado);
        if (totales.total > saldo + TOLERANCIA) {
          throw new BadRequestException(
            saldo <= TOLERANCIA
              ? 'La factura ya no tiene saldo por cobrar. Si el cliente ya pagó, deshaz primero el cobro que corresponde.'
              : `La nota de crédito ($${totales.total.toFixed(2)}) supera el saldo de la factura ($${saldo.toFixed(2)}).`,
          );
        }
        await this.validarContraFactura(tx, facturaId, n, (dto?.lineas ?? []).map((l) => (Number.isInteger(l?.facturaLineaId) ? (l.facturaLineaId as number) : null)));
        // La nota de crédito es de la MISMA empresa que su factura y toma el número de la serie de notas de crédito de ESA empresa.
        const emisorId = empresaHeredada(f.emisorId);
        const [cfg] = await tx.$queryRaw<{ establecimiento: string; puntoEmision: string; retEstablecimiento: string; retPuntoEmision: string;
          siguienteSecuencial: number; siguienteNotaCredito: number; siguienteRetencion: number }[]>`
          SELECT "establecimiento", "puntoEmision", "retEstablecimiento", "retPuntoEmision", "siguienteSecuencial", "siguienteNotaCredito", "siguienteRetencion"
          FROM "ContabEmisor" WHERE "id" = ${emisorId} AND "companyId" = ${companyId} FOR UPDATE`;
        if (!cfg) throw new BadRequestException('La empresa de la factura ya no existe.');
        const { secuencial, numero } = proximoNumero(cfg, 'NOTA_CREDITO');
        const [{ id }] = await tx.$queryRaw<{ id: number }[]>`
          INSERT INTO "ContabNotaCredito" ("companyId", "emisorId", "facturaId", "establecimiento", "puntoEmision", "secuencial", "numero", "fecha", "motivo",
            "descuentoTipo", "descuentoValor", "subtotalBruto", "descuento", "baseImponible", "iva", "total", "createdBy")
          VALUES (${companyId}, ${emisorId}, ${facturaId}, ${cfg.establecimiento}, ${cfg.puntoEmision}, ${secuencial}, ${numero}, ${fecha}::date, ${motivo},
            ${n.descuentoTipo}, ${n.descuentoValor}, ${totales.subtotalBruto}, ${totales.descuento}, ${totales.baseImponible}, ${totales.iva}, ${totales.total}, ${userId})
          RETURNING "id"`;
        let orden = 0;
        for (const l of n.lineas) {
          await tx.$executeRaw`
            INSERT INTO "ContabNotaCreditoLinea" ("notaCreditoId", "orden", "codigo", "descripcion", "cantidad", "precioUnitario", "ivaPct", "total")
            VALUES (${id}, ${orden++}, ${l.codigo}, ${l.descripcion}, ${l.cantidad}, ${l.precioUnitario}, ${l.ivaPct}, ${r2(l.cantidad * l.precioUnitario)})`;
        }
        await tx.$executeRaw`UPDATE "ContabEmisor" SET "siguienteNotaCredito" = ${secuencial + 1} WHERE "id" = ${emisorId}`;
        return id;
      });
      this.logger.log(`Nota de crédito ${id} sobre la factura ${facturaId} (empresa ${companyId}).`);
    } catch (err) {
      if (err instanceof BadRequestException || err instanceof NotFoundException) throw err;
      this.logger.error(`No se pudo emitir la nota de crédito de la factura ${facturaId}: ${(err as Error).message}`);
      throw new BadRequestException('No se pudo emitir la nota de crédito. Inténtalo de nuevo.');
    }
    return this.facturas.detalle(companyId, facturaId);
  }

  /**
   * M7 (auditoría 2026-12-07): una nota de crédito solo puede acreditar lo que la factura original tiene. Se valida
   *  1) POR LÍNEA: cada línea debe ser una de la factura (por su id o por descripción + IVA), con cantidad e importe que,
   *     sumados a lo ya acreditado por notas anteriores, no pasen de lo facturado; y
   *  2) POR TARIFA: la base a 0 %, la base gravada y el IVA acreditados no pasan de los de la factura menos lo ya acreditado.
   * Además del tope del saldo que ya existía. Antes se aceptó una nota de $20 al 0 % por un producto que no estaba en la factura.
   */
  private async validarContraFactura(
    tx: Prisma.TransactionClient,
    facturaId: number,
    nota: { lineas: LineaNC[]; descuentoTipo: string; descuentoValor: number },
    idsDeLinea: (number | null)[],
  ) {
    const [orig] = await tx.$queryRaw<{ descuentoTipo: string; descuentoValor: number }[]>`
      SELECT "descuentoTipo", "descuentoValor"::float8 AS "descuentoValor" FROM "ContabFactura" WHERE "id" = ${facturaId}`;
    const lineasOrig = await tx.$queryRaw<{ id: number; descripcion: string; cantidad: number; precioUnitario: number; ivaPct: number }[]>`
      SELECT "id", "descripcion", "cantidad"::float8 AS "cantidad", "precioUnitario"::float8 AS "precioUnitario", "ivaPct"::float8 AS "ivaPct"
      FROM "ContabFacturaLinea" WHERE "facturaId" = ${facturaId}`;
    const grupos = new Map<string, { nombre: string; cantidad: number; importe: number; precioMax: number; prevCantidad: number; prevImporte: number }>();
    for (const l of lineasOrig) {
      const k = claveLinea(l);
      const g = grupos.get(k) ?? { nombre: l.descripcion, cantidad: 0, importe: 0, precioMax: 0, prevCantidad: 0, prevImporte: 0 };
      g.precioMax = Math.max(g.precioMax, l.precioUnitario);
      g.cantidad += l.cantidad;
      g.importe += l.cantidad * l.precioUnitario;
      grupos.set(k, g);
    }
    const previas = await tx.$queryRaw<{ id: number; descuentoTipo: string; descuentoValor: number }[]>`
      SELECT "id", "descuentoTipo", "descuentoValor"::float8 AS "descuentoValor" FROM "ContabNotaCredito" WHERE "facturaId" = ${facturaId}`;
    let prevBase0 = 0;
    let prevGravada = 0;
    let prevIva = 0;
    for (const nc of previas) {
      const ls = await tx.$queryRaw<LineaNC[]>`
        SELECT "descripcion", "cantidad"::float8 AS "cantidad", "precioUnitario"::float8 AS "precioUnitario", "ivaPct"::float8 AS "ivaPct"
        FROM "ContabNotaCreditoLinea" WHERE "notaCreditoId" = ${nc.id}`;
      const b = basesPorTarifa(ls, nc.descuentoTipo, nc.descuentoValor);
      prevBase0 += b.base0; prevGravada += b.baseGravada; prevIva += b.iva;
      for (const l of ls) {
        const g = grupos.get(claveLinea(l));
        if (!g) continue; // una nota anterior sin línea equivalente (anterior a esta regla): solo cuenta en el tope por tarifa
        g.prevCantidad += l.cantidad;
        g.prevImporte += l.cantidad * l.precioUnitario;
      }
    }

    // 1) Por línea.
    const ahora = new Map<string, { nombre: string; cantidad: number; importe: number }>();
    nota.lineas.forEach((l, i) => {
      let clave = claveLinea(l);
      const id = idsDeLinea[i];
      if (id !== null && id !== undefined) {
        const base = lineasOrig.find((x) => x.id === id);
        if (!base) throw new BadRequestException(`La línea «${l.descripcion}» no pertenece a esta factura.`);
        // K3: el IVA de lo que se acredita es el de la factura; si se cambió, se dice eso (no «supera lo que queda»).
        if ((Number(l.ivaPct) || 0) !== (Number(base.ivaPct) || 0)) {
          throw new BadRequestException(
            `«${base.descripcion}»: el IVA de la nota de crédito (${Number(l.ivaPct) || 0}%) no coincide con el de la factura (${Number(base.ivaPct) || 0}%). Usa el mismo IVA de la factura.`,
          );
        }
        clave = claveLinea(base);
      }
      if (!grupos.has(clave)) {
        // Mismo producto que en la factura, pero con otro IVA: se dice eso.
        const mismoNombre = lineasOrig.find((x) => normTexto(x.descripcion) === normTexto(l.descripcion));
        if (mismoNombre) {
          throw new BadRequestException(
            `«${mismoNombre.descripcion}»: el IVA de la nota de crédito (${Number(l.ivaPct) || 0}%) no coincide con el de la factura (${Number(mismoNombre.ivaPct) || 0}%). Usa el mismo IVA de la factura.`,
          );
        }
        throw new BadRequestException(
          `La línea «${l.descripcion}» no está en la factura original con ese IVA (${Number(l.ivaPct) || 0}%). Una nota de crédito solo puede acreditar lo que se facturó.`,
        );
      }
      // El precio de lo que se devuelve no puede ser mayor al que se facturó (sí menor: una rebaja).
      if (l.precioUnitario > grupos.get(clave)!.precioMax + 0.00005) {
        throw new BadRequestException(
          `«${grupos.get(clave)!.nombre}»: el precio de la nota de crédito ($${l.precioUnitario.toFixed(2)}) es mayor al facturado ($${grupos.get(clave)!.precioMax.toFixed(2)}).`,
        );
      }
      const a = ahora.get(clave) ?? { nombre: grupos.get(clave)!.nombre, cantidad: 0, importe: 0 };
      a.cantidad += l.cantidad;
      a.importe += l.cantidad * l.precioUnitario;
      ahora.set(clave, a);
    });
    const unidades = (n: number) => String(Math.round(n * 10000) / 10000);
    for (const [clave, a] of ahora) {
      const g = grupos.get(clave)!;
      const quedaCant = g.cantidad - g.prevCantidad;
      if (a.cantidad > quedaCant + 1e-6) {
        throw new BadRequestException(
          `«${g.nombre}»: se facturaron ${unidades(g.cantidad)} y ya se acreditaron ${unidades(g.prevCantidad)}; solo puedes acreditar ${unidades(Math.max(0, quedaCant))} más.`,
        );
      }
      const quedaImp = g.importe - g.prevImporte;
      if (r2(a.importe) > r2(quedaImp) + 0.01) {
        throw new BadRequestException(
          `«${g.nombre}»: el valor a acreditar ($${r2(a.importe).toFixed(2)}) supera lo que queda por acreditar de esa línea ($${r2(Math.max(0, quedaImp)).toFixed(2)}).`,
        );
      }
    }

    // 2) Por tarifa de IVA.
    const total = basesPorTarifa(lineasOrig, orig?.descuentoTipo ?? 'none', orig?.descuentoValor ?? 0);
    const ahoraB = basesPorTarifa(nota.lineas, nota.descuentoTipo, nota.descuentoValor);
    const tope = (nombre: string, pedido: number, facturado: number, previo: number) => {
      const queda = Math.max(0, facturado - previo);
      if (pedido > queda + 0.02) {
        throw new BadRequestException(
          `La nota de crédito acredita $${pedido.toFixed(2)} de ${nombre}, pero a la factura le quedan $${r2(queda).toFixed(2)} de eso por acreditar.`,
        );
      }
    };
    tope('base a tarifa 0 %', ahoraB.base0, total.base0, prevBase0);
    tope('base con IVA', ahoraB.baseGravada, total.baseGravada, prevGravada);
    tope('IVA', ahoraB.iva, total.iva, prevIva);
  }

  async listarNotasCredito(companyId: number, desde?: string, hasta?: string, emisorIds?: number[]) {
    if (desde && !fechaValida(desde)) throw new BadRequestException('La fecha «desde» no es válida.');
    if (hasta && !fechaValida(hasta)) throw new BadRequestException('La fecha «hasta» no es válida.');
    return this.prisma.$queryRaw<unknown[]>`
      SELECT n."id", n."facturaId", n."numero", n."fecha"::text AS "fecha", n."motivo",
        f."numero" AS "facturaNumero", f."clienteNombre", f."clienteIdentificacion",
        n."baseImponible"::float8 AS "baseImponible", n."iva"::float8 AS "iva", n."total"::float8 AS "total",
        n."emisorId", e."nombre" AS "emisorNombre"
      FROM "ContabNotaCredito" n JOIN "ContabFactura" f ON f."id" = n."facturaId" LEFT JOIN "ContabEmisor" e ON e."id" = n."emisorId"
      WHERE n."companyId" = ${companyId}
        AND (${emisorIds ?? null}::int[] IS NULL OR n."emisorId" = ANY(${emisorIds ?? null}::int[]))
        AND (${desde ?? null}::date IS NULL OR n."fecha" >= ${desde ?? null}::date)
        AND (${hasta ?? null}::date IS NULL OR n."fecha" <= ${hasta ?? null}::date)
      ORDER BY n."fecha" DESC, n."id" DESC`;
  }

  /** Datos de una nota de crédito con su factura y sus líneas (para el PDF). */
  async notaCreditoParaPdf(companyId: number, id: number) {
    const [n] = await this.prisma.$queryRaw<
      { id: number; facturaId: number; numero: string; fecha: string; motivo: string; descuento: number; subtotalBruto: number;
        baseImponible: number; iva: number; total: number }[]
    >`SELECT "id", "facturaId", "numero", "fecha"::text AS "fecha", "motivo", "descuento"::float8 AS "descuento",
        "subtotalBruto"::float8 AS "subtotalBruto", "baseImponible"::float8 AS "baseImponible", "iva"::float8 AS "iva", "total"::float8 AS "total"
      FROM "ContabNotaCredito" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (!n) throw new NotFoundException('Nota de crédito no encontrada.');
    const lineas = await this.prisma.$queryRaw<unknown[]>`
      SELECT "codigo", "descripcion", "cantidad"::float8 AS "cantidad", "precioUnitario"::float8 AS "precioUnitario",
        "ivaPct"::float8 AS "ivaPct", "total"::float8 AS "total"
      FROM "ContabNotaCreditoLinea" WHERE "notaCreditoId" = ${id} ORDER BY "orden", "id"`;
    const factura = await this.facturas.detalle(companyId, n.facturaId);
    return {
      nota: { ...n, lineas },
      factura,
      empresa: await this.facturas.empresaParaPdf(companyId, factura.emisorId),
    };
  }

  // ───────────── Retenciones recibidas ─────────────

  async registrarRetencion(companyId: number, userId: number, facturaId: number, dto: RetencionDto) {
    const hoy = diaEcuador(new Date());
    const fecha = dto?.fecha || hoy;
    if (!fechaValida(fecha)) throw new BadRequestException('La fecha de la retención no es válida.');
    if (fecha > hoy) throw new BadRequestException('La fecha de la retención no puede ser futura.');
    const crudo = texto(dto?.numeroComprobante, 30);
    if (!COMPROBANTE_RETENCION.test(crudo)) {
      throw new BadRequestException('El número del comprobante debe tener el formato 001-001-000000001 (15 dígitos).');
    }
    const digitos = crudo.replace(/\D/g, '');
    const numeroComprobante = `${digitos.slice(0, 3)}-${digitos.slice(3, 6)}-${digitos.slice(6)}`;
    const autorizacion = texto(dto?.autorizacion, 60).replace(/\s+/g, '');
    if (autorizacion && !/^\d{10,49}$/.test(autorizacion)) {
      throw new BadRequestException('El número de autorización solo lleva dígitos (10 a 49).');
    }
    const pct = (v: unknown, nombre: string) => {
      const x = v === undefined || v === null || v === '' ? 0 : Number(v);
      if (!Number.isFinite(x) || x < 0 || x > 100) throw new BadRequestException(`El porcentaje de ${nombre} debe estar entre 0 y 100.`);
      return Math.round(x * 100) / 100;
    };
    const ivaPct = pct(dto?.ivaPct, 'IVA');
    const rentaPct = pct(dto?.rentaPct, 'renta');
    if (ivaPct <= 0 && rentaPct <= 0) throw new BadRequestException('Indica el porcentaje retenido de IVA, de renta o de los dos.');

    try {
      await this.prisma.$transaction(async (tx) => {
        const [f] = await tx.$queryRaw<{ estado: string; total: number; base: number; iva: number; pagado: number; acreditado: number; emision: string | null; emisorId: number | null }[]>`
          SELECT f."estado", f."emisorId", f."total"::float8 AS "total", f."baseImponible"::float8 AS "base", f."iva"::float8 AS "iva",
            f."fechaEmision"::text AS "emision",
            COALESCE((SELECT SUM(c."monto") FROM "ContabCobro" c WHERE c."facturaId" = f."id"), 0)::float8 AS "pagado",
            COALESCE((SELECT SUM(x."total") FROM "ContabNotaCredito" x WHERE x."facturaId" = f."id"), 0)::float8 AS "acreditado"
          FROM "ContabFactura" f WHERE f."id" = ${facturaId} AND f."companyId" = ${companyId} FOR UPDATE OF f`;
        if (!f) throw new NotFoundException('Factura no encontrada.');
        if (f.estado !== 'EMITIDA') throw new BadRequestException('Solo se registran retenciones en facturas emitidas.');
        if (f.emision && fecha < f.emision) throw new BadRequestException('La retención no puede ser anterior a la factura.');
        // Si la factura ya tiene notas de crédito, la retención se calcula sobre lo que quedó facturado.
        const factor = f.total > 0 ? Math.max(0, f.total - f.acreditado) / f.total : 0;
        const ivaBase = r2(f.iva * factor);
        const rentaBase = r2(f.base * factor);
        const ivaValor = r2((ivaBase * ivaPct) / 100);
        const rentaValor = r2((rentaBase * rentaPct) / 100);
        const total = r2(ivaValor + rentaValor);
        if (total <= 0) throw new BadRequestException('La retención da $0: revisa los porcentajes.');
        const saldo = r2(f.total - f.pagado - f.acreditado);
        if (total > saldo + TOLERANCIA) {
          throw new BadRequestException(`La retención ($${total.toFixed(2)}) supera el saldo pendiente de la factura ($${saldo.toFixed(2)}).`);
        }
        const [repetida] = await tx.$queryRaw<{ id: number }[]>`
          SELECT r."id" FROM "ContabRetencion" r JOIN "ContabFactura" x ON x."id" = r."facturaId"
          WHERE r."companyId" = ${companyId} AND r."numeroComprobante" = ${numeroComprobante}
            AND x."clienteIdentificacion" = (SELECT "clienteIdentificacion" FROM "ContabFactura" WHERE "id" = ${facturaId})
          LIMIT 1`;
        if (repetida) throw new BadRequestException('Ese comprobante de retención ya está registrado para este cliente.');
        const [{ id: cobroId }] = await tx.$queryRaw<{ id: number }[]>`
          INSERT INTO "ContabCobro" ("companyId", "emisorId", "facturaId", "fecha", "monto", "forma", "referencia", "banco", "observaciones", "createdBy")
          VALUES (${companyId}, ${empresaHeredada(f.emisorId)}, ${facturaId}, ${fecha}::date, ${total}, 'RETENCION', ${numeroComprobante}, '',
            ${`IVA ${ivaPct}% = ${ivaValor.toFixed(2)} · Renta ${rentaPct}% = ${rentaValor.toFixed(2)}`}, ${userId})
          RETURNING "id"`;
        await tx.$executeRaw`
          INSERT INTO "ContabRetencion" ("companyId", "emisorId", "facturaId", "cobroId", "fecha", "numeroComprobante", "autorizacion",
            "ivaPct", "ivaBase", "ivaValor", "rentaPct", "rentaBase", "rentaValor", "total", "createdBy")
          VALUES (${companyId}, ${empresaHeredada(f.emisorId)}, ${facturaId}, ${cobroId}, ${fecha}::date, ${numeroComprobante}, ${autorizacion},
            ${ivaPct}, ${ivaBase}, ${ivaValor}, ${rentaPct}, ${rentaBase}, ${rentaValor}, ${total}, ${userId})`;
      });
    } catch (err) {
      if (err instanceof BadRequestException || err instanceof NotFoundException) throw err;
      this.logger.error(`No se pudo registrar la retención de la factura ${facturaId}: ${(err as Error).message}`);
      throw new BadRequestException('No se pudo registrar la retención. Inténtalo de nuevo.');
    }
    return this.facturas.detalle(companyId, facturaId);
  }

  /** Lo que se mostraría en el formulario antes de guardar: bases de la factura (ya netas de notas de crédito). */
  async basesRetencion(companyId: number, facturaId: number) {
    const [f] = await this.prisma.$queryRaw<{ total: number; base: number; iva: number; acreditado: number }[]>`
      SELECT f."total"::float8 AS "total", f."baseImponible"::float8 AS "base", f."iva"::float8 AS "iva",
        COALESCE((SELECT SUM(x."total") FROM "ContabNotaCredito" x WHERE x."facturaId" = f."id"), 0)::float8 AS "acreditado"
      FROM "ContabFactura" f WHERE f."id" = ${facturaId} AND f."companyId" = ${companyId}`;
    if (!f) throw new NotFoundException('Factura no encontrada.');
    const factor = f.total > 0 ? Math.max(0, f.total - f.acreditado) / f.total : 0;
    return { ivaBase: r2(f.iva * factor), rentaBase: r2(f.base * factor) };
  }

  async listarRetenciones(companyId: number, desde?: string, hasta?: string, emisorIds?: number[]) {
    if (desde && !fechaValida(desde)) throw new BadRequestException('La fecha «desde» no es válida.');
    if (hasta && !fechaValida(hasta)) throw new BadRequestException('La fecha «hasta» no es válida.');
    return this.prisma.$queryRaw<unknown[]>`
      SELECT r."id", r."cobroId", r."facturaId", f."numero" AS "facturaNumero", f."clienteNombre", f."clienteIdentificacion",
        r."fecha"::text AS "fecha", r."numeroComprobante", r."autorizacion",
        r."ivaPct"::float8 AS "ivaPct", r."ivaBase"::float8 AS "ivaBase", r."ivaValor"::float8 AS "ivaValor",
        r."rentaPct"::float8 AS "rentaPct", r."rentaBase"::float8 AS "rentaBase", r."rentaValor"::float8 AS "rentaValor",
        r."total"::float8 AS "total", r."emisorId", e."nombre" AS "emisorNombre"
      FROM "ContabRetencion" r JOIN "ContabFactura" f ON f."id" = r."facturaId" LEFT JOIN "ContabEmisor" e ON e."id" = r."emisorId"
      WHERE r."companyId" = ${companyId}
        AND (${emisorIds ?? null}::int[] IS NULL OR r."emisorId" = ANY(${emisorIds ?? null}::int[]))
        AND (${desde ?? null}::date IS NULL OR r."fecha" >= ${desde ?? null}::date)
        AND (${hasta ?? null}::date IS NULL OR r."fecha" <= ${hasta ?? null}::date)
      ORDER BY r."fecha" DESC, r."id" DESC`;
  }

  // ───────────── Reportes ─────────────

  private async emitidas(companyId: number, emisorIds?: number[]): Promise<FacturaFila[]> {
    return this.prisma.$queryRaw<FacturaFila[]>`
      SELECT ${COLUMNAS} FROM "ContabFactura" f WHERE f."companyId" = ${companyId} AND f."estado" = 'EMITIDA'
        AND (${emisorIds ?? null}::int[] IS NULL OR f."emisorId" = ANY(${emisorIds ?? null}::int[]))`;
  }

  /** Ventas del periodo: facturas emitidas menos notas de crédito, por mes y por cliente. */
  async reporteVentas(companyId: number, desdeIn?: string, hastaIn?: string, emisorIds?: number[]) {
    const { desde, hasta } = resolverPeriodo(undefined, desdeIn, hastaIn);
    const todas = await this.emitidas(companyId, emisorIds);
    const enPeriodo = todas.filter((f) => f.fechaEmision && f.fechaEmision >= desde && f.fechaEmision <= hasta);
    const notas = (await this.listarNotasCredito(companyId, desde, hasta, emisorIds)) as {
      fecha: string; clienteNombre: string; clienteIdentificacion: string; baseImponible: number; iva: number; total: number;
    }[];

    const porMes = new Map<string, { mes: string; facturas: number; base: number; iva: number; total: number; notasCredito: number }>();
    const mesDe = (m: string) => {
      const a = porMes.get(m) ?? { mes: m, facturas: 0, base: 0, iva: 0, total: 0, notasCredito: 0 };
      porMes.set(m, a);
      return a;
    };
    const porCliente = new Map<string, { clienteNombre: string; identificacion: string; facturas: number; base: number; iva: number; total: number; notasCredito: number }>();
    const clienteDe = (nombre: string, ident: string) => {
      const k = `${ident}|${nombre}`;
      const a = porCliente.get(k) ?? { clienteNombre: nombre || 'Sin nombre', identificacion: ident, facturas: 0, base: 0, iva: 0, total: 0, notasCredito: 0 };
      porCliente.set(k, a);
      return a;
    };
    for (const f of enPeriodo) {
      for (const a of [mesDe((f.fechaEmision as string).slice(0, 7)), clienteDe(f.clienteNombre, f.clienteIdentificacion)]) {
        a.facturas += 1;
        a.base += f.baseImponible;
        a.iva += f.iva;
        a.total += f.total;
      }
    }
    for (const n of notas) {
      for (const a of [mesDe(n.fecha.slice(0, 7)), clienteDe(n.clienteNombre, n.clienteIdentificacion)]) a.notasCredito += n.total;
    }
    const cierra = <T extends { base: number; iva: number; total: number; notasCredito: number }>(a: T) => ({
      ...a,
      base: r2(a.base), iva: r2(a.iva), total: r2(a.total), notasCredito: r2(a.notasCredito), neto: r2(a.total - a.notasCredito),
    });
    const meses = [...porMes.values()].sort((a, b) => a.mes.localeCompare(b.mes)).map(cierra);
    const clientes = [...porCliente.values()].map(cierra).sort((a, b) => b.neto - a.neto);
    const suma = (k: 'base' | 'iva' | 'total' | 'notasCredito' | 'neto' | 'facturas') => r2(meses.reduce((s, m) => s + (m as any)[k], 0));
    return {
      periodo: { desde, hasta },
      empresas: await this.nombresEmpresas(companyId, emisorIds),
      totales: { facturas: suma('facturas'), base: suma('base'), iva: suma('iva'), total: suma('total'), notasCredito: suma('notasCredito'), neto: suma('neto') },
      meses,
      clientes,
    };
  }

  /** Cartera: lo que se debe hoy, por cliente y por antigüedad (días de vencida). */
  async reporteCartera(companyId: number, emisorIds?: number[]) {
    const hoy = diaEcuador(new Date());
    const conSaldo = (await this.emitidas(companyId, emisorIds)).map((f) => ({ f, ...derivar(f, hoy) })).filter((e) => e.saldo > TOLERANCIA);
    const rangos = ['alDia', 'd1a30', 'd31a60', 'd61a90', 'masDe90'] as const;
    const rangoDe = (d: number | null): (typeof rangos)[number] =>
      d === null ? 'alDia' : d <= 30 ? 'd1a30' : d <= 60 ? 'd31a60' : d <= 90 ? 'd61a90' : 'masDe90';
    type Fila = { clienteNombre: string; identificacion: string; facturas: number; total: number } & Record<(typeof rangos)[number], number>;
    const vacia = (clienteNombre: string, identificacion: string): Fila => ({ clienteNombre, identificacion, facturas: 0, total: 0, alDia: 0, d1a30: 0, d31a60: 0, d61a90: 0, masDe90: 0 });
    const porCliente = new Map<string, Fila>();
    const totales = vacia('Total', '');
    // M-043: semáforo por cliente. Vencido (rojo) si alguna factura ya pasó su fecha; por vencer (amarillo) si ninguna venció pero alguna
    // vence en los próximos 7 días; al día (verde) en lo demás. `proximoVencimiento` = la fecha de pago más cercana que le falta.
    const proximos = new Map<string, string>();
    for (const e of conSaldo) {
      const k = `${e.f.clienteIdentificacion}|${e.f.clienteNombre}`;
      const v = e.f.fechaVencimiento;
      if (v && e.diasVencida === null && (!proximos.has(k) || v < (proximos.get(k) as string))) proximos.set(k, v);
    }
    for (const e of conSaldo) {
      const k = `${e.f.clienteIdentificacion}|${e.f.clienteNombre}`;
      const fila = porCliente.get(k) ?? vacia(e.f.clienteNombre || 'Sin nombre', e.f.clienteIdentificacion);
      porCliente.set(k, fila);
      const r = rangoDe(e.diasVencida);
      for (const a of [fila, totales]) {
        a[r] += e.saldo;
        a.total += e.saldo;
        a.facturas += 1;
      }
    }
    const redondea = (a: Fila): Fila => ({ ...a, total: r2(a.total), alDia: r2(a.alDia), d1a30: r2(a.d1a30), d31a60: r2(a.d31a60), d61a90: r2(a.d61a90), masDe90: r2(a.masDe90) });
    return {
      hoy,
      empresas: await this.nombresEmpresas(companyId, emisorIds),
      clientes: [...porCliente.entries()].map(([k, f]) => {
        const vencido = f.d1a30 + f.d31a60 + f.d61a90 + f.masDe90 > TOLERANCIA;
        const prox = proximos.get(k) ?? null;
        const diasProx = prox ? diferenciaDias(hoy, prox) : null;
        const semaforo: 'AL_DIA' | 'POR_VENCER' | 'VENCIDO' = vencido ? 'VENCIDO' : diasProx !== null && diasProx <= 7 ? 'POR_VENCER' : 'AL_DIA';
        return { ...redondea(f), semaforo, proximoVencimiento: prox };
      }).sort((a, b) => b.total - a.total),
      totales: redondea(totales),
      facturas: conSaldo
        .map((e) => ({
          id: e.f.id, numero: e.f.numero, clienteNombre: e.f.clienteNombre, fechaEmision: e.f.fechaEmision, emisorNombre: e.f.emisorNombre,
          fechaVencimiento: e.f.fechaVencimiento, total: e.f.total, saldo: e.saldo, diasVencida: e.diasVencida,
        }))
        .sort((a, b) => (b.diasVencida ?? -1) - (a.diasVencida ?? -1)),
    };
  }

  /** Clientes que tienen facturas emitidas (para elegir en el estado de cuenta). */
  async clientesConFacturas(companyId: number, emisorIds?: number[]) {
    return this.prisma.$queryRaw<{ clienteNombre: string; identificacion: string; facturas: number }[]>`
      SELECT "clienteNombre", "clienteIdentificacion" AS "identificacion", COUNT(*)::int AS "facturas"
      FROM "ContabFactura" WHERE "companyId" = ${companyId} AND "estado" = 'EMITIDA'
        AND (${emisorIds ?? null}::int[] IS NULL OR "emisorId" = ANY(${emisorIds ?? null}::int[]))
      GROUP BY "clienteNombre", "clienteIdentificacion" ORDER BY "clienteNombre"`;
  }

  /** Estado de cuenta de un cliente: facturas (cargo) y cobros, retenciones y notas de crédito (abonos) con saldo corrido. */
  async estadoCuenta(companyId: number, clienteNombre: string, identificacion?: string, emisorIds?: number[]) {
    const nombre = texto(clienteNombre, 300);
    if (!nombre) throw new BadRequestException('Elige un cliente.');
    const ident = identificacion ?? null;
    const facturas = await this.prisma.$queryRaw<{ id: number; numero: string | null; fecha: string; total: number }[]>`
      SELECT "id", "numero", "fechaEmision"::text AS "fecha", "total"::float8 AS "total"
      FROM "ContabFactura"
      WHERE "companyId" = ${companyId} AND "estado" = 'EMITIDA' AND "clienteNombre" = ${nombre}
        AND (${emisorIds ?? null}::int[] IS NULL OR "emisorId" = ANY(${emisorIds ?? null}::int[]))
        AND (${ident}::text IS NULL OR "clienteIdentificacion" = ${ident}::text)`;
    const ids = facturas.map((f) => f.id);
    const empresas = await this.nombresEmpresas(companyId, emisorIds);
    if (!ids.length) return { cliente: nombre, identificacion: ident ?? '', empresas, movimientos: [], cargos: 0, abonos: 0, saldo: 0 };
    const cobros = await this.prisma.$queryRaw<{ fecha: string; monto: number; forma: string; referencia: string; numero: string | null; id: number }[]>`
      SELECT c."id", c."fecha"::text AS "fecha", c."monto"::float8 AS "monto", c."forma", c."referencia", f."numero"
      FROM "ContabCobro" c JOIN "ContabFactura" f ON f."id" = c."facturaId" WHERE c."facturaId" = ANY(${ids}::int[])`;
    const notas = await this.prisma.$queryRaw<{ id: number; fecha: string; numero: string; total: number; facturaNumero: string | null }[]>`
      SELECT n."id", n."fecha"::text AS "fecha", n."numero", n."total"::float8 AS "total", f."numero" AS "facturaNumero"
      FROM "ContabNotaCredito" n JOIN "ContabFactura" f ON f."id" = n."facturaId" WHERE n."facturaId" = ANY(${ids}::int[])`;

    type Mov = { fecha: string; orden: number; tipo: string; documento: string; detalle: string; cargo: number; abono: number };
    const movs: Mov[] = [
      ...facturas.map((f) => ({ fecha: f.fecha, orden: 0, tipo: 'Factura', documento: f.numero ?? '', detalle: '', cargo: f.total, abono: 0 })),
      ...notas.map((n) => ({ fecha: n.fecha, orden: 1, tipo: 'Nota de crédito', documento: n.numero, detalle: `Sobre la factura ${n.facturaNumero ?? ''}`.trim(), cargo: 0, abono: n.total })),
      ...cobros.map((c) => ({
        fecha: c.fecha, orden: 2, tipo: c.forma === 'RETENCION' ? 'Retención' : 'Cobro', documento: c.referencia || (c.numero ?? ''),
        detalle: `Factura ${c.numero ?? ''}`.trim(), cargo: 0, abono: c.monto,
      })),
    ].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.orden - b.orden);
    let saldo = 0;
    const movimientos = movs.map((m) => {
      saldo = r2(saldo + m.cargo - m.abono);
      return { fecha: m.fecha, tipo: m.tipo, documento: m.documento, detalle: m.detalle, cargo: m.cargo, abono: m.abono, saldo };
    });
    return {
      cliente: nombre,
      identificacion: ident ?? '',
      empresas,
      movimientos,
      cargos: r2(movs.reduce((s, m) => s + m.cargo, 0)),
      abonos: r2(movs.reduce((s, m) => s + m.abono, 0)),
      saldo,
    };
  }

  // ───────────── Anexo mensual de apoyo para el SRI ─────────────

  /**
   * Resumen de un mes con lo que pide el SRI sobre ventas: cada factura y nota de crédito con su tipo de comprobante y de
   * identificación (códigos del SRI), la base a 0% y a tarifa, el IVA, y las retenciones que los clientes nos hicieron.
   * Es un apoyo para armar la declaración: mientras las facturas sean internas no reemplaza lo que se declara.
   */
  async anexoMensual(companyId: number, mesIn?: string, emisorIds?: number[]) {
    const { desde, hasta } = resolverPeriodo(mesIn, undefined, undefined);
    const mes = hasta.slice(0, 7);
    const codigoId = (tipo: string) => ({ RUC: '04', CEDULA: '05', PASAPORTE: '06', CONSUMIDOR_FINAL: '07', EXTERIOR: '08' })[tipo] ?? '05';

    const facturas = (await this.emitidas(companyId, emisorIds)).filter((f) => f.fechaEmision && f.fechaEmision >= desde && f.fechaEmision <= hasta);
    const lineasDe = async (tabla: 'f' | 'n', ids: number[]) => {
      if (!ids.length) return new Map<number, { cantidad: number; precioUnitario: number; ivaPct: number }[]>();
      const filas = tabla === 'f'
        ? await this.prisma.$queryRaw<{ dueno: number; cantidad: number; precioUnitario: number; ivaPct: number }[]>`
            SELECT "facturaId" AS "dueno", "cantidad"::float8 AS "cantidad", "precioUnitario"::float8 AS "precioUnitario", "ivaPct"::float8 AS "ivaPct"
            FROM "ContabFacturaLinea" WHERE "facturaId" = ANY(${ids}::int[]) ORDER BY "orden", "id"`
        : await this.prisma.$queryRaw<{ dueno: number; cantidad: number; precioUnitario: number; ivaPct: number }[]>`
            SELECT "notaCreditoId" AS "dueno", "cantidad"::float8 AS "cantidad", "precioUnitario"::float8 AS "precioUnitario", "ivaPct"::float8 AS "ivaPct"
            FROM "ContabNotaCreditoLinea" WHERE "notaCreditoId" = ANY(${ids}::int[]) ORDER BY "orden", "id"`;
      const m = new Map<number, { cantidad: number; precioUnitario: number; ivaPct: number }[]>();
      for (const l of filas) m.set(l.dueno, [...(m.get(l.dueno) ?? []), l]);
      return m;
    };
    const lineasFacturas = await lineasDe('f', facturas.map((f) => f.id));
    const ventas = facturas
      .sort((a, b) => (a.numero ?? '').localeCompare(b.numero ?? ''))
      .map((f) => {
        const b = basesPorTarifa(lineasFacturas.get(f.id) ?? [], f.descuentoTipo, f.descuentoValor);
        return {
          tipoComprobante: '18', fecha: f.fechaEmision as string, numero: f.numero ?? '', tipoId: codigoId(f.clienteTipoId),
          identificacion: f.clienteIdentificacion, cliente: f.clienteNombre, base0: b.base0, baseGravada: b.baseGravada, iva: f.iva, total: f.total,
        };
      });

    const notasFilas = await this.prisma.$queryRaw<
      { id: number; fecha: string; numero: string; descuentoTipo: string; descuentoValor: number; iva: number; total: number;
        clienteTipoId: string; clienteIdentificacion: string; clienteNombre: string; facturaNumero: string | null }[]
    >`SELECT n."id", n."fecha"::text AS "fecha", n."numero", n."descuentoTipo", n."descuentoValor"::float8 AS "descuentoValor",
        n."iva"::float8 AS "iva", n."total"::float8 AS "total", f."clienteTipoId", f."clienteIdentificacion", f."clienteNombre", f."numero" AS "facturaNumero"
      FROM "ContabNotaCredito" n JOIN "ContabFactura" f ON f."id" = n."facturaId"
      WHERE n."companyId" = ${companyId} AND n."fecha" >= ${desde}::date AND n."fecha" <= ${hasta}::date
        AND (${emisorIds ?? null}::int[] IS NULL OR n."emisorId" = ANY(${emisorIds ?? null}::int[]))
      ORDER BY n."numero"`;
    const lineasNotas = await lineasDe('n', notasFilas.map((n) => n.id));
    const notasCredito = notasFilas.map((n) => {
      const b = basesPorTarifa(lineasNotas.get(n.id) ?? [], n.descuentoTipo, n.descuentoValor);
      return {
        tipoComprobante: '04', fecha: n.fecha, numero: n.numero, tipoId: codigoId(n.clienteTipoId), identificacion: n.clienteIdentificacion,
        cliente: n.clienteNombre, facturaModificada: n.facturaNumero ?? '', base0: b.base0, baseGravada: b.baseGravada, iva: n.iva, total: n.total,
      };
    });

    const retenciones = (await this.listarRetenciones(companyId, desde, hasta, emisorIds)) as {
      fecha: string; numeroComprobante: string; autorizacion: string; facturaNumero: string | null; clienteNombre: string;
      clienteIdentificacion: string; ivaValor: number; rentaValor: number; total: number;
    }[];

    const suma = (xs: number[]) => r2(xs.reduce((s, x) => s + x, 0));
    const resumen = {
      ventasBase0: suma(ventas.map((v) => v.base0)),
      ventasBaseGravada: suma(ventas.map((v) => v.baseGravada)),
      ventasIva: suma(ventas.map((v) => v.iva)),
      ventasTotal: suma(ventas.map((v) => v.total)),
      notasCreditoBase0: suma(notasCredito.map((v) => v.base0)),
      notasCreditoBaseGravada: suma(notasCredito.map((v) => v.baseGravada)),
      notasCreditoIva: suma(notasCredito.map((v) => v.iva)),
      notasCreditoTotal: suma(notasCredito.map((v) => v.total)),
      retencionesIva: suma(retenciones.map((v) => v.ivaValor)),
      retencionesRenta: suma(retenciones.map((v) => v.rentaValor)),
    };
    return { mes, periodo: { desde, hasta }, empresas: await this.nombresEmpresas(companyId, emisorIds), ventas, notasCredito, retenciones, resumen };
  }
}
