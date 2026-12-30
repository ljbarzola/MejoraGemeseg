import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { liberarConciliacion, conciliadaSql } from './conciliacion-liberar.util';
import { diaDDMMAAAA, diaEcuador, resolverPeriodo, ultimosMeses } from '../../common/utils/viaje-fechas.util';
import { IVA_RATE, calcularCotizacionVenta, r2 } from '../ventas/cotizador-precios.util';
import { sanitizeLines, toNum } from '../ventas/cotizador.util';
import { FACTURACION_DDL } from './facturacion.schema';
import { asegurarEsquemaContabilidad } from './emisores.schema';
import { EmisoresService } from './emisores.service';
import { empresaHeredada, empresaSugerida, proximoNumero } from './emisores.util';
import { validarLigaOrden } from '../contratacion-publica/cobros/cp-cobros.liga';
import { lineasDeViajesFaltantes, quitarViajeDeLineas, type ViajeFacturado } from './viajes-factura.util';
import { cobradoDeCustodias, ViajesDeFactura } from './cobrado-custodias.util';

// ───────────────────────────── Tipos y constantes ─────────────────────────────

export const TIPOS_ID_FACTURA = ['CEDULA', 'RUC', 'PASAPORTE', 'EXTERIOR', 'CONSUMIDOR_FINAL'] as const;
export const FORMAS_COBRO = ['TRANSFERENCIA', 'CHEQUE', 'EFECTIVO', 'RETENCION', 'TARJETA', 'DEBITO', 'OTRO'] as const;
const DESCUENTOS = ['none', 'percent', 'fixed'] as const;
export const ESTADOS_COBRO = ['COBRADA', 'ACREDITADA', 'PARCIAL', 'VENCIDA', 'PENDIENTE'] as const;
export const TOLERANCIA = 0.004;
const IVA_PCT_DEFECTO = Math.round(IVA_RATE * 100);

export interface LineaFacturaDto {
  codigo?: string;
  descripcion: string;
  cantidad: number;
  precioUnitario: number;
  ivaPct: number;
}

export interface FacturaDto {
  /** Empresa que factura (obligatoria al crear; en un borrador se puede cambiar, ya emitida no). */
  emisorId?: number | null;
  salesClientId?: number | null;
  /** Solo al crear a mano una factura de una oportunidad ganada sin cotización: la deja de ofrecer en «Por facturar». */
  opportunityId?: number | null;
  clienteTipoId?: string;
  clienteIdentificacion?: string;
  clienteNombre?: string;
  clienteDireccion?: string;
  clienteEmail?: string;
  clienteTelefono?: string;
  fechaEmision?: string | null;
  fechaVencimiento?: string | null;
  observaciones?: string;
  descuentoTipo?: string;
  descuentoValor?: number;
  lineas?: LineaFacturaDto[];
  /** Orden de Contratación Pública y mes que cubre esta factura (opcional; por ids). `null` = quitar la liga. */
  cpContratoId?: number | null;
  cpMes?: string | null;
}

export interface CobroDto {
  fecha?: string;
  monto?: number;
  forma?: string;
  referencia?: string;
  banco?: string;
  observaciones?: string;
}

/** Redondeo a centavos (mitad hacia arriba) sin el ruido de los decimales binarios: 37.575 da 37.58, no 37.57. */
export const r2s = (n: number): number => Math.round(Number(n.toPrecision(12)) * 100) / 100;

export interface TotalesFactura {
  subtotalBruto: number;
  descuento: number;
  baseImponible: number;
  iva: number;
  total: number;
}

/**
 * Totales de una factura (función pura; el servidor SIEMPRE los recalcula, nunca confía en el cliente).
 * El descuento global se aplica ANTES del IVA y se reparte proporcional entre las líneas (gravadas y de 0%);
 * el IVA se calcula por grupo de porcentaje sobre la base ya descontada.
 */
export function calcularTotalesFactura(
  lineas: { cantidad: number; precioUnitario: number; ivaPct: number }[],
  descuentoTipo: string,
  descuentoValor: number,
): TotalesFactura {
  // Misma regla que el XML del SRI (ficha técnica): cada línea se redondea a centavos, el descuento se reparte por línea
  // (la última se lleva el resto), la base de cada tarifa es la suma de sus líneas y el IVA sale de esa base redondeada.
  const brutos = lineas.map((l) => r2s((Number(l.cantidad) || 0) * (Number(l.precioUnitario) || 0)));
  const bruto = r2s(brutos.reduce((s, b) => s + b, 0));
  let descuento = 0;
  const valor = Number(descuentoValor) || 0;
  if (descuentoTipo === 'percent' && valor > 0) descuento = r2s(bruto * (Math.min(100, valor) / 100));
  else if (descuentoTipo === 'fixed' && valor > 0) descuento = r2s(Math.min(valor, bruto));
  let asignado = 0;
  const netos = brutos.map((b, i) => {
    const d = i === brutos.length - 1 ? r2s(descuento - asignado) : bruto > 0 ? r2s((descuento * b) / bruto) : 0;
    asignado = r2s(asignado + d);
    return r2s(b - d);
  });
  const basePorPct = new Map<number, number>();
  lineas.forEach((l, i) => basePorPct.set(Number(l.ivaPct) || 0, r2s((basePorPct.get(Number(l.ivaPct) || 0) ?? 0) + netos[i])));
  let iva = 0;
  for (const [pct, base] of basePorPct) iva = r2s(iva + r2s(base * (pct / 100)));
  const baseImponible = r2s(bruto - descuento);
  return { subtotalBruto: bruto, descuento, baseImponible, iva, total: r2s(baseImponible + iva) };
}

/** Número de factura con el formato del SRI: EEE-PPP-SSSSSSSSS. */
export function numeroFactura(establecimiento: string, puntoEmision: string, secuencial: number): string {
  return `${establecimiento}-${puntoEmision}-${String(secuencial).padStart(9, '0')}`;
}

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
export function fechaValida(s: unknown): s is string {
  if (typeof s !== 'string' || !FECHA_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
function sumarDias(dia: string, dias: number): string {
  const d = new Date(`${dia}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
function diferenciaDias(desde: string, hasta: string): number {
  return Math.round((new Date(`${hasta}T00:00:00Z`).getTime() - new Date(`${desde}T00:00:00Z`).getTime()) / 86400000);
}
export const texto = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Tipo de identificación probable según el largo (para clientes sin tipo guardado). */
export function inferirTipoId(identificacion: string): string {
  const d = identificacion.replace(/\D/g, '');
  if (d.length === 13) return 'RUC';
  return 'CEDULA';
}

/**
 * Mismo criterio que el XML del SRI (`sri-xml.util.ts`): un RUC tiene 13 dígitos y una cédula 10. Pasaporte y
 * exterior no se revisan; consumidor final no lleva identificación propia. Devuelve el problema o null.
 */
export function problemaIdentificacionFiscal(tipo: string, identificacion: string): string | null {
  if (tipo === 'RUC' && !/^\d{13}$/.test(identificacion)) return 'El RUC debe tener 13 dígitos, sin letras ni espacios.';
  if (tipo === 'CEDULA' && !/^\d{10}$/.test(identificacion)) return 'La cédula debe tener 10 dígitos, sin letras ni espacios. Si es un RUC, elige el tipo «RUC» (13 dígitos).';
  return null;
}

/** Datos de la empresa que emite, tal como los usa el PDF. */
export interface EmpresaPdf {
  name: string;
  domain: string;
  razonSocial: string;
  ruc: string;
  dirMatriz: string;
  logo: Buffer | null;
}

export interface FacturaFila {
  id: number;
  numero: string | null;
  estado: string;
  origen: string;
  fechaEmision: string | null;
  fechaVencimiento: string | null;
  salesClientId: number | null;
  opportunityId: number | null;
  agreementId: number | null;
  periodo: string | null;
  cpContratoId: number | null;
  cpMes: string | null;
  ultimoEnvio: string | null;
  quoteId: number | null;
  clienteTipoId: string;
  clienteIdentificacion: string;
  clienteNombre: string;
  clienteDireccion: string;
  clienteEmail: string;
  clienteTelefono: string;
  observaciones: string;
  descuentoTipo: string;
  descuentoValor: number;
  subtotalBruto: number;
  descuento: number;
  baseImponible: number;
  iva: number;
  total: number;
  cobrado: number;
  /** Suma de las notas de crédito emitidas sobre esta factura (rebajan lo que el cliente debe). */
  acreditado: number;
  claveAcceso: string | null;
  emisorId: number | null;
  emisorNombre: string | null;
  createdAt: string;
  emitidaAt: string | null;
  anuladaMotivo: string | null;
}

type Db = Prisma.TransactionClient;

/** Columnas de una factura listas para el cliente (números como float8, fechas como texto). */
export const COLUMNAS = Prisma.sql`f."id", f."numero", f."estado", f."origen",
  COALESCE(f."fechaEmision", (f."createdAt" AT TIME ZONE 'America/Guayaquil')::date)::text AS "fechaEmision",
  f."fechaVencimiento"::text AS "fechaVencimiento",
  f."salesClientId", f."opportunityId", f."agreementId", f."periodo", f."cpContratoId", f."cpMes",
  (SELECT e."estado" FROM "ContabFacturaEnvio" e WHERE e."facturaId" = f."id" ORDER BY e."id" DESC LIMIT 1) AS "ultimoEnvio",
  f."quoteId", f."clienteTipoId", f."clienteIdentificacion",
  f."clienteNombre", f."clienteDireccion", f."clienteEmail", f."clienteTelefono", f."observaciones",
  f."descuentoTipo", f."descuentoValor"::float8 AS "descuentoValor",
  f."subtotalBruto"::float8 AS "subtotalBruto", f."descuento"::float8 AS "descuento",
  f."baseImponible"::float8 AS "baseImponible", f."iva"::float8 AS "iva", f."total"::float8 AS "total",
  COALESCE((SELECT SUM(c."monto") FROM "ContabCobro" c WHERE c."facturaId" = f."id"), 0)::float8 AS "cobrado",
  COALESCE((SELECT SUM(n."total") FROM "ContabNotaCredito" n WHERE n."facturaId" = f."id"), 0)::float8 AS "acreditado",
  f."claveAcceso", f."emisorId", (SELECT e."nombre" FROM "ContabEmisor" e WHERE e."id" = f."emisorId") AS "emisorNombre",
  f."createdAt"::text AS "createdAt", f."emitidaAt"::text AS "emitidaAt", f."anuladaMotivo"`;

export function derivar(f: FacturaFila, hoy: string) {
  const saldo = r2(f.total - f.cobrado - f.acreditado);
  let estadoCobro: (typeof ESTADOS_COBRO)[number] | null = null;
  let diasVencida: number | null = null;
  if (f.estado === 'EMITIDA') {
    const vencida = saldo > TOLERANCIA && !!f.fechaVencimiento && f.fechaVencimiento < hoy;
    if (saldo <= TOLERANCIA) estadoCobro = f.acreditado > TOLERANCIA && f.cobrado <= TOLERANCIA ? 'ACREDITADA' : 'COBRADA';
    else if (vencida) estadoCobro = 'VENCIDA';
    else if (f.cobrado > 0) estadoCobro = 'PARCIAL';
    else estadoCobro = 'PENDIENTE';
    if (vencida) diasVencida = diferenciaDias(f.fechaVencimiento as string, hoy);
  }
  return { saldo: f.estado === 'ANULADA' ? 0 : saldo, estadoCobro, diasVencida };
}

/** Lo que le falta a un cliente del Directorio para poder facturarle y enviarle la factura por correo. */
export function problemasParaFacturar(c: { ruc: string | null; tipoIdentificacion: string | null; email: string | null; emailFacturacion: string | null }): string[] {
  const salida: string[] = [];
  const id = (c.ruc ?? '').trim();
  if (!id) salida.push('Falta RUC o cédula');
  else if (problemaIdentificacionFiscal(c.tipoIdentificacion || inferirTipoId(id), id)) salida.push('RUC o cédula no válido');
  if (!(c.emailFacturacion ?? '').trim() && !(c.email ?? '').trim()) salida.push('Falta correo');
  return salida;
}

// ───────────────────────────── Servicio ─────────────────────────────

/**
 * Facturación propia (Fase 1, 2026-11-27): facturas INTERNAS dentro de Contabilidad, sin SRI.
 * Borrador → Emitida (toma número) → cobros; Anulada solo si no tiene cobros. Todo se filtra por
 * companyId y los importes se recalculan siempre en el servidor.
 */
@Injectable()
export class FacturacionService implements OnModuleInit {
  private readonly logger = new Logger(FacturacionService.name);

  constructor(private readonly prisma: PrismaService, private readonly emisores: EmisoresService) {}

  async onModuleInit() {
    try {
      await asegurarEsquemaContabilidad(this.prisma);
    } catch (err) {
      this.logger.warn(`No se pudieron asegurar las tablas de Facturación: ${(err as Error).message}`);
    }
  }

  // ───────────── Lectura ─────────────

  async listar(companyId: number, desde?: string, hasta?: string, estado?: string, emisorIds?: number[]) {
    if (desde && !fechaValida(desde)) throw new BadRequestException('La fecha «desde» no es válida.');
    if (hasta && !fechaValida(hasta)) throw new BadRequestException('La fecha «hasta» no es válida.');
    const hoy = diaEcuador(new Date());
    const filas = await this.prisma.$queryRaw<FacturaFila[]>`
      SELECT ${COLUMNAS}
      FROM "ContabFactura" f
      WHERE f."companyId" = ${companyId}
        AND (${emisorIds ?? null}::int[] IS NULL OR f."emisorId" = ANY(${emisorIds ?? null}::int[]))
        AND (${desde ?? null}::date IS NULL OR COALESCE(f."fechaEmision", (f."createdAt" AT TIME ZONE 'America/Guayaquil')::date) >= ${desde ?? null}::date)
        AND (${hasta ?? null}::date IS NULL OR COALESCE(f."fechaEmision", (f."createdAt" AT TIME ZONE 'America/Guayaquil')::date) <= ${hasta ?? null}::date)
      ORDER BY COALESCE(f."fechaEmision", (f."createdAt" AT TIME ZONE 'America/Guayaquil')::date) DESC, f."id" DESC`;
    const e = (estado ?? '').toUpperCase();
    return filas
      .map((f) => ({ ...this.publica(f), ...derivar(f, hoy) }))
      .filter((f) => {
        if (!e) return true;
        if ((ESTADOS_COBRO as readonly string[]).includes(e)) return f.estadoCobro === e;
        return f.estado === e;
      });
  }

  /** Campos de la lista (sin líneas ni datos de contacto completos). */
  private publica(f: FacturaFila) {
    return {
      id: f.id,
      numero: f.numero,
      estado: f.estado,
      origen: f.origen,
      fechaEmision: f.fechaEmision,
      fechaVencimiento: f.fechaVencimiento,
      salesClientId: f.salesClientId,
      opportunityId: f.opportunityId,
      agreementId: f.agreementId,
      periodo: f.periodo,
      cpContratoId: f.cpContratoId,
      cpMes: f.cpMes,
      ultimoEnvio: f.ultimoEnvio,
      quoteId: f.quoteId,
      clienteTipoId: f.clienteTipoId,
      clienteIdentificacion: f.clienteIdentificacion,
      clienteNombre: f.clienteNombre,
      clienteEmail: f.clienteEmail,
      subtotalBruto: f.subtotalBruto,
      descuento: f.descuento,
      baseImponible: f.baseImponible,
      iva: f.iva,
      total: f.total,
      cobrado: f.cobrado,
      acreditado: f.acreditado,
      emisorId: f.emisorId,
      emisorNombre: f.emisorNombre,
      createdAt: f.createdAt,
      emitidaAt: f.emitidaAt,
      anuladaMotivo: f.anuladaMotivo,
    };
  }

  async detalle(companyId: number, id: number, db: Db = this.prisma) {
    const filas = await db.$queryRaw<FacturaFila[]>`
      SELECT ${COLUMNAS} FROM "ContabFactura" f WHERE f."companyId" = ${companyId} AND f."id" = ${id}`;
    const f = filas[0];
    if (!f) throw new NotFoundException('Factura no encontrada.');
    const lineas = await db.$queryRaw<
      { id: number; orden: number; codigo: string; descripcion: string; cantidad: number; precioUnitario: number; ivaPct: number; total: number }[]
    >`SELECT "id", "orden", "codigo", "descripcion", "cantidad"::float8 AS "cantidad",
        "precioUnitario"::float8 AS "precioUnitario", "ivaPct"::float8 AS "ivaPct", "total"::float8 AS "total"
      FROM "ContabFacturaLinea" WHERE "facturaId" = ${id} ORDER BY "orden", "id"`;
    const cobros = await db.$queryRaw<
      { id: number; fecha: string; monto: number; forma: string; referencia: string; banco: string; observaciones: string; createdAt: string; conciliado: boolean }[]
    >`SELECT "id", "fecha"::text AS "fecha", "monto"::float8 AS "monto", "forma", "referencia", "banco",
        "observaciones", "createdAt"::text AS "createdAt", ${conciliadaSql('COBRO', Prisma.sql`"ContabCobro"."id"`)} AS "conciliado"
      FROM "ContabCobro" WHERE "facturaId" = ${id} ORDER BY "fecha", "id"`;
    const notasCredito = await db.$queryRaw<
      { id: number; numero: string; fecha: string; motivo: string; baseImponible: number; iva: number; total: number }[]
    >`SELECT "id", "numero", "fecha"::text AS "fecha", "motivo", "baseImponible"::float8 AS "baseImponible",
        "iva"::float8 AS "iva", "total"::float8 AS "total"
      FROM "ContabNotaCredito" WHERE "facturaId" = ${id} ORDER BY "fecha", "id"`;
    const retenciones = await db.$queryRaw<
      { cobroId: number; numeroComprobante: string; ivaValor: number; rentaValor: number; total: number }[]
    >`SELECT "cobroId", "numeroComprobante", "ivaValor"::float8 AS "ivaValor", "rentaValor"::float8 AS "rentaValor",
        "total"::float8 AS "total"
      FROM "ContabRetencion" WHERE "facturaId" = ${id}`;
    const viajes = await db.$queryRaw<{ custodiaId: number; numeroGuia: string }[]>`
      SELECT c."id" AS "custodiaId", c."numeroGuia" FROM "ContabFacturaViaje" v
      JOIN "Custodia" c ON c."id" = v."custodiaId" AND c."companyId" = v."companyId"
      WHERE v."facturaId" = ${id} AND v."companyId" = ${companyId} ORDER BY c."numeroGuia"`;
    return { ...f, ...derivar(f, diaEcuador(new Date())), lineas, cobros, notasCredito, retenciones, viajes };
  }

  // ───────────── Crear / editar / borrar borrador ─────────────

  /** Valida y normaliza lo que manda la pantalla. Los importes se recalculan después. */
  normalizar(dto: FacturaDto) {
    if (!dto || typeof dto !== 'object') throw new BadRequestException('Faltan los datos de la factura.');
    const tipoRaw = texto(dto.clienteTipoId, 30).toUpperCase();
    if (tipoRaw && !(TIPOS_ID_FACTURA as readonly string[]).includes(tipoRaw)) {
      throw new BadRequestException('El tipo de identificación no es válido.');
    }
    const clienteIdentificacion = texto(dto.clienteIdentificacion, 30);
    const clienteTipoId = tipoRaw || inferirTipoId(clienteIdentificacion);
    const descuentoTipo = dto.descuentoTipo || 'none';
    if (!(DESCUENTOS as readonly string[]).includes(descuentoTipo)) {
      throw new BadRequestException('El tipo de descuento no es válido.');
    }
    const descuentoValor = dto.descuentoValor === undefined || dto.descuentoValor === null ? 0 : Number(dto.descuentoValor);
    if (!Number.isFinite(descuentoValor) || descuentoValor < 0 || descuentoValor > 1e9) {
      throw new BadRequestException('El descuento no es válido.');
    }
    if (descuentoTipo === 'percent' && descuentoValor > 100) {
      throw new BadRequestException('El descuento no puede pasar de 100%.');
    }
    if (dto.fechaEmision && !fechaValida(dto.fechaEmision)) throw new BadRequestException('La fecha de emisión no es válida.');
    if (dto.fechaVencimiento && !fechaValida(dto.fechaVencimiento)) {
      throw new BadRequestException('La fecha de vencimiento no es válida.');
    }
    if (dto.fechaEmision && dto.fechaVencimiento && dto.fechaVencimiento < dto.fechaEmision) {
      throw new BadRequestException('El vencimiento no puede ser anterior a la emisión.');
    }
    const lineasIn = Array.isArray(dto.lineas) ? dto.lineas : [];
    if (lineasIn.length > 300) throw new BadRequestException('Una factura admite hasta 300 líneas.');
    const lineas = lineasIn.map((l, i) => {
      const descripcion = texto(l?.descripcion, 500);
      if (!descripcion) throw new BadRequestException(`La línea ${i + 1} necesita una descripción.`);
      const cantidad = Number(l?.cantidad);
      const precio = Number(l?.precioUnitario);
      const ivaPct = l?.ivaPct === undefined || l?.ivaPct === null ? IVA_PCT_DEFECTO : Number(l.ivaPct);
      if (!Number.isFinite(cantidad) || cantidad <= 0 || cantidad > 1e6) {
        throw new BadRequestException(`La cantidad de la línea ${i + 1} no es válida.`);
      }
      if (Number.isFinite(precio) && precio < 0) {
        throw new BadRequestException(`El precio de la línea ${i + 1} no puede ser negativo: escribe 0 o más.`);
      }
      if (!Number.isFinite(precio) || precio > 1e8) {
        throw new BadRequestException(`El precio de la línea ${i + 1} no es válido.`);
      }
      if (ivaPct !== 0 && ivaPct !== IVA_PCT_DEFECTO) {
        throw new BadRequestException(`El IVA de la línea ${i + 1} debe ser 0% o ${IVA_PCT_DEFECTO}%.`);
      }
      return {
        codigo: texto(l?.codigo, 60),
        descripcion,
        cantidad: Math.round(cantidad * 10000) / 10000,
        precioUnitario: Math.round(precio * 10000) / 10000,
        ivaPct,
      };
    });
    return {
      salesClientId: Number.isInteger(dto.salesClientId) ? (dto.salesClientId as number) : null,
      clienteTipoId,
      clienteIdentificacion,
      clienteNombre: texto(dto.clienteNombre, 300),
      clienteDireccion: texto(dto.clienteDireccion, 500),
      clienteEmail: texto(dto.clienteEmail, 200),
      clienteTelefono: texto(dto.clienteTelefono, 50),
      fechaEmision: dto.fechaEmision || null,
      fechaVencimiento: dto.fechaVencimiento || null,
      observaciones: texto(dto.observaciones, 2000),
      descuentoTipo,
      descuentoValor: descuentoTipo === 'none' ? 0 : descuentoValor,
      lineas,
    };
  }

  /**
   * Lo que se exige a un borrador que escribe una persona (nuevo o editado a mano; los que nacen de un contrato, de viajes o
   * de una oportunidad parten de datos del cliente y se corrigen al editarlos). Revisión 2026-12-22: antes se guardaba con un
   * RUC corto, un correo sin forma y total $0.
   */
  exigirBorradorValido(n: ReturnType<FacturacionService['normalizar']>, total: number) {
    if (!n.clienteNombre) throw new BadRequestException('Escribe el nombre o la razón social del cliente.');
    if (n.clienteTipoId !== 'CONSUMIDOR_FINAL') {
      if (!n.clienteIdentificacion) throw new BadRequestException('Escribe la identificación del cliente.');
      const problema = problemaIdentificacionFiscal(n.clienteTipoId, n.clienteIdentificacion);
      if (problema) throw new BadRequestException(problema);
    }
    if (n.clienteEmail && !/^[^\s@,;<>()]+@[^\s@,;<>()]+\.[^\s@,;<>()]{2,}$/.test(n.clienteEmail)) {
      throw new BadRequestException('El correo del cliente no tiene forma de correo: debe llevar @ y un dominio, por ejemplo nombre@empresa.com.');
    }
    if (n.lineas.length === 0) throw new BadRequestException('Agrega al menos una línea con su descripción y precio.');
    if (!(total > 0.004)) throw new BadRequestException('El total de la factura debe ser mayor a $0: revisa los precios y el descuento.');
  }

  private async escribirLineas(db: Db, facturaId: number, lineas: ReturnType<FacturacionService['normalizar']>['lineas']) {
    await db.$executeRaw`DELETE FROM "ContabFacturaLinea" WHERE "facturaId" = ${facturaId}`;
    let orden = 0;
    for (const l of lineas) {
      const total = r2s(l.cantidad * l.precioUnitario);
      if (total >= 1e11) throw new BadRequestException('El total de una línea es demasiado grande.');
      await db.$executeRaw`
        INSERT INTO "ContabFacturaLinea" ("facturaId", "orden", "codigo", "descripcion", "cantidad", "precioUnitario", "ivaPct", "total")
        VALUES (${facturaId}, ${orden++}, ${l.codigo}, ${l.descripcion}, ${l.cantidad}, ${l.precioUnitario}, ${l.ivaPct}, ${total})`;
    }
  }

  private async clienteDeEmpresa(companyId: number, salesClientId: number | null) {
    if (!salesClientId) return null;
    const c = await this.prisma.salesClient.findFirst({ where: { id: salesClientId, companyId }, select: { id: true } });
    if (!c) throw new BadRequestException('El cliente elegido no existe en tu empresa.');
    return c.id;
  }

  // ───────────── Clientes del Directorio, con lo mínimo que Contabilidad necesita (M8 y M9) ─────────────

  /** Campos que Contabilidad lee y corrige de un cliente del Directorio: solo los fiscales y de contacto para facturar. */
  private static readonly SELECCION_CLIENTE = {
    id: true, name: true, ruc: true, tipoIdentificacion: true, razonSocial: true,
    emailFacturacion: true, email: true, phone: true, address: true, extra: true,
  } as const;

  private clienteFiscal(c: { id: number; name: string; ruc: string | null; tipoIdentificacion: string | null; razonSocial: string | null;
    emailFacturacion: string | null; email: string | null; phone: string | null; address: string | null; extra: unknown }) {
    const extra = (c.extra ?? {}) as Record<string, unknown>;
    const v = (k: string) => (typeof extra[k] === 'string' ? (extra[k] as string) : '');
    return {
      id: c.id, name: c.name, ruc: c.ruc, tipoIdentificacion: c.tipoIdentificacion, razonSocial: c.razonSocial,
      emailFacturacion: c.emailFacturacion, email: c.email, phone: c.phone, address: c.address,
      extra: { sector: v('sector'), tipo_negocio: v('tipo_negocio') },
    };
  }

  /**
   * M8: buscador de clientes para «Nueva factura», con el permiso de CONTABILIDAD (antes pedía el de Ventas y, sin él, la lista
   * quedaba vacía sin avisar). Devuelve solo lo necesario para llenar la factura: nada de etapas, contactos ni actividades.
   */
  async buscarClientes(companyId: number, q?: string) {
    const texto_ = (q ?? '').trim().slice(0, 80);
    const filas = await this.prisma.salesClient.findMany({
      where: {
        companyId,
        ...(texto_
          ? { OR: [
              { name: { contains: texto_, mode: 'insensitive' } },
              { razonSocial: { contains: texto_, mode: 'insensitive' } },
              { ruc: { contains: texto_ } },
            ] }
          : {}),
      },
      select: {
        id: true, name: true, ruc: true, tipoIdentificacion: true, razonSocial: true,
        emailFacturacion: true, email: true, phone: true, address: true,
      },
      orderBy: { name: 'asc' },
      take: 30,
    });
    return filas;
  }

  /**
   * Pantalla «Clientes» de Contabilidad (2026-12-29): todo el Directorio con sus datos fiscales y lo que se le ha facturado.
   * Los montos siguen el filtro «Empresas»; `problemas` dice qué falta para poder facturarle y enviarle la factura.
   */
  async listarClientes(companyId: number, emisorIds?: number[]) {
    const [clientes, facturas] = await Promise.all([
      this.prisma.salesClient.findMany({ where: { companyId }, select: FacturacionService.SELECCION_CLIENTE, orderBy: { name: 'asc' } }),
      this.listar(companyId, undefined, undefined, 'EMITIDA', emisorIds),
    ]);
    const montos = new Map<number, { facturado: number; porCobrar: number; facturas: number; ultima: string | null; ultimaNumero: string | null }>();
    // `listar` viene de la más reciente a la más antigua: la primera de cada cliente es su última factura.
    for (const f of facturas) {
      if (!f.salesClientId) continue;
      const m = montos.get(f.salesClientId) ?? { facturado: 0, porCobrar: 0, facturas: 0, ultima: f.fechaEmision, ultimaNumero: f.numero };
      m.facturado = r2(m.facturado + f.total - f.acreditado);
      if (f.saldo > TOLERANCIA) m.porCobrar = r2(m.porCobrar + f.saldo);
      m.facturas++;
      montos.set(f.salesClientId, m);
    }
    return clientes.map((c) => ({
      ...this.clienteFiscal(c),
      ...(montos.get(c.id) ?? { facturado: 0, porCobrar: 0, facturas: 0, ultima: null, ultimaNumero: null }),
      problemas: problemasParaFacturar(c),
    }));
  }

  /** M9: la ficha fiscal de un cliente (solo los campos que Contabilidad usa). */
  async getClienteFiscal(companyId: number, id: number) {
    const c = await this.prisma.salesClient.findFirst({ where: { id, companyId }, select: FacturacionService.SELECCION_CLIENTE });
    if (!c) throw new NotFoundException('No se encontró en el Directorio');
    return this.clienteFiscal(c);
  }

  /** Campos «Público / Privado» y «Tipo de negocio» (y sus opciones) para el formulario y los filtros de Contabilidad. */
  async camposFiscales(companyId: number) {
    return this.prisma.salesClientField.findMany({
      where: { companyId, key: { in: ['sector', 'tipo_negocio'] } },
      select: { key: true, label: true, fieldType: true, options: true, allowOther: true },
      orderBy: { order: 'asc' },
    });
  }

  /**
   * M9: Contabilidad corrige SOLO datos fiscales (lista blanca): tipo de identificación, RUC, razón social, correo de
   * facturación, correo, teléfono, dirección y «Público/Privado» y «Tipo de negocio». Nada más pasa: ni el nombre (rompería el
   * cruce por nombre de «Facturar viajes»), ni las demás características del cliente, ni etapa, fechas o siguiente paso.
   */
  async actualizarClienteFiscal(companyId: number, id: number, dto: Record<string, unknown>) {
    const actual = await this.prisma.salesClient.findFirst({ where: { id, companyId }, select: FacturacionService.SELECCION_CLIENTE });
    if (!actual) throw new NotFoundException('No se encontró en el Directorio');
    const cuerpo = dto && typeof dto === 'object' ? dto : {};
    const data: Record<string, unknown> = {};
    const texto_ = (k: string, max: number, nombre: string) => {
      if (cuerpo[k] === undefined) return;
      if (cuerpo[k] !== null && typeof cuerpo[k] !== 'string') throw new BadRequestException(`El dato «${nombre}» no es válido.`);
      const t = ((cuerpo[k] as string | null) ?? '').trim();
      if (t.length > max) throw new BadRequestException(`El dato «${nombre}» es demasiado largo (máximo ${max} letras).`);
      data[k] = t || null;
    };
    texto_('ruc', 30, 'RUC o cédula');
    texto_('razonSocial', 300, 'razón social');
    texto_('emailFacturacion', 200, 'correo de facturación');
    texto_('email', 200, 'correo');
    texto_('phone', 50, 'teléfono');
    texto_('address', 500, 'dirección');
    for (const k of ['emailFacturacion', 'email']) {
      const v = data[k];
      if (typeof v === 'string' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new BadRequestException('El correo no tiene un formato válido.');
    }
    if (cuerpo.tipoIdentificacion !== undefined) {
      const t = texto(cuerpo.tipoIdentificacion, 30).toUpperCase();
      if (t && !(TIPOS_ID_FACTURA as readonly string[]).includes(t)) throw new BadRequestException('El tipo de identificación no es válido.');
      data.tipoIdentificacion = t || null;
    }
    // K2: el RUC/cédula va a la factura y al SRI: se valida con el tipo que quedaría guardado (si no hay tipo,
    // se deduce del largo, como al facturar). Se quitan espacios, guiones y puntos antes de guardarlo.
    if (data.ruc !== undefined || data.tipoIdentificacion !== undefined) {
      if (typeof data.ruc === 'string' && /^[\d\s.-]+$/.test(data.ruc)) data.ruc = data.ruc.replace(/[\s.-]/g, '');
      const id = (data.ruc !== undefined ? data.ruc : actual.ruc) as string | null;
      const tipoGuardado = (data.tipoIdentificacion !== undefined ? data.tipoIdentificacion : actual.tipoIdentificacion) as string | null;
      // Si no cambió ni el número ni el tipo (la pantalla manda la ficha entera), no se bloquea otra corrección.
      const cambio = id !== actual.ruc || tipoGuardado !== actual.tipoIdentificacion;
      if (id && cambio) {
        const tipo = tipoGuardado || inferirTipoId(id);
        const problema = problemaIdentificacionFiscal(tipo, id);
        if (problema) throw new BadRequestException(problema);
      }
    }
    // «Público / Privado» y «Tipo de negocio» viven dentro de `extra`: se cambian SOLO esas dos claves y el resto se conserva.
    const entrante = (cuerpo.extra && typeof cuerpo.extra === 'object' ? cuerpo.extra : {}) as Record<string, unknown>;
    const cambios: Record<string, string> = {};
    for (const k of ['sector', 'tipo_negocio']) {
      if (entrante[k] === undefined) continue;
      if (typeof entrante[k] !== 'string') throw new BadRequestException('El valor elegido no es válido.');
      cambios[k] = (entrante[k] as string).trim().slice(0, 100);
    }
    if (Object.keys(cambios).length) {
      const campos = await this.camposFiscales(companyId);
      for (const [k, v] of Object.entries(cambios)) {
        const campo = campos.find((c) => c.key === k);
        const opciones = (Array.isArray(campo?.options) ? campo!.options : []) as { key: string }[];
        if (v && campo && opciones.length > 0 && !campo.allowOther && !opciones.some((o) => o.key === v)) {
          throw new BadRequestException(`«${campo.label}»: elige una de las opciones de la lista.`);
        }
      }
      data.extra = { ...((actual.extra ?? {}) as Record<string, unknown>), ...cambios };
    }
    if (Object.keys(data).length === 0) return this.clienteFiscal(actual);
    const nuevo = await this.prisma.salesClient.update({
      where: { id }, data: data as any, select: FacturacionService.SELECCION_CLIENTE,
    });
    return this.clienteFiscal(nuevo);
  }

  /** `vinculo`: de dónde sale la factura cuando no es a mano (contrato de un mes, viajes de custodia). */
  async crear(companyId: number, userId: number, dto: FacturaDto, vinculo?: { origen: string; agreementId?: number; periodo?: string }) {
    // La empresa que factura es obligatoria y tiene que ser de la cuenta y estar activa (el servidor nunca confía en el cliente).
    const emisor = await this.emisores.exigir(companyId, dto?.emisorId, 'la empresa que factura');
    const n = this.normalizar(dto);
    const salesClientId = await this.clienteDeEmpresa(companyId, n.salesClientId);
    const totales = calcularTotalesFactura(n.lineas, n.descuentoTipo, n.descuentoValor);
    if (!vinculo) this.exigirBorradorValido(n, totales.total);
    const ligaCp = await validarLigaOrden(this.prisma, companyId, dto.cpContratoId, dto.cpMes, diaEcuador(new Date()));
    let opportunityId: number | null = null;
    if (Number.isInteger(dto.opportunityId)) {
      const [opp] = await this.prisma.$queryRaw<{ id: number }[]>`
        SELECT "id" FROM "SalesOpportunity"
        WHERE "id" = ${dto.opportunityId as number} AND "companyId" = ${companyId} AND "outcome" = 'GANADA'`;
      if (!opp) throw new BadRequestException('La oportunidad no existe o todavía no está ganada.');
      const [ya] = await this.prisma.$queryRaw<{ id: number }[]>`
        SELECT "id" FROM "ContabFactura"
        WHERE "companyId" = ${companyId} AND "opportunityId" = ${opp.id} AND "estado" <> 'ANULADA' LIMIT 1`;
      if (ya) throw new BadRequestException('Esa oportunidad ya tiene una factura. Ábrela desde «Por facturar».');
      opportunityId = opp.id;
    }
    const id = await this.prisma.$transaction(async (tx) => {
      const [{ id }] = await tx.$queryRaw<{ id: number }[]>`
        INSERT INTO "ContabFactura" ("companyId", "emisorId", "establecimiento", "puntoEmision", "estado", "origen", "opportunityId", "agreementId", "periodo",
          "fechaEmision", "fechaVencimiento", "salesClientId", "clienteTipoId", "clienteIdentificacion",
          "clienteNombre", "clienteDireccion", "clienteEmail", "clienteTelefono", "observaciones",
          "descuentoTipo", "descuentoValor", "subtotalBruto", "descuento", "baseImponible", "iva", "total", "createdBy", "cpContratoId", "cpMes")
        VALUES (${companyId}, ${emisor.id}, ${emisor.establecimiento}, ${emisor.puntoEmision}, 'BORRADOR', ${vinculo?.origen ?? (opportunityId === null ? 'MANUAL' : 'OPORTUNIDAD')}, ${opportunityId}, ${vinculo?.agreementId ?? null}, ${vinculo?.periodo ?? null},
          ${n.fechaEmision}::date, ${n.fechaVencimiento}::date, ${salesClientId}, ${n.clienteTipoId}, ${n.clienteIdentificacion},
          ${n.clienteNombre}, ${n.clienteDireccion}, ${n.clienteEmail}, ${n.clienteTelefono}, ${n.observaciones},
          ${n.descuentoTipo}, ${n.descuentoValor}, ${totales.subtotalBruto}, ${totales.descuento},
          ${totales.baseImponible}, ${totales.iva}, ${totales.total}, ${userId}, ${ligaCp?.contratoId ?? null}, ${ligaCp?.mes ?? null})
        RETURNING "id"`;
      await this.escribirLineas(tx, id, n.lineas);
      return id;
    });
    return this.detalle(companyId, id);
  }

  async actualizar(companyId: number, id: number, dto: FacturaDto) {
    const n = this.normalizar(dto);
    const salesClientId = await this.clienteDeEmpresa(companyId, n.salesClientId);
    const totales = calcularTotalesFactura(n.lineas, n.descuentoTipo, n.descuentoValor);
    this.exigirBorradorValido(n, totales.total);
    // Solo se toca la liga si la pantalla la mandó (otros caminos que editan el borrador no deben borrarla).
    const tocaLiga = dto?.cpContratoId !== undefined || dto?.cpMes !== undefined;
    const ligaCp = tocaLiga ? await validarLigaOrden(this.prisma, companyId, dto.cpContratoId, dto.cpMes, diaEcuador(new Date())) : null;
    await this.prisma.$transaction(async (tx) => {
      const [f] = await tx.$queryRaw<{ estado: string; emisorId: number | null }[]>`
        SELECT "estado", "emisorId" FROM "ContabFactura" WHERE "id" = ${id} AND "companyId" = ${companyId} FOR UPDATE`;
      if (!f) throw new NotFoundException('Factura no encontrada.');
      if (f.estado !== 'BORRADOR') throw new BadRequestException('Solo se puede editar una factura en borrador.');
      // Las líneas de los viajes no se quitan ni se cambian aquí: los viajes quedarían «Facturado» sin cobrarse.
      const faltan = lineasDeViajesFaltantes(await this.viajesDeFactura(companyId, id, tx), n.lineas);
      if (faltan.length) {
        const detalle = faltan.map((x) => `${x.cantidad} × $${x.precioUnitario.toFixed(2)} (${x.guias.join(', ')})`).join('; ');
        throw new BadRequestException(`Las líneas de los viajes de custodia no se quitan ni se cambian aquí: falta ${detalle}. Para sacar un viaje de la factura usa «Quitar» junto a su guía.`);
      }
      // En un borrador se puede cambiar la empresa que factura (el número se toma al emitir); ya emitida no.
      if (dto?.emisorId !== undefined && dto?.emisorId !== null && Number(dto.emisorId) !== f.emisorId) {
        const nuevo = await this.emisores.exigir(companyId, dto.emisorId, 'la empresa que factura');
        await tx.$executeRaw`
          UPDATE "ContabFactura" SET "emisorId" = ${nuevo.id}, "establecimiento" = ${nuevo.establecimiento}, "puntoEmision" = ${nuevo.puntoEmision}
          WHERE "id" = ${id}`;
      }
      await tx.$executeRaw`
        UPDATE "ContabFactura" SET
          "fechaEmision" = ${n.fechaEmision}::date, "fechaVencimiento" = ${n.fechaVencimiento}::date,
          "salesClientId" = ${salesClientId}, "clienteTipoId" = ${n.clienteTipoId},
          "clienteIdentificacion" = ${n.clienteIdentificacion}, "clienteNombre" = ${n.clienteNombre},
          "clienteDireccion" = ${n.clienteDireccion}, "clienteEmail" = ${n.clienteEmail},
          "clienteTelefono" = ${n.clienteTelefono}, "observaciones" = ${n.observaciones},
          "descuentoTipo" = ${n.descuentoTipo}, "descuentoValor" = ${n.descuentoValor},
          "subtotalBruto" = ${totales.subtotalBruto}, "descuento" = ${totales.descuento},
          "baseImponible" = ${totales.baseImponible}, "iva" = ${totales.iva}, "total" = ${totales.total}
        WHERE "id" = ${id}`;
      if (tocaLiga) {
        await tx.$executeRaw`UPDATE "ContabFactura" SET "cpContratoId" = ${ligaCp?.contratoId ?? null}, "cpMes" = ${ligaCp?.mes ?? null} WHERE "id" = ${id}`;
      }
      await this.escribirLineas(tx, id, n.lineas);
    });
    return this.detalle(companyId, id);
  }

  /** Los viajes que cobra una factura, con el precio que tiene cada uno. */
  private viajesDeFactura(companyId: number, id: number, db: Db = this.prisma) {
    return db.$queryRaw<ViajeFacturado[]>`
      SELECT c."id" AS "custodiaId", c."numeroGuia", c."tipoCustodia"::text AS "tipo",
             p."precioBase"::float8 AS "precioBase", COALESCE(p."precioExtras", 0)::float8 AS "precioExtras"
      FROM "ContabFacturaViaje" v
      JOIN "Custodia" c ON c."id" = v."custodiaId" AND c."companyId" = v."companyId"
      LEFT JOIN "ContabCobroViaje" p ON p."custodiaId" = c."id"
      WHERE v."facturaId" = ${id} AND v."companyId" = ${companyId} ORDER BY c."id"`;
  }

  /**
   * Saca un viaje de un borrador: ajusta sus líneas y totales y el viaje vuelve a «Viajes por cobrar» con su precio.
   */
  async quitarViaje(companyId: number, id: number, custodiaId: number) {
    await this.prisma.$transaction(async (tx) => {
      const [f] = await tx.$queryRaw<{ estado: string; descuentoTipo: string; descuentoValor: number; observaciones: string | null }[]>`
        SELECT "estado", "descuentoTipo", "descuentoValor"::float8 AS "descuentoValor", "observaciones"
        FROM "ContabFactura" WHERE "id" = ${id} AND "companyId" = ${companyId} FOR UPDATE`;
      if (!f) throw new NotFoundException('Factura no encontrada.');
      if (f.estado !== 'BORRADOR') throw new BadRequestException('Solo se puede quitar un viaje de una factura en borrador. Una emitida se anula.');
      const viajes = await this.viajesDeFactura(companyId, id, tx);
      const viaje = viajes.find((v) => v.custodiaId === custodiaId);
      if (!viaje) throw new NotFoundException('Ese viaje ya no está en la factura.');
      const lineas = await tx.$queryRaw<{ codigo: string; descripcion: string; cantidad: number; precioUnitario: number; ivaPct: number }[]>`
        SELECT "codigo", "descripcion", "cantidad"::float8 AS "cantidad", "precioUnitario"::float8 AS "precioUnitario", "ivaPct"::float8 AS "ivaPct"
        FROM "ContabFacturaLinea" WHERE "facturaId" = ${id} ORDER BY "orden", "id"`;
      const quedan = quitarViajeDeLineas(viajes, custodiaId, lineas);
      if (!quedan) throw new BadRequestException('Las líneas de esta factura no permiten separar ese viaje: elimina el borrador y vuelve a facturar.');
      const totales = calcularTotalesFactura(quedan, f.descuentoTipo as Parameters<typeof calcularTotalesFactura>[1], f.descuentoValor);
      if (!quedan.length || !(totales.total > 0)) {
        throw new BadRequestException('Es lo único que cobra esta factura: elimina el borrador y el viaje vuelve a «Viajes por cobrar».');
      }
      const observaciones = (f.observaciones ?? '')
        .replace(new RegExp(`${viaje.numeroGuia.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(\\d{2}/\\d{2}/\\d{4}\\)(, )?`), '')
        .replace(/, $/, '');
      await tx.$executeRaw`DELETE FROM "ContabFacturaViaje" WHERE "facturaId" = ${id} AND "custodiaId" = ${custodiaId} AND "companyId" = ${companyId}`;
      await tx.$executeRaw`
        UPDATE "ContabFactura" SET "observaciones" = ${observaciones}, "subtotalBruto" = ${totales.subtotalBruto}, "descuento" = ${totales.descuento},
          "baseImponible" = ${totales.baseImponible}, "iva" = ${totales.iva}, "total" = ${totales.total} WHERE "id" = ${id}`;
      await this.escribirLineas(tx, id, quedan);
    });
    return this.detalle(companyId, id);
  }

  async eliminar(companyId: number, id: number) {
    const borradas = await this.prisma.$executeRaw`
      DELETE FROM "ContabFactura" WHERE "id" = ${id} AND "companyId" = ${companyId} AND "estado" = 'BORRADOR'`;
    if (!borradas) {
      const [f] = await this.prisma.$queryRaw<{ id: number }[]>`
        SELECT "id" FROM "ContabFactura" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
      if (!f) throw new NotFoundException('Factura no encontrada.');
      throw new BadRequestException('Solo se puede eliminar una factura en borrador. Una emitida se anula.');
    }
    return { ok: true };
  }

  // ───────────── Emitir / anular ─────────────

  async emitir(companyId: number, userId: number, id: number) {
    try {
      await this.prisma.$transaction(async (tx) => {
        const [f] = await tx.$queryRaw<
          { estado: string; clienteTipoId: string; clienteIdentificacion: string; clienteNombre: string; emisorId: number | null;
            fechaEmision: string | null; fechaVencimiento: string | null; total: number }[]
        >`SELECT "estado", "clienteTipoId", "clienteIdentificacion", "clienteNombre", "emisorId", "total"::float8 AS "total",
            "fechaEmision"::text AS "fechaEmision", "fechaVencimiento"::text AS "fechaVencimiento"
          FROM "ContabFactura" WHERE "id" = ${id} AND "companyId" = ${companyId} FOR UPDATE`;
        if (!f) throw new NotFoundException('Factura no encontrada.');
        if (f.estado !== 'BORRADOR') throw new BadRequestException('Solo se puede emitir una factura en borrador.');
        const [{ n }] = await tx.$queryRaw<{ n: number }[]>`
          SELECT COUNT(*)::int AS "n" FROM "ContabFacturaLinea" WHERE "facturaId" = ${id}`;
        if (n < 1) throw new BadRequestException('Agrega al menos una línea antes de emitir.');
        // M6 (auditoría 2026-12-07): no se emite una factura de $0 (consumiría un número sin vender nada)…
        if (!(r2(f.total) > 0)) {
          throw new BadRequestException(
            `El total de la factura es $${r2(f.total).toFixed(2)}: revisa los precios de las líneas antes de emitir (una factura emitida debe tener un total mayor a $0).`,
          );
        }
        // …ni con fecha de emisión futura (rompería el orden de la numeración y movería la venta a un mes que no llegó).
        const hoyEc = diaEcuador(new Date());
        if (f.fechaEmision && f.fechaEmision > hoyEc) {
          throw new BadRequestException(
            `La fecha de emisión (${diaDDMMAAAA(f.fechaEmision)}) es posterior a hoy (${diaDDMMAAAA(hoyEc)}). Corrígela en el borrador: una factura se emite con la fecha de hoy o una anterior.`,
          );
        }
        let identificacion = f.clienteIdentificacion.trim();
        let nombre = f.clienteNombre.trim();
        if (f.clienteTipoId === 'CONSUMIDOR_FINAL') {
          identificacion = identificacion || '9999999999999';
          nombre = nombre || 'CONSUMIDOR FINAL';
        }
        if (!nombre) throw new BadRequestException('Falta el nombre del cliente.');
        if (!identificacion) throw new BadRequestException('Falta la identificación del cliente.');

        // El número sale de la serie PROPIA de la empresa que factura, con el registro del emisor bloqueado (dos emisiones a la vez no repiten número).
        const emisorId = f.emisorId ?? (await this.emisores.principal(companyId)).id;
        const [cfg] = await tx.$queryRaw<
          { nombre: string; activo: boolean; establecimiento: string; puntoEmision: string; retEstablecimiento: string; retPuntoEmision: string;
            siguienteSecuencial: number; siguienteNotaCredito: number; siguienteRetencion: number; diasCredito: number }[]
        >`SELECT "nombre", "activo", "establecimiento", "puntoEmision", "retEstablecimiento", "retPuntoEmision", "siguienteSecuencial",
            "siguienteNotaCredito", "siguienteRetencion", "diasCredito"
          FROM "ContabEmisor" WHERE "id" = ${emisorId} AND "companyId" = ${companyId} FOR UPDATE`;
        if (!cfg) throw new BadRequestException('La empresa que factura ya no existe: edita el borrador y elige otra.');
        if (!cfg.activo) throw new BadRequestException(`La empresa «${cfg.nombre}» está desactivada: edita el borrador y elige otra, o actívala en Configuración.`);
        const { secuencial, numero } = proximoNumero(cfg, 'FACTURA');
        const emision = f.fechaEmision ?? diaEcuador(new Date());
        const vence = f.fechaVencimiento && f.fechaVencimiento >= emision ? f.fechaVencimiento : sumarDias(emision, cfg.diasCredito);
        await tx.$executeRaw`
          UPDATE "ContabFactura" SET "estado" = 'EMITIDA', "secuencial" = ${secuencial}, "numero" = ${numero}, "emisorId" = ${emisorId},
            "establecimiento" = ${cfg.establecimiento}, "puntoEmision" = ${cfg.puntoEmision},
            "fechaEmision" = ${emision}::date, "fechaVencimiento" = ${vence}::date,
            "clienteIdentificacion" = ${identificacion}, "clienteNombre" = ${nombre},
            "emitidaBy" = ${userId}, "emitidaAt" = now()
          WHERE "id" = ${id}`;
        await tx.$executeRaw`
          UPDATE "ContabEmisor" SET "siguienteSecuencial" = ${secuencial + 1} WHERE "id" = ${emisorId}`;
      });
    } catch (err) {
      if (err instanceof BadRequestException || err instanceof NotFoundException) throw err;
      this.logger.error(`No se pudo emitir la factura ${id}: ${(err as Error).message}`);
      throw new BadRequestException('No se pudo emitir la factura. Inténtalo de nuevo.');
    }
    return this.detalle(companyId, id);
  }

  async anular(companyId: number, id: number, motivo?: string) {
    const m = texto(motivo, 500);
    if (!m) throw new BadRequestException('Escribe el motivo de la anulación.');
    await this.prisma.$transaction(async (tx) => {
      const [f] = await tx.$queryRaw<{ estado: string }[]>`
        SELECT "estado" FROM "ContabFactura" WHERE "id" = ${id} AND "companyId" = ${companyId} FOR UPDATE`;
      if (!f) throw new NotFoundException('Factura no encontrada.');
      if (f.estado !== 'EMITIDA') throw new BadRequestException('Solo se puede anular una factura emitida.');
      const [{ n }] = await tx.$queryRaw<{ n: number }[]>`
        SELECT COUNT(*)::int AS "n" FROM "ContabCobro" WHERE "facturaId" = ${id}`;
      if (n > 0) throw new BadRequestException('La factura tiene cobros registrados: elimínalos antes de anularla.');
      const [{ nc }] = await tx.$queryRaw<{ nc: number }[]>`
        SELECT COUNT(*)::int AS "nc" FROM "ContabNotaCredito" WHERE "facturaId" = ${id}`;
      if (nc > 0) throw new BadRequestException('La factura tiene notas de crédito: ya está corregida con ellas y no se puede anular.');
      await tx.$executeRaw`
        UPDATE "ContabFactura" SET "estado" = 'ANULADA', "anuladaAt" = now(), "anuladaMotivo" = ${m} WHERE "id" = ${id}`;
      // Los viajes de una factura anulada vuelven a quedar disponibles para facturar.
      await tx.$executeRaw`DELETE FROM "ContabFacturaViaje" WHERE "facturaId" = ${id}`;
    });
    return this.detalle(companyId, id);
  }

  // ───────────── Cobros ─────────────

  async registrarCobro(companyId: number, userId: number, facturaId: number, dto: CobroDto) {
    const hoy = diaEcuador(new Date());
    const fecha = dto?.fecha || hoy;
    if (!fechaValida(fecha)) throw new BadRequestException('La fecha del cobro no es válida.');
    // B3: el cobro no puede ser de un día que no ha llegado (la pantalla ya lo evitaba; ahora también el servidor).
    if (fecha > hoy) throw new BadRequestException('La fecha del cobro no puede ser futura.');
    const monto = Number(dto?.monto);
    // B2: se valida el monto YA redondeado a centavos ($0.001 redondea a $0.00 y la base lo rechazaba con un error genérico).
    if (!Number.isFinite(monto) || r2(monto) <= 0 || monto > 1e11) throw new BadRequestException('El monto debe ser de al menos $0.01.');
    const forma = texto(dto?.forma, 30).toUpperCase() || 'TRANSFERENCIA';
    if (!(FORMAS_COBRO as readonly string[]).includes(forma)) throw new BadRequestException('La forma de pago no es válida.');
    if (forma === 'RETENCION') throw new BadRequestException('Las retenciones se registran con el botón «Registrar retención» de la factura.');
    await this.prisma.$transaction(async (tx) => {
      const [f] = await tx.$queryRaw<{ estado: string; total: number; cobrado: number; emision: string | null; emisorId: number | null }[]>`
        SELECT f."estado", f."emisorId", f."total"::float8 AS "total", f."fechaEmision"::text AS "emision",
          (COALESCE((SELECT SUM(c."monto") FROM "ContabCobro" c WHERE c."facturaId" = f."id"), 0)
           + COALESCE((SELECT SUM(n."total") FROM "ContabNotaCredito" n WHERE n."facturaId" = f."id"), 0))::float8 AS "cobrado"
        FROM "ContabFactura" f WHERE f."id" = ${facturaId} AND f."companyId" = ${companyId} FOR UPDATE OF f`;
      if (!f) throw new NotFoundException('Factura no encontrada.');
      if (f.estado !== 'EMITIDA') throw new BadRequestException('Solo se registran cobros en facturas emitidas.');
      // B3: tampoco antes de la factura (igual que las notas de crédito y las retenciones).
      if (f.emision && fecha < f.emision) {
        throw new BadRequestException(`El cobro no puede ser anterior a la factura (emitida el ${diaDDMMAAAA(f.emision)}).`);
      }
      const saldo = r2(f.total - f.cobrado);
      if (monto > saldo + TOLERANCIA) {
        throw new BadRequestException(`El cobro supera el saldo pendiente ($${saldo.toFixed(2)}).`);
      }
      await tx.$executeRaw`
        INSERT INTO "ContabCobro" ("companyId", "emisorId", "facturaId", "fecha", "monto", "forma", "referencia", "banco", "observaciones", "createdBy")
        VALUES (${companyId}, ${empresaHeredada(f.emisorId)}, ${facturaId}, ${fecha}::date, ${r2(monto)}, ${forma}, ${texto(dto?.referencia, 200)},
          ${texto(dto?.banco, 100)}, ${texto(dto?.observaciones, 1000)}, ${userId})`;
    });
    return this.detalle(companyId, facturaId);
  }

  async eliminarCobro(companyId: number, cobroId: number) {
    const [c] = await this.prisma.$transaction(async (tx) => {
      await liberarConciliacion(tx, companyId, 'COBRO', Prisma.sql`SELECT ${cobroId}::int`);
      return tx.$queryRaw<{ facturaId: number }[]>`
        DELETE FROM "ContabCobro" WHERE "id" = ${cobroId} AND "companyId" = ${companyId} RETURNING "facturaId"`;
    });
    if (!c) throw new NotFoundException('Cobro no encontrado.');
    return this.detalle(companyId, c.facturaId);
  }

  async listarCobros(companyId: number, desde?: string, hasta?: string, emisorIds?: number[]) {
    if (desde && !fechaValida(desde)) throw new BadRequestException('La fecha «desde» no es válida.');
    if (hasta && !fechaValida(hasta)) throw new BadRequestException('La fecha «hasta» no es válida.');
    return this.prisma.$queryRaw<unknown[]>`
      SELECT c."id", c."facturaId", f."numero" AS "facturaNumero", f."clienteNombre",
        c."fecha"::text AS "fecha", c."monto"::float8 AS "monto", c."forma", c."referencia", c."banco",
        c."observaciones", c."createdAt"::text AS "createdAt", c."emisorId", e."nombre" AS "emisorNombre",
        ${conciliadaSql('COBRO', Prisma.sql`c."id"`)} AS "conciliado"
      FROM "ContabCobro" c JOIN "ContabFactura" f ON f."id" = c."facturaId" LEFT JOIN "ContabEmisor" e ON e."id" = c."emisorId"
      WHERE c."companyId" = ${companyId}
        AND (${emisorIds ?? null}::int[] IS NULL OR c."emisorId" = ANY(${emisorIds ?? null}::int[]))
        AND (${desde ?? null}::date IS NULL OR c."fecha" >= ${desde ?? null}::date)
        AND (${hasta ?? null}::date IS NULL OR c."fecha" <= ${hasta ?? null}::date)
      ORDER BY c."fecha" DESC, c."id" DESC`;
  }

  // ───────────── Por facturar / desde oportunidad ─────────────

  async porFacturar(companyId: number, emisorIds?: number[]) {
    const filas = await this.prisma.$queryRaw<
      { opportunityId: number; nombre: string; salesClientId: number; clienteNombre: string; monto: number;
        ganadaEn: string; tieneCotizacion: boolean; facturaBorradorId: number | null; pilar: string | null; emisorBorradorId: number | null }[]
    >`SELECT o."id" AS "opportunityId", COALESCE(NULLIF(o."title", ''), c."name") AS "nombre",
        o."salesClientId", c."name" AS "clienteNombre",
        COALESCE(o."quotedAmount", 0)::float8 AS "monto",
        COALESCE(o."closedAt", o."updatedAt")::text AS "ganadaEn",
        EXISTS (
          SELECT 1 FROM "CotQuoteOportunidad" u JOIN "CotQuote" q ON q."id" = u."quoteId"
          WHERE u."opportunityId" = o."id" AND u."companyId" = ${companyId} AND (u."principal" OR q."status" = 'aceptada')
        ) AS "tieneCotizacion",
        (SELECT f."id" FROM "ContabFactura" f
          WHERE f."opportunityId" = o."id" AND f."companyId" = ${companyId} AND f."estado" = 'BORRADOR' LIMIT 1) AS "facturaBorradorId",
        (SELECT q."pilar" FROM "CotQuoteOportunidad" u JOIN "CotQuote" q ON q."id" = u."quoteId"
          WHERE u."opportunityId" = o."id" AND u."companyId" = ${companyId} AND (u."principal" OR q."status" = 'aceptada')
          ORDER BY u."principal" DESC, q."quoteDate" DESC, q."id" DESC LIMIT 1) AS "pilar",
        (SELECT f."emisorId" FROM "ContabFactura" f
          WHERE f."opportunityId" = o."id" AND f."companyId" = ${companyId} AND f."estado" = 'BORRADOR' LIMIT 1) AS "emisorBorradorId"
      FROM "SalesOpportunity" o JOIN "SalesClient" c ON c."id" = o."salesClientId"
      WHERE o."companyId" = ${companyId} AND o."outcome" = 'GANADA'
        AND NOT EXISTS (
          SELECT 1 FROM "ContabFactura" f
          WHERE f."opportunityId" = o."id" AND f."companyId" = ${companyId} AND f."estado" = 'EMITIDA')
      ORDER BY COALESCE(o."closedAt", o."updatedAt") DESC, o."id" DESC`;
    // Una venta ganada todavía no es de una empresa: se sugiere la del pilar de su cotización (Gemeseg, Megamont o Adasmeg).
    // Con el filtro de empresas se ven las de las empresas marcadas y las que no tienen una sugerida clara.
    const basicos = await this.emisores.basicos(companyId);
    const nombres = new Map(basicos.map((e) => [e.id, e.nombre]));
    return filas
      .map((f) => {
        const sugerida = f.emisorBorradorId ?? empresaSugerida(basicos, [], f.pilar);
        return { ...f, emisorSugeridoId: sugerida, emisorSugeridoNombre: sugerida ? nombres.get(sugerida) ?? null : null };
      })
      .filter((f) => !emisorIds || f.emisorSugeridoId === null || emisorIds.includes(f.emisorSugeridoId));
  }

  /**
   * Crea (o devuelve el existente) el borrador de factura de una oportunidad ganada, con las líneas de su
   * cotización «aceptada» (la principal; si no hay, la más reciente unida con estado aceptada). Idempotente.
   * Sin cotización usable: 400 «La oportunidad no tiene una cotización aceptada».
   */
  async crearBorradorDesdeOportunidad(companyId: number, opportunityId: number, userId: number, emisorIdIn?: number | null) {
    const [existente] = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "ContabFactura"
      WHERE "companyId" = ${companyId} AND "opportunityId" = ${opportunityId} AND "estado" <> 'ANULADA' LIMIT 1`;
    if (existente) return this.detalle(companyId, existente.id);

    const opp = await this.prisma.salesOpportunity.findFirst({
      where: { id: opportunityId, companyId },
      include: { salesClient: true },
    });
    if (!opp) throw new NotFoundException('Oportunidad no encontrada.');
    if (opp.outcome !== 'GANADA') throw new BadRequestException('La oportunidad todavía no está ganada.');

    const [union] = await this.prisma.$queryRaw<{ quoteId: number }[]>`
      SELECT u."quoteId" FROM "CotQuoteOportunidad" u JOIN "CotQuote" q ON q."id" = u."quoteId"
      WHERE u."opportunityId" = ${opportunityId} AND u."companyId" = ${companyId}
        AND (u."principal" OR q."status" = 'aceptada')
      ORDER BY u."principal" DESC, q."quoteDate" DESC, q."id" DESC LIMIT 1`;
    const sinCotizacion = () => new BadRequestException('La oportunidad no tiene una cotización aceptada');
    if (!union) throw sinCotizacion();
    const q = await this.prisma.cotQuote.findFirst({ where: { id: union.quoteId, companyId } });
    if (!q) throw sinCotizacion();
    // Empresa del borrador: la que se pidió o, si no (se crea sola al ganar la venta), la del pilar de la cotización, y si no, la principal.
    // Mientras sea borrador se puede cambiar.
    const emisor = emisorIdIn
      ? await this.emisores.exigir(companyId, emisorIdIn, 'la empresa que factura')
      : await this.emisores.fila(companyId, empresaSugerida(await this.emisores.basicos(companyId), [], q.pilar) ?? (await this.emisores.principal(companyId)).id);

    let items: ReturnType<typeof sanitizeLines>;
    try {
      items = sanitizeLines(q.items);
    } catch {
      throw sinCotizacion();
    }
    const codigos = [
      ...new Set(items.map((l) => (l as { code?: unknown }).code).filter((c): c is string => typeof c === 'string')),
    ];
    const productos = await this.prisma.cotProduct.findMany({
      where: { companyId, ...(codigos.length ? { code: { in: codigos } } : {}) },
    });
    const calc = calcularCotizacionVenta({
      items,
      catalogo: new Map(productos.map((p) => [p.code, p])),
      supplierMargins: (q.supplierMargins ?? {}) as Record<string, number>,
      installMargin: toNum(q.installMargin),
      discountType: q.discountType,
      discountValue: toNum(q.discountValue),
    });

    const lineas: LineaFacturaDto[] = [];
    const fila = (codigo: string, descripcion: string, cantidad: number, precioUnitario: number) => {
      if (cantidad > 0) lineas.push({ codigo, descripcion: descripcion || 'Servicio', cantidad, precioUnitario, ivaPct: IVA_PCT_DEFECTO });
    };
    for (const b of calc.bloques) {
      if (b.tipo === 'producto') {
        fila(b.fila.codigo, [b.fila.nombre, b.fila.modelo].filter(Boolean).join(' · '), b.fila.cantidad, b.fila.precioUnitario);
      } else {
        for (const f of b.filas) {
          fila(f.codigo, [`${b.nombre}: ${f.nombre}`, f.modelo].filter(Boolean).join(' · '), f.cantidad, f.precioUnitario);
        }
      }
    }
    for (const s of calc.custodias) fila('', s.descripcion, s.cantidad, s.precioUnitario);
    for (const s of calc.instalaciones) fila('', [s.descripcion, s.detalle].filter(Boolean).join(' · '), s.cantidad, s.precioUnitario);
    if (!lineas.length) throw sinCotizacion();

    const cliente = (q.client ?? {}) as Record<string, string>;
    const sc = opp.salesClient;
    const identificacion = (sc.ruc || cliente.ruc || '').trim();
    const dto: FacturaDto = {
      salesClientId: sc.id,
      clienteTipoId: sc.tipoIdentificacion || inferirTipoId(identificacion),
      clienteIdentificacion: identificacion,
      clienteNombre: sc.razonSocial || sc.name || cliente.name || '',
      clienteDireccion: sc.address || cliente.address || '',
      clienteEmail: sc.emailFacturacion || sc.email || cliente.email || '',
      clienteTelefono: sc.phone || cliente.phone || '',
      descuentoTipo: q.discountType,
      descuentoValor: toNum(q.discountValue),
      lineas,
    };
    const n = this.normalizar(dto);
    const totales = calcularTotalesFactura(n.lineas, n.descuentoTipo, n.descuentoValor);
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const [{ id }] = await tx.$queryRaw<{ id: number }[]>`
          INSERT INTO "ContabFactura" ("companyId", "emisorId", "establecimiento", "puntoEmision", "estado", "origen",
            "salesClientId", "opportunityId", "quoteId", "clienteTipoId", "clienteIdentificacion",
            "clienteNombre", "clienteDireccion", "clienteEmail", "clienteTelefono",
            "descuentoTipo", "descuentoValor", "subtotalBruto", "descuento", "baseImponible", "iva", "total", "createdBy")
          VALUES (${companyId}, ${emisor.id}, ${emisor.establecimiento}, ${emisor.puntoEmision}, 'BORRADOR', 'OPORTUNIDAD',
            ${sc.id}, ${opportunityId}, ${q.id}, ${n.clienteTipoId}, ${n.clienteIdentificacion},
            ${n.clienteNombre}, ${n.clienteDireccion}, ${n.clienteEmail}, ${n.clienteTelefono},
            ${n.descuentoTipo}, ${n.descuentoValor}, ${totales.subtotalBruto}, ${totales.descuento},
            ${totales.baseImponible}, ${totales.iva}, ${totales.total}, ${userId})
          RETURNING "id"`;
        await this.escribirLineas(tx, id, n.lineas);
        return id;
      });
      return this.detalle(companyId, id);
    } catch (err) {
      // Otra petición creó el borrador a la vez (índice único parcial): se devuelve ese.
      const [otro] = await this.prisma.$queryRaw<{ id: number }[]>`
        SELECT "id" FROM "ContabFactura"
        WHERE "companyId" = ${companyId} AND "opportunityId" = ${opportunityId} AND "estado" <> 'ANULADA' LIMIT 1`;
      if (otro) return this.detalle(companyId, otro.id);
      if (err instanceof BadRequestException) throw err;
      this.logger.error(`No se pudo crear el borrador de la oportunidad ${opportunityId}: ${(err as Error).message}`);
      throw new BadRequestException('No se pudo crear la factura. Inténtalo de nuevo.');
    }
  }

  // ───────────── Dashboard ─────────────

  async dashboard(
    companyId: number, mesIn?: string, desdeIn?: string, hastaIn?: string,
    filtros: { sector?: string; tipoNegocio?: string; origen?: string; clienteId?: number } = {},
    emisorIds?: number[],
  ) {
    // Periodo medido: rango de días o, sin rango, el mes. La serie son los 6 meses hasta el último.
    const { desde, hasta } = resolverPeriodo(mesIn, desdeIn, hastaIn);
    const mes = hasta.slice(0, 7);
    const hoy = diaEcuador(new Date());
    const meses = ultimosMeses(mes, 6);
    const primerDia = `${meses[0]}-01` < desde ? `${meses[0]}-01` : desde;

    const todas = (
      await this.prisma.$queryRaw<FacturaFila[]>`
        SELECT ${COLUMNAS} FROM "ContabFactura" f WHERE f."companyId" = ${companyId} AND f."estado" = 'EMITIDA'
          AND (${emisorIds ?? null}::int[] IS NULL OR f."emisorId" = ANY(${emisorIds ?? null}::int[]))`
    ).map((f) => ({ f, ...derivar(f, hoy) }));
    // Publico/privado y tipo de negocio son datos del cliente del Directorio (los mismos que edita Ventas).
    const perfiles = new Map(
      (await this.prisma.$queryRaw<{ id: number; sector: string | null; tipo: string | null }[]>`
        SELECT "id", NULLIF("extra"->>'sector', '') AS "sector", NULLIF("extra"->>'tipo_negocio', '') AS "tipo"
        FROM "SalesClient" WHERE "companyId" = ${companyId}`).map((c) => [c.id, c]),
    );
    const perfilDe = (f: FacturaFila) => (f.salesClientId ? perfiles.get(f.salesClientId) : undefined);
    const emitidas = todas.filter(({ f }) =>
      (!filtros.origen || f.origen === filtros.origen)
      && (!filtros.clienteId || f.salesClientId === filtros.clienteId)
      && (!filtros.sector || perfilDe(f)?.sector === filtros.sector)
      && (!filtros.tipoNegocio || perfilDe(f)?.tipo === filtros.tipoNegocio));
    const idsEmitidas = new Set(emitidas.map((e) => e.f.id));
    const cobros = (await this.prisma.$queryRaw<{ facturaId: number; fecha: string; monto: number }[]>`
      SELECT c."facturaId", c."fecha"::text AS "fecha", c."monto"::float8 AS "monto"
      FROM "ContabCobro" c JOIN "ContabFactura" f ON f."id" = c."facturaId"
      WHERE c."companyId" = ${companyId} AND f."estado" = 'EMITIDA' AND c."forma" <> 'RETENCION'
        AND c."fecha" >= ${primerDia}::date AND c."fecha" <= ${hasta}::date`)
      .filter((c) => idsEmitidas.has(c.facturaId));
    // Notas de crédito: restan de lo facturado el día en que se emiten (lo retenido por el cliente NO cuenta como dinero cobrado).
    const creditos = (await this.prisma.$queryRaw<{ facturaId: number; fecha: string; total: number }[]>`
      SELECT n."facturaId", n."fecha"::text AS "fecha", n."total"::float8 AS "total"
      FROM "ContabNotaCredito" n JOIN "ContabFactura" f ON f."id" = n."facturaId"
      WHERE n."companyId" = ${companyId} AND f."estado" = 'EMITIDA' AND n."fecha" >= ${primerDia}::date AND n."fecha" <= ${hasta}::date`)
      .filter((n) => idsEmitidas.has(n.facturaId));
    const facturaDe = new Map(emitidas.map((e) => [e.f.id, e.f]));
    // Viajes de custodia de cada factura, con el precio que Contabilidad les puso (para separar lo cobrado por custodias).
    const viajesFacturados = await this.prisma.$queryRaw<ViajesDeFactura[]>`
      SELECT fv."facturaId", SUM(COALESCE(p."precioBase", 0) + COALESCE(p."precioExtras", 0))::float8 AS "valor",
        COUNT(*) FILTER (WHERE p."precioBase" IS NULL)::int AS "sinPrecio"
      FROM "ContabFacturaViaje" fv LEFT JOIN "ContabCobroViaje" p ON p."custodiaId" = fv."custodiaId"
      WHERE fv."companyId" = ${companyId} GROUP BY fv."facturaId"`;
    const [{ n: nBorradores }] = await this.prisma.$queryRaw<{ n: number }[]>`
      SELECT COUNT(*)::int AS "n" FROM "ContabFactura" WHERE "companyId" = ${companyId} AND "estado" = 'BORRADOR'
        AND (${emisorIds ?? null}::int[] IS NULL OR "emisorId" = ANY(${emisorIds ?? null}::int[]))`;
    const nPorFacturar = (await this.porFacturar(companyId, emisorIds)).filter((p) => p.facturaBorradorId === null).length;

    const enMes = (fecha: string | null, m: string) => !!fecha && fecha.slice(0, 7) === m;
    const delMes = emitidas.filter((e) => e.f.fechaEmision && e.f.fechaEmision >= desde && e.f.fechaEmision <= hasta);
    const conSaldo = emitidas.filter((e) => e.saldo > TOLERANCIA);
    const creditosPeriodo = creditos.filter((n) => n.fecha.slice(0, 10) >= desde && n.fecha.slice(0, 10) <= hasta);
    const totalCreditos = (lista: { total: number }[]) => lista.reduce((s, n) => s + n.total, 0);

    const porEstadoCobro = ESTADOS_COBRO.map((estado) => {
      const grupo = emitidas.filter((e) => e.estadoCobro === estado);
      return { estado, cantidad: grupo.length, monto: r2(grupo.reduce((s, e) => s + e.f.total, 0)) };
    });

    const porCliente = new Map<string, { saldo: number; nFacturas: number }>();
    for (const e of conSaldo) {
      const clave = e.f.clienteNombre || 'Sin nombre';
      const acc = porCliente.get(clave) ?? { saldo: 0, nFacturas: 0 };
      acc.saldo += e.saldo;
      acc.nFacturas += 1;
      porCliente.set(clave, acc);
    }
    const topSaldos = [...porCliente.entries()]
      .map(([clienteNombre, v]) => ({ clienteNombre, saldo: r2(v.saldo), nFacturas: v.nFacturas }))
      .sort((a, b) => b.saldo - a.saldo)
      .slice(0, 8);

    const rangos = [
      { rango: 'Al día', test: (d: number | null) => d === null },
      { rango: '1-30', test: (d: number | null) => d !== null && d >= 1 && d <= 30 },
      { rango: '31-60', test: (d: number | null) => d !== null && d >= 31 && d <= 60 },
      { rango: '61-90', test: (d: number | null) => d !== null && d >= 61 && d <= 90 },
      { rango: 'Más de 90', test: (d: number | null) => d !== null && d > 90 },
    ];
    const antiguedad = rangos.map((r) => {
      const grupo = conSaldo.filter((e) => r.test(e.diasVencida));
      return { rango: r.rango, monto: r2(grupo.reduce((s, e) => s + e.saldo, 0)), cantidad: grupo.length };
    });

    // Lo facturado en el periodo, repartido por una caracteristica del cliente (clave vacia = sin definir).
    const repartir = (clave: (f: FacturaFila) => string | null | undefined) => {
      const m = new Map<string, { monto: number; cantidad: number }>();
      for (const e of delMes) {
        const k = clave(e.f) || 'SIN_DEFINIR';
        const a = m.get(k) ?? { monto: 0, cantidad: 0 };
        a.monto += e.f.total;
        a.cantidad += 1;
        m.set(k, a);
      }
      for (const n of creditosPeriodo) {
        const f = facturaDe.get(n.facturaId);
        if (!f) continue;
        const k = clave(f) || 'SIN_DEFINIR';
        const a = m.get(k) ?? { monto: 0, cantidad: 0 };
        a.monto -= n.total;
        m.set(k, a);
      }
      return [...m.entries()].map(([k, v]) => ({ clave: k, monto: r2(v.monto), cantidad: v.cantidad })).sort((a, b) => b.monto - a.monto);
    };
    const clientes = [...new Map(todas.filter((e) => e.f.salesClientId).map((e) => [e.f.salesClientId as number, e.f.clienteNombre])).entries()]
      .map(([id, nombre]) => ({ id, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre));

    // Por empresa: lo facturado en el periodo (menos notas de crédito), lo cobrado en el periodo y lo que se debe hoy.
    const porEmisorMapa = new Map<number, { emisorId: number; nombre: string; facturado: number; cobrado: number; porCobrar: number; nFacturas: number }>();
    const filaEmisor = (f: FacturaFila) => {
      const k = f.emisorId ?? 0;
      const a = porEmisorMapa.get(k) ?? { emisorId: k, nombre: f.emisorNombre ?? 'Sin empresa', facturado: 0, cobrado: 0, porCobrar: 0, nFacturas: 0 };
      porEmisorMapa.set(k, a);
      return a;
    };
    for (const e of delMes) { const a = filaEmisor(e.f); a.facturado += e.f.total; a.nFacturas += 1; }
    for (const n of creditosPeriodo) { const f = facturaDe.get(n.facturaId); if (f) filaEmisor(f).facturado -= n.total; }
    for (const c of cobros) {
      if (c.fecha.slice(0, 10) < desde || c.fecha.slice(0, 10) > hasta) continue;
      const f = facturaDe.get(c.facturaId);
      if (f) filaEmisor(f).cobrado += c.monto;
    }
    for (const e of conSaldo) filaEmisor(e.f).porCobrar += e.saldo;
    const porEmisor = [...porEmisorMapa.values()]
      .map((a) => ({ ...a, facturado: r2(a.facturado), cobrado: r2(a.cobrado), porCobrar: r2(a.porCobrar) }))
      .sort((a, b) => b.facturado - a.facturado);

    return {
      mes,
      periodo: { desde, hasta },
      porEmisor,
      porSector: repartir((f) => perfilDe(f)?.sector),
      porTipoNegocio: repartir((f) => perfilDe(f)?.tipo),
      porOrigen: repartir((f) => f.origen),
      clientes,
      facturadoMes: r2(delMes.reduce((s, e) => s + e.f.total, 0) - totalCreditos(creditosPeriodo)),
      notasCreditoMes: r2(totalCreditos(creditosPeriodo)),
      cobradoMes: r2(cobros.filter((c) => c.fecha.slice(0, 10) >= desde && c.fecha.slice(0, 10) <= hasta).reduce((s, c) => s + c.monto, 0)),
      // La parte de «cobradoMes» que viene de viajes de custodia (mismo periodo, empresas y filtros).
      cobradoCustodiasMes: cobradoDeCustodias(
        cobros.filter((c) => c.fecha.slice(0, 10) >= desde && c.fecha.slice(0, 10) <= hasta),
        viajesFacturados, (id) => facturaDe.get(id),
      ),
      porCobrar: r2(conSaldo.reduce((s, e) => s + e.saldo, 0)),
      vencido: r2(conSaldo.filter((e) => e.estadoCobro === 'VENCIDA').reduce((s, e) => s + e.saldo, 0)),
      nFacturasMes: delMes.length,
      nBorradores,
      nPorFacturar,
      serie: meses.map((m) => ({
        mes: m,
        facturado: r2(emitidas.filter((e) => enMes(e.f.fechaEmision, m)).reduce((s, e) => s + e.f.total, 0) - totalCreditos(creditos.filter((n) => enMes(n.fecha, m)))),
        cobrado: r2(cobros.filter((c) => enMes(c.fecha, m)).reduce((s, c) => s + c.monto, 0)),
      })),
      porEstadoCobro,
      topSaldos,
      antiguedad,
    };
  }

  // ───────────── PDF ─────────────

  /** Quién emite el documento, para el PDF y el correo: la razón social y el RUC de ESA empresa y su logo. */
  async empresaParaPdf(companyId: number, emisorId: number | null): Promise<EmpresaPdf> {
    const e = await this.emisores.fila(companyId, emisorId ?? (await this.emisores.principal(companyId)).id);
    const logo = e.logoKey ? await this.emisores.leerLogo(companyId, e.id).catch(() => null) : null;
    return {
      name: e.nombreComercial || e.razonSocial || e.nombre,
      domain: '',
      razonSocial: e.razonSocial,
      ruc: e.ruc,
      dirMatriz: e.dirMatriz,
      logo: logo?.buffer ?? null,
    };
  }

  async datosParaPdf(companyId: number, id: number) {
    const factura = await this.detalle(companyId, id);
    return { factura, empresa: await this.empresaParaPdf(companyId, factura.emisorId) };
  }
}
