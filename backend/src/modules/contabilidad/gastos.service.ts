import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as path from 'path';
import { PrismaService } from '../../prisma/prisma.service';
import { deleteStoredFile, readStoredFile, saveStoredFile } from '../../common/utils/stored-file.util';
import { diaDDMMAAAA, diaEcuador, diasDelMes, mesActualEcuador, resolverPeriodo } from '../../common/utils/viaje-fechas.util';
import { r2 } from '../ventas/cotizador-precios.util';
import { fechaValida, texto, TOLERANCIA } from './facturacion.service';
import { liberarConciliacion, conciliadaSql } from './conciliacion-liberar.util';
import { GASTOS_DDL } from './gastos.schema';
import {
  CATEGORIAS_GASTO, MEDIOS_PAGO_GASTO, MEDIOS_TRANSPORTE, SUSTENTOS, TIPOS_COMPROBANTE, TIPOS_CON_AUTORIZACION, TIPOS_CON_SERIE, TIPOS_ID_PROVEEDOR,
  TOLERANCIA_IVA, ivaCalculado, leerFacturaXml, normalizarNumero, problemaIdentificacionProveedor, totalesGasto,
  type FacturaXml, type SubtotalesGasto,
} from './gastos.util';
import { GASTOS_A_MIRAR, sugerirDesdeHistorial, type GastoHistorial } from './gastos-historial.util';
import { asegurarEsquemaContabilidad } from './emisores.schema';
import { EmisoresService } from './emisores.service';
import { nombresEmisores } from './emisores-nombres.util';

type Db = Prisma.TransactionClient;

export interface ProveedorDto {
  tipoIdentificacion?: string;
  identificacion?: string;
  razonSocial?: string;
  nombreComercial?: string;
  email?: string;
  telefono?: string;
  direccion?: string;
  diasCredito?: number | null;
  categoriaDefecto?: string;
  activo?: boolean;
}

export interface GastoDto {
  proveedorId?: number;
  tipoComprobante?: string;
  numero?: string;
  autorizacion?: string;
  fechaEmision?: string;
  sustento?: string;
  categoria?: string;
  centroCosto?: string;
  /** M-054: viaje o guía al que corresponde un viático o pasaje (texto libre, p. ej. «Guía 000123»). */
  viajeRef?: string;
  /** M-054: medio de transporte del pasaje (clave de MEDIOS_TRANSPORTE). */
  medioTransporte?: string;
  descripcion?: string;
  subtotal15?: number;
  subtotal5?: number;
  subtotal0?: number;
  subtotalNoObjeto?: number;
  subtotalExento?: number;
  iva?: number | null;
  formaPago?: string;
  fechaVencimiento?: string | null;
  /** Solo de contado: cómo y cuándo se pagó. */
  medioPago?: string;
  fechaPago?: string;
  referenciaPago?: string;
  origen?: string;
  /** Empresa a la que pertenece el gasto (obligatoria al crear; no se cambia después). */
  emisorId?: number;
}

export interface PagoGastoDto {
  fecha?: string;
  monto?: number;
  medio?: string;
  referencia?: string;
  banco?: string;
  observaciones?: string;
}

export interface GastoFila {
  id: number;
  proveedorId: number;
  proveedorNombre: string;
  proveedorIdentificacion: string;
  emisorId: number | null;
  emisorNombre: string;
  tipoComprobante: string;
  numero: string;
  autorizacion: string;
  fechaEmision: string;
  sustento: string;
  categoria: string;
  centroCosto: string;
  viajeRef: string | null;
  medioTransporte: string | null;
  descripcion: string;
  subtotal15: number;
  subtotal5: number;
  subtotal0: number;
  subtotalNoObjeto: number;
  subtotalExento: number;
  subtotal: number;
  iva: number;
  total: number;
  formaPago: string;
  fechaVencimiento: string | null;
  origen: string;
  estado: string;
  anuladoMotivo: string | null;
  adjuntoNombre: string | null;
  adjuntoTipo: string | null;
  pagado: number;
  pagosManuales: number;
  /** Etapa 2: suma de los pagos de medio RETENCION y la retención vigente (EMITIDA) del gasto, si la tiene. */
  retenido: number;
  retencion: { id: number; numero: string; total: number } | null;
  createdAt: string;
  /** Cuenta contable que la empresa asignó a la categoría del gasto (plan de cuentas); null si no tiene. */
  cuentaCodigo: string | null;
  cuentaNombre: string | null;
}
type GastoFilaBd = Omit<GastoFila, 'retencion'>;

const COLUMNAS_GASTO = Prisma.sql`g."id", g."proveedorId", p."razonSocial" AS "proveedorNombre", p."identificacion" AS "proveedorIdentificacion",
  g."emisorId", COALESCE(e."nombre", '') AS "emisorNombre", g."tipoComprobante", g."numero", g."autorizacion", g."fechaEmision"::text AS "fechaEmision", g."sustento", g."categoria",
  g."centroCosto", g."viajeRef", g."medioTransporte", g."descripcion",
  g."subtotal15"::float8 AS "subtotal15", g."subtotal5"::float8 AS "subtotal5", g."subtotal0"::float8 AS "subtotal0",
  g."subtotalNoObjeto"::float8 AS "subtotalNoObjeto", g."subtotalExento"::float8 AS "subtotalExento",
  g."subtotal"::float8 AS "subtotal", g."iva"::float8 AS "iva", g."total"::float8 AS "total",
  g."formaPago", g."fechaVencimiento"::text AS "fechaVencimiento", g."origen", g."estado", g."anuladoMotivo",
  g."adjuntoNombre", g."adjuntoTipo",
  COALESCE((SELECT SUM(x."monto") FROM "ContabPagoGasto" x WHERE x."gastoId" = g."id"), 0)::float8 AS "pagado",
  (SELECT COUNT(*) FROM "ContabPagoGasto" x WHERE x."gastoId" = g."id" AND NOT x."automatico")::int AS "pagosManuales",
  COALESCE((SELECT SUM(x."monto") FROM "ContabPagoGasto" x WHERE x."gastoId" = g."id" AND x."medio" = 'RETENCION'), 0)::float8 AS "retenido",
  (SELECT c."codigo" FROM "ContabCuentaCategoria" k JOIN "ContabCuenta" c ON c."id" = k."cuentaId" WHERE k."emisorId" = g."emisorId" AND k."categoria" = g."categoria") AS "cuentaCodigo",
  (SELECT c."nombre" FROM "ContabCuentaCategoria" k JOIN "ContabCuenta" c ON c."id" = k."cuentaId" WHERE k."emisorId" = g."emisorId" AND k."categoria" = g."categoria") AS "cuentaNombre",
  g."createdAt"::text AS "createdAt"`;

export const ESTADOS_PAGO_GASTO = ['PAGADO', 'VENCIDO', 'PARCIAL', 'PENDIENTE', 'ANULADO'] as const;

function diferenciaDias(desde: string, hasta: string): number {
  return Math.round((new Date(`${hasta}T00:00:00Z`).getTime() - new Date(`${desde}T00:00:00Z`).getTime()) / 86400000);
}
function sumarDias(dia: string, dias: number): string {
  const d = new Date(`${dia}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Estado de pago de un gasto (derivado, nunca guardado), su saldo y los días que faltan para vencer (negativo = vencido). */
export function derivarGasto(g: Pick<GastoFila, 'estado' | 'total' | 'pagado' | 'fechaVencimiento'>, hoy: string) {
  if (g.estado === 'ANULADO') return { saldo: 0, estadoPago: 'ANULADO' as const, diasParaVencer: null as number | null };
  const saldo = r2(g.total - g.pagado);
  const diasParaVencer = saldo > TOLERANCIA && g.fechaVencimiento ? diferenciaDias(hoy, g.fechaVencimiento) : null;
  let estadoPago: (typeof ESTADOS_PAGO_GASTO)[number] = 'PENDIENTE';
  if (saldo <= TOLERANCIA) estadoPago = 'PAGADO';
  else if (diasParaVencer !== null && diasParaVencer < 0) estadoPago = 'VENCIDO';
  else if (g.pagado > TOLERANCIA) estadoPago = 'PARCIAL';
  return { saldo: saldo <= TOLERANCIA ? 0 : saldo, estadoPago, diasParaVencer };
}

const UPLOADS = path.resolve(process.cwd(), 'uploads');
const MAX_ADJUNTO = 5 * 1024 * 1024;
const TIPOS_ADJUNTO: Record<string, string> = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'text/xml': 'xml', 'application/xml': 'xml',
};

/**
 * Lote 1 «Gastos y proveedores» (2026-12-07): maestro de proveedores, registro de gastos y compras con los datos del SRI
 * (sin emisión electrónica), importación del XML de una factura recibida, cuentas por pagar con abonos y reportes.
 * Todo se filtra por companyId y los importes se recalculan en el servidor.
 */
@Injectable()
export class GastosService implements OnModuleInit {
  private readonly logger = new Logger(GastosService.name);

  constructor(private readonly prisma: PrismaService, private readonly emisores: EmisoresService) {}

  async onModuleInit() {
    try {
      await asegurarEsquemaContabilidad(this.prisma);
    } catch (err) {
      this.logger.warn(`No se pudieron asegurar las tablas de Gastos: ${(err as Error).message}`);
    }
  }

  catalogos() {
    return {
      tiposComprobante: TIPOS_COMPROBANTE, tiposConSerie: TIPOS_CON_SERIE, tiposConAutorizacion: TIPOS_CON_AUTORIZACION,
      sustentos: SUSTENTOS, categorias: CATEGORIAS_GASTO, mediosPago: MEDIOS_PAGO_GASTO, mediosTransporte: MEDIOS_TRANSPORTE,
    };
  }

  // ───────────── Proveedores ─────────────

  /** Los proveedores son de TODA la cuenta; solo sus cifras (gastos, saldo, vencido) respetan las empresas marcadas. */
  async listarProveedores(companyId: number, emisorIds?: number[]) {
    const hoy = diaEcuador(new Date());
    return this.prisma.$queryRaw<unknown[]>`
      SELECT p."id", p."tipoIdentificacion", p."identificacion", p."razonSocial", p."nombreComercial", p."email", p."telefono",
        p."direccion", p."diasCredito", p."categoriaDefecto", p."activo", p."createdAt"::text AS "createdAt",
        COALESCE(s."gastos", 0)::int AS "gastos", COALESCE(s."totalGastado", 0)::float8 AS "totalGastado",
        COALESCE(s."saldo", 0)::float8 AS "saldo", COALESCE(s."vencido", 0)::float8 AS "vencido", s."ultimoGasto"
      FROM "ContabProveedor" p
      LEFT JOIN LATERAL (
        SELECT COUNT(*) AS "gastos", SUM(g."total") AS "totalGastado",
          SUM(g."total" - COALESCE((SELECT SUM(x."monto") FROM "ContabPagoGasto" x WHERE x."gastoId" = g."id"), 0)) AS "saldo",
          SUM(CASE WHEN g."fechaVencimiento" < ${hoy}::date
                THEN g."total" - COALESCE((SELECT SUM(x."monto") FROM "ContabPagoGasto" x WHERE x."gastoId" = g."id"), 0) ELSE 0 END) AS "vencido",
          MAX(g."fechaEmision")::text AS "ultimoGasto"
        FROM "ContabGasto" g WHERE g."proveedorId" = p."id" AND g."estado" <> 'ANULADO'
          AND (${emisorIds ?? null}::int[] IS NULL OR g."emisorId" = ANY(${emisorIds ?? null}::int[]))
      ) s ON TRUE
      WHERE p."companyId" = ${companyId}
      ORDER BY p."razonSocial"`;
  }

  private limpiarProveedor(dto: ProveedorDto, parcial: boolean) {
    const data: Record<string, unknown> = {};
    if (!parcial || dto.tipoIdentificacion !== undefined) {
      const t = texto(dto.tipoIdentificacion, 20).toUpperCase() || 'RUC';
      if (!(TIPOS_ID_PROVEEDOR as readonly string[]).includes(t)) throw new BadRequestException('El tipo de identificación no es válido.');
      data.tipoIdentificacion = t;
    }
    if (!parcial || dto.identificacion !== undefined) {
      let id = texto(dto.identificacion, 30);
      if (/^[\d\s.-]+$/.test(id)) id = id.replace(/[\s.-]/g, '');
      data.identificacion = id.toUpperCase();
    }
    if (!parcial || dto.razonSocial !== undefined) {
      const r = texto(dto.razonSocial, 300);
      if (r.length < 2) throw new BadRequestException('Escribe la razón social o el nombre del proveedor.');
      data.razonSocial = r;
    }
    if (dto.nombreComercial !== undefined) data.nombreComercial = texto(dto.nombreComercial, 300);
    if (dto.email !== undefined) {
      const e = texto(dto.email, 200);
      if (e && !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/.test(e)) throw new BadRequestException('El correo no tiene un formato válido (ejemplo: pagos@proveedor.com).');
      data.email = e;
    }
    if (dto.telefono !== undefined) data.telefono = texto(dto.telefono, 50);
    if (dto.direccion !== undefined) data.direccion = texto(dto.direccion, 500);
    if (dto.diasCredito !== undefined) {
      if (dto.diasCredito === null || (dto.diasCredito as unknown) === '') data.diasCredito = null;
      else {
        const n = Number(dto.diasCredito);
        if (!Number.isInteger(n) || n < 0 || n > 365) throw new BadRequestException('Los días de crédito van de 0 a 365.');
        data.diasCredito = n;
      }
    }
    if (dto.categoriaDefecto !== undefined) {
      const c = texto(dto.categoriaDefecto, 40);
      if (c && !CATEGORIAS_GASTO[c]) throw new BadRequestException('La categoría elegida no es válida.');
      data.categoriaDefecto = c;
    }
    if (dto.activo !== undefined) data.activo = !!dto.activo;
    return data;
  }

  async crearProveedor(companyId: number, userId: number, dto: ProveedorDto) {
    const d = this.limpiarProveedor(dto ?? {}, false);
    const problema = problemaIdentificacionProveedor(d.tipoIdentificacion as string, d.identificacion as string);
    if (problema) throw new BadRequestException(problema);
    await this.exigirIdentificacionLibre(companyId, d.identificacion as string);
    try {
      const [p] = await this.prisma.$queryRaw<{ id: number }[]>`
        INSERT INTO "ContabProveedor" ("companyId", "tipoIdentificacion", "identificacion", "razonSocial", "nombreComercial", "email",
          "telefono", "direccion", "diasCredito", "categoriaDefecto", "createdBy")
        VALUES (${companyId}, ${d.tipoIdentificacion}, ${d.identificacion}, ${d.razonSocial}, ${(d.nombreComercial as string) ?? ''},
          ${(d.email as string) ?? ''}, ${(d.telefono as string) ?? ''}, ${(d.direccion as string) ?? ''},
          ${(d.diasCredito as number | null) ?? null}::int, ${(d.categoriaDefecto as string) ?? ''}, ${userId})
        RETURNING "id"`;
      return this.getProveedor(companyId, p.id);
    } catch (err) {
      if ((err as { code?: string; meta?: { code?: string } })?.meta?.code === '23505') {
        throw new ConflictException('Ya existe un proveedor con esa identificación.');
      }
      throw err;
    }
  }

  private async exigirIdentificacionLibre(companyId: number, identificacion: string, excepto?: number) {
    const [otro] = await this.prisma.$queryRaw<{ id: number; razonSocial: string }[]>`
      SELECT "id", "razonSocial" FROM "ContabProveedor"
      WHERE "companyId" = ${companyId} AND "identificacion" = ${identificacion} AND "id" <> ${excepto ?? 0}`;
    if (otro) throw new ConflictException(`Ya existe un proveedor con esa identificación: ${otro.razonSocial.replace(/\.+$/, '')}.`);
  }

  async getProveedor(companyId: number, id: number) {
    const [p] = await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT "id", "tipoIdentificacion", "identificacion", "razonSocial", "nombreComercial", "email", "telefono", "direccion",
        "diasCredito", "categoriaDefecto", "activo"
      FROM "ContabProveedor" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (!p) throw new NotFoundException('No se encontró el proveedor.');
    return p;
  }

  async actualizarProveedor(companyId: number, id: number, dto: ProveedorDto) {
    const actual = (await this.getProveedor(companyId, id)) as { tipoIdentificacion: string; identificacion: string };
    const d = this.limpiarProveedor(dto ?? {}, true);
    const tipo = (d.tipoIdentificacion as string) ?? actual.tipoIdentificacion;
    const ident = (d.identificacion as string) ?? actual.identificacion;
    if (tipo !== actual.tipoIdentificacion || ident !== actual.identificacion) {
      const problema = problemaIdentificacionProveedor(tipo, ident);
      if (problema) throw new BadRequestException(problema);
      await this.exigirIdentificacionLibre(companyId, ident, id);
    }
    const sets = Object.entries(d).map(([k, v]) => Prisma.sql`${Prisma.raw(`"${k}"`)} = ${v}`);
    if (sets.length) {
      await this.prisma.$executeRaw`
        UPDATE "ContabProveedor" SET ${Prisma.join(sets, ', ')}, "updatedAt" = NOW() WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    }
    return this.getProveedor(companyId, id);
  }

  // ───────────── Gastos ─────────────

  async listarGastos(companyId: number, desde?: string, hasta?: string, proveedorId?: number, emisorIds?: number[]) {
    if (desde && !fechaValida(desde)) throw new BadRequestException('La fecha «desde» no es válida.');
    if (hasta && !fechaValida(hasta)) throw new BadRequestException('La fecha «hasta» no es válida.');
    const filasBd = await this.prisma.$queryRaw<GastoFilaBd[]>`
      SELECT ${COLUMNAS_GASTO}
      FROM "ContabGasto" g JOIN "ContabProveedor" p ON p."id" = g."proveedorId" LEFT JOIN "ContabEmisor" e ON e."id" = g."emisorId"
      WHERE g."companyId" = ${companyId}
        AND (${emisorIds ?? null}::int[] IS NULL OR g."emisorId" = ANY(${emisorIds ?? null}::int[]))
        AND (${desde ?? null}::date IS NULL OR g."fechaEmision" >= ${desde ?? null}::date)
        AND (${hasta ?? null}::date IS NULL OR g."fechaEmision" <= ${hasta ?? null}::date)
        AND (${proveedorId ?? null}::int IS NULL OR g."proveedorId" = ${proveedorId ?? null}::int)
      ORDER BY g."fechaEmision" DESC, g."id" DESC`;
    const vigentes = await this.prisma.$queryRaw<{ gastoId: number; id: number; numero: string; total: number }[]>`
      SELECT "gastoId", "id", "numero", "total"::float8 AS "total" FROM "ContabRetencionEmitida"
      WHERE "companyId" = ${companyId} AND "estado" = 'EMITIDA'`;
    const porGasto = new Map(vigentes.map((r) => [r.gastoId, { id: r.id, numero: r.numero, total: r.total }]));
    const hoy = diaEcuador(new Date());
    return filasBd.map((g) => {
      const fila: GastoFila = { ...g, retencion: porGasto.get(g.id) ?? null };
      return { ...fila, ...derivarGasto(fila, hoy) };
    });
  }

  async detalleGasto(companyId: number, id: number, db: Db = this.prisma) {
    const [gBd] = await db.$queryRaw<GastoFilaBd[]>`
      SELECT ${COLUMNAS_GASTO}
      FROM "ContabGasto" g JOIN "ContabProveedor" p ON p."id" = g."proveedorId" LEFT JOIN "ContabEmisor" e ON e."id" = g."emisorId"
      WHERE g."id" = ${id} AND g."companyId" = ${companyId}`;
    if (!gBd) throw new NotFoundException('No se encontró el gasto.');
    const [ret = null] = await db.$queryRaw<{ id: number; numero: string; total: number }[]>`
      SELECT "id", "numero", "total"::float8 AS "total" FROM "ContabRetencionEmitida"
      WHERE "gastoId" = ${id} AND "companyId" = ${companyId} AND "estado" = 'EMITIDA'`;
    const g: GastoFila = { ...gBd, retencion: ret };
    const pagos = await db.$queryRaw<unknown[]>`
      SELECT "id", "fecha"::text AS "fecha", "monto"::float8 AS "monto", "medio", "referencia", "banco", "observaciones", "automatico",
        "retencionId", "createdAt"::text AS "createdAt", ${conciliadaSql('PAGO_GASTO', Prisma.sql`"ContabPagoGasto"."id"`)} AS "conciliado"
      FROM "ContabPagoGasto" WHERE "gastoId" = ${id} AND "companyId" = ${companyId} ORDER BY "fecha", "id"`;
    return { ...g, ...derivarGasto(g, diaEcuador(new Date())), pagos };
  }

  /** Valida y normaliza un gasto. El servidor recalcula subtotal y total; el IVA escrito se acepta con ±$0.05 del calculado. */
  private async limpiarGasto(db: Db, companyId: number, dto: GastoDto) {
    const hoy = diaEcuador(new Date());
    const proveedorId = Number(dto.proveedorId);
    if (!Number.isInteger(proveedorId) || proveedorId <= 0) throw new BadRequestException('Elige el proveedor.');
    const [prov] = await db.$queryRaw<{ id: number; activo: boolean }[]>`
      SELECT "id", "activo" FROM "ContabProveedor" WHERE "id" = ${proveedorId} AND "companyId" = ${companyId}`;
    if (!prov) throw new BadRequestException('El proveedor elegido no existe.');

    const tipo = texto(dto.tipoComprobante, 4) || '01';
    if (!TIPOS_COMPROBANTE[tipo]) throw new BadRequestException('El tipo de comprobante no es válido.');
    const numero = normalizarNumero(tipo, texto(dto.numero, 60));
    if (!numero) {
      throw new BadRequestException(TIPOS_CON_SERIE.includes(tipo)
        ? 'El número del comprobante va como 001-001-000000123 (establecimiento, punto de emisión y secuencial).'
        : 'Escribe el número del comprobante.');
    }
    const autorizacion = texto(dto.autorizacion, 60).replace(/\s/g, '');
    if (autorizacion && !/^(\d{10}|\d{37}|\d{49})$/.test(autorizacion)) {
      throw new BadRequestException('La autorización del SRI tiene 10 dígitos (comprobante impreso) o 49 (electrónico), solo números.');
    }
    if (!autorizacion && TIPOS_CON_AUTORIZACION.includes(tipo)) throw new BadRequestException('Escribe el número de autorización del SRI.');

    const fechaEmision = texto(dto.fechaEmision, 10);
    if (!fechaValida(fechaEmision)) throw new BadRequestException('La fecha de emisión no existe o está incompleta.');
    if (fechaEmision > hoy) throw new BadRequestException('La fecha de emisión no puede ser futura.');
    if (fechaEmision < '2015-01-01') throw new BadRequestException('La fecha de emisión es demasiado antigua: revisa el año.');

    const categoria = texto(dto.categoria, 40) || 'OTROS';
    if (!CATEGORIAS_GASTO[categoria]) throw new BadRequestException('La categoría elegida no es válida.');

    const montos = {} as SubtotalesGasto;
    for (const k of ['subtotal15', 'subtotal5', 'subtotal0', 'subtotalNoObjeto', 'subtotalExento'] as const) {
      const v = dto[k] === undefined || dto[k] === null || (dto[k] as unknown) === '' ? 0 : Number(dto[k]);
      if (!Number.isFinite(v) || v < 0 || v > 1e9) throw new BadRequestException('Los subtotales deben ser números de $0 o más.');
      montos[k] = r2(v);
    }
    const calculado = ivaCalculado(montos);
    let iva = calculado;
    if (dto.iva !== undefined && dto.iva !== null && (dto.iva as unknown) !== '') {
      iva = r2(Number(dto.iva));
      if (!Number.isFinite(iva) || iva < 0) throw new BadRequestException('El IVA debe ser de $0 o más.');
      if (Math.abs(iva - calculado) > TOLERANCIA_IVA) {
        throw new BadRequestException(`El IVA ($${iva.toFixed(2)}) no cuadra con los subtotales: debería ser $${calculado.toFixed(2)}.`);
      }
    }
    // Sin sustento (importación de XML o llamada directa): 01 si la compra lleva IVA y 02 si no; la pantalla obliga a elegirlo.
    const sustento = texto(dto.sustento, 4) || (iva > 0 ? '01' : '02');
    if (!SUSTENTOS[sustento]) throw new BadRequestException('El sustento tributario no es válido.');
    const tot = totalesGasto(montos, iva);
    if (tot.subtotal <= 0) throw new BadRequestException('Escribe al menos un subtotal mayor que cero.');

    const formaPago = texto(dto.formaPago, 10).toUpperCase() || 'CONTADO';
    if (formaPago !== 'CONTADO' && formaPago !== 'CREDITO') throw new BadRequestException('La forma de pago es «Contado» o «Crédito».');
    let fechaVencimiento: string | null = null;
    let medioPago = '';
    let fechaPago = '';
    if (formaPago === 'CREDITO') {
      fechaVencimiento = texto(dto.fechaVencimiento, 10);
      if (!fechaValida(fechaVencimiento)) throw new BadRequestException('Indica la fecha de vencimiento del crédito.');
      if (fechaVencimiento < fechaEmision) throw new BadRequestException('El vencimiento no puede ser anterior a la fecha de emisión.');
    } else {
      medioPago = texto(dto.medioPago, 20).toUpperCase() || 'TRANSFERENCIA';
      if (!MEDIOS_PAGO_GASTO[medioPago]) throw new BadRequestException('El medio de pago no es válido.');
      fechaPago = texto(dto.fechaPago, 10) || fechaEmision;
      if (!fechaValida(fechaPago)) throw new BadRequestException('La fecha del pago no existe o está incompleta.');
      if (fechaPago > hoy) throw new BadRequestException('La fecha del pago no puede ser futura.');
      if (fechaPago < fechaEmision) throw new BadRequestException('El pago no puede ser anterior a la fecha de emisión.');
    }
    const origen = texto(dto.origen, 10).toUpperCase() === 'XML' ? 'XML' : 'MANUAL';
    // M-054: viaje y medio solo cuentan en viáticos y pasajes; en otra categoría se ignoran.
    const esViaje = categoria === 'ALIMENTACION_VIATICOS' || categoria === 'PASAJES';
    const viajeRef = esViaje ? texto(dto.viajeRef, 80) || null : null;
    const medioTransporte = esViaje ? texto(dto.medioTransporte, 20).toUpperCase() || null : null;
    if (medioTransporte && !MEDIOS_TRANSPORTE[medioTransporte]) throw new BadRequestException('El medio de transporte no es válido.');
    return {
      proveedorId, tipo, numero, autorizacion, fechaEmision, sustento, categoria, viajeRef, medioTransporte,
      centroCosto: texto(dto.centroCosto, 80), descripcion: texto(dto.descripcion, 500),
      montos, ...tot, formaPago, fechaVencimiento, medioPago, fechaPago, referenciaPago: texto(dto.referenciaPago, 200), origen,
    };
  }

  private async exigirNoDuplicado(db: Db, companyId: number, proveedorId: number, numero: string, excepto?: number) {
    const [dup] = await db.$queryRaw<{ id: number; fechaEmision: string }[]>`
      SELECT "id", "fechaEmision"::text AS "fechaEmision" FROM "ContabGasto"
      WHERE "companyId" = ${companyId} AND "proveedorId" = ${proveedorId} AND "numero" = ${numero}
        AND "estado" <> 'ANULADO' AND "id" <> ${excepto ?? 0}`;
    if (dup) {
      throw new ConflictException(`Ese comprobante ya está registrado: ${numero} de este proveedor, del ${diaDDMMAAAA(dup.fechaEmision)}.`);
    }
  }

  private esDuplicadoBd(err: unknown) {
    const e = err as { code?: string; meta?: { code?: string }; message?: string };
    return e?.meta?.code === '23505' || e?.code === 'P2010' && /23505|duplicate key/.test(e?.message ?? '');
  }

  async crearGasto(companyId: number, userId: number, dto: GastoDto) {
    // La empresa es obligatoria y se valida contra la cuenta de la sesión (nunca se confía en el cuerpo).
    const emisor = await this.emisores.exigir(companyId, dto?.emisorId);
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const d = await this.limpiarGasto(tx, companyId, dto ?? {});
        return this.insertarGasto(tx, companyId, userId, d, d.origen, emisor.id);
      });
      return this.detalleGasto(companyId, id);
    } catch (err) {
      if (this.esDuplicadoBd(err)) throw new ConflictException('Ese comprobante de este proveedor ya está registrado.');
      throw err;
    }
  }

  private async insertarGasto(tx: Db, companyId: number, userId: number,
    d: Awaited<ReturnType<GastosService['limpiarGasto']>>, origen: string, emisorId: number): Promise<number> {
    await this.exigirNoDuplicado(tx, companyId, d.proveedorId, d.numero);
    const [g] = await tx.$queryRaw<{ id: number }[]>`
      INSERT INTO "ContabGasto" ("companyId", "emisorId", "proveedorId", "tipoComprobante", "numero", "autorizacion", "fechaEmision", "sustento",
        "categoria", "centroCosto", "viajeRef", "medioTransporte", "descripcion", "subtotal15", "subtotal5", "subtotal0", "subtotalNoObjeto", "subtotalExento",
        "subtotal", "iva", "total", "formaPago", "fechaVencimiento", "origen", "createdBy")
      VALUES (${companyId}, ${emisorId}, ${d.proveedorId}, ${d.tipo}, ${d.numero}, ${d.autorizacion}, ${d.fechaEmision}::date, ${d.sustento},
        ${d.categoria}, ${d.centroCosto}, ${d.viajeRef}, ${d.medioTransporte}, ${d.descripcion}, ${d.montos.subtotal15}, ${d.montos.subtotal5}, ${d.montos.subtotal0},
        ${d.montos.subtotalNoObjeto}, ${d.montos.subtotalExento}, ${d.subtotal}, ${d.iva}, ${d.total}, ${d.formaPago},
        ${d.fechaVencimiento}::date, ${origen}, ${userId})
      RETURNING "id"`;
    if (d.formaPago === 'CONTADO') await this.pagoContado(tx, companyId, userId, g.id, d, emisorId);
    return g.id;
  }

  /**
   * Etapa 2 · Caja chica: la reposición del fondo crea, dentro de SU transacción, un gasto de contado por cada gasto menor
   * con comprobante (origen CAJA_CHICA). Valida igual que un gasto normal (duplicados, autorización, IVA...).
   */
  async crearGastoEnTx(tx: Db, companyId: number, userId: number, dto: GastoDto, emisorId: number): Promise<number> {
    // La empresa del gasto es la de la caja que se repone: nunca viene del cuerpo.
    const d = await this.limpiarGasto(tx, companyId, { ...dto, formaPago: 'CONTADO' });
    return this.insertarGasto(tx, companyId, userId, d, 'CAJA_CHICA', emisorId);
  }

  private async pagoContado(tx: Db, companyId: number, userId: number, gastoId: number,
    d: { total: number; medioPago: string; fechaPago: string; referenciaPago: string }, emisorId: number | null) {
    await tx.$executeRaw`
      INSERT INTO "ContabPagoGasto" ("companyId", "emisorId", "gastoId", "fecha", "monto", "medio", "referencia", "automatico", "createdBy")
      VALUES (${companyId}, ${emisorId}::int, ${gastoId}, ${d.fechaPago}::date, ${d.total}, ${d.medioPago}, ${d.referenciaPago}, TRUE, ${userId})`;
  }

  /** Editar: solo un gasto vigente sin abonos registrados a mano (si los tiene, primero se deshacen). */
  async actualizarGasto(companyId: number, userId: number, id: number, dto: GastoDto) {
    try {
      await this.prisma.$transaction(async (tx) => {
        const actual = await this.detalleGasto(companyId, id, tx);
        if (actual.estado === 'ANULADO') throw new BadRequestException('Un gasto anulado no se puede editar.');
        if (actual.retencion) throw new BadRequestException(`Este gasto tiene la retención ${actual.retencion.numero}: anúlala antes de editar el gasto.`);
        if (actual.pagosManuales > 0) throw new BadRequestException('Este gasto ya tiene pagos registrados: deshazlos antes de editarlo.');
        if (actual.origen === 'CAJA_CHICA') throw new BadRequestException('Este gasto viene de una reposición de caja chica: corrígelo desde Caja chica.');
        // La empresa de un gasto no se cambia al editar (sus pagos y su retención ya cuelgan de ella).
        if (dto?.emisorId !== undefined && dto.emisorId !== null && Number(dto.emisorId) !== actual.emisorId) {
          throw new BadRequestException('La empresa de un gasto no se puede cambiar. Anula el gasto y regístralo con la empresa correcta.');
        }
        const d = await this.limpiarGasto(tx, companyId, { ...dto, origen: actual.origen });
        await this.exigirNoDuplicado(tx, companyId, d.proveedorId, d.numero, id);
        await tx.$executeRaw`
          UPDATE "ContabGasto" SET "proveedorId" = ${d.proveedorId}, "tipoComprobante" = ${d.tipo}, "numero" = ${d.numero},
            "autorizacion" = ${d.autorizacion}, "fechaEmision" = ${d.fechaEmision}::date, "sustento" = ${d.sustento},
            "categoria" = ${d.categoria}, "centroCosto" = ${d.centroCosto}, "viajeRef" = ${d.viajeRef}, "medioTransporte" = ${d.medioTransporte}, "descripcion" = ${d.descripcion},
            "subtotal15" = ${d.montos.subtotal15}, "subtotal5" = ${d.montos.subtotal5}, "subtotal0" = ${d.montos.subtotal0},
            "subtotalNoObjeto" = ${d.montos.subtotalNoObjeto}, "subtotalExento" = ${d.montos.subtotalExento},
            "subtotal" = ${d.subtotal}, "iva" = ${d.iva}, "total" = ${d.total}, "formaPago" = ${d.formaPago},
            "fechaVencimiento" = ${d.fechaVencimiento}::date, "updatedAt" = NOW()
          WHERE "id" = ${id} AND "companyId" = ${companyId}`;
        await liberarConciliacion(tx, companyId, 'PAGO_GASTO', Prisma.sql`SELECT "id" FROM "ContabPagoGasto" WHERE "gastoId" = ${id} AND "companyId" = ${companyId} AND "automatico"`);
        await tx.$executeRaw`DELETE FROM "ContabPagoGasto" WHERE "gastoId" = ${id} AND "companyId" = ${companyId} AND "automatico"`;
        if (d.formaPago === 'CONTADO') await this.pagoContado(tx, companyId, userId, id, d, actual.emisorId);
      });
    } catch (err) {
      if (this.esDuplicadoBd(err)) throw new ConflictException('Ese comprobante de este proveedor ya está registrado.');
      throw err;
    }
    return this.detalleGasto(companyId, id);
  }

  async anularGasto(companyId: number, id: number, motivo?: string) {
    const m = texto(motivo, 300);
    if (m.length < 3) throw new BadRequestException('Escribe el motivo de la anulación.');
    await this.prisma.$transaction(async (tx) => {
      const g = await this.detalleGasto(companyId, id, tx);
      if (g.estado === 'ANULADO') throw new BadRequestException('Este gasto ya está anulado.');
      if (g.retencion) throw new BadRequestException(`Este gasto tiene la retención ${g.retencion.numero}: anúlala antes de anular el gasto.`);
      if (g.pagosManuales > 0) throw new BadRequestException('Este gasto tiene pagos registrados: deshazlos antes de anularlo.');
      await liberarConciliacion(tx, companyId, 'PAGO_GASTO', Prisma.sql`SELECT "id" FROM "ContabPagoGasto" WHERE "gastoId" = ${id} AND "companyId" = ${companyId} AND "automatico"`);
      await tx.$executeRaw`DELETE FROM "ContabPagoGasto" WHERE "gastoId" = ${id} AND "companyId" = ${companyId} AND "automatico"`;
      await tx.$executeRaw`
        UPDATE "ContabGasto" SET "estado" = 'ANULADO', "anuladoMotivo" = ${m}, "anuladoAt" = NOW(), "updatedAt" = NOW()
        WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    });
    return this.detalleGasto(companyId, id);
  }

  // ───────────── Adjunto (StoredFile) ─────────────

  private claveAdjunto(companyId: number, gastoId: number, ext: string) {
    return `contabilidad/gastos/${companyId}/${gastoId}.${ext}`;
  }

  async guardarAdjunto(companyId: number, id: number, archivo?: { buffer: Buffer; mimetype: string; originalname: string; size: number }) {
    if (!archivo?.buffer?.length) throw new BadRequestException('Elige el archivo a adjuntar.');
    if (archivo.size > MAX_ADJUNTO) throw new BadRequestException('El archivo pesa más de 5 MB.');
    let tipo = archivo.mimetype;
    if (!TIPOS_ADJUNTO[tipo] && /\.xml$/i.test(archivo.originalname)) tipo = 'application/xml';
    const ext = TIPOS_ADJUNTO[tipo];
    if (!ext) throw new BadRequestException('Solo se adjuntan PDF, imágenes JPG o PNG y XML.');
    const g = await this.detalleGasto(companyId, id);
    if (g.adjuntoNombre && g.adjuntoTipo) {
      const viejo = this.claveAdjunto(companyId, id, TIPOS_ADJUNTO[g.adjuntoTipo] ?? 'bin');
      await deleteStoredFile(this.prisma, viejo, path.join(UPLOADS, viejo)).catch(() => undefined);
    }
    const key = this.claveAdjunto(companyId, id, ext);
    await saveStoredFile(this.prisma, key, path.join(UPLOADS, key), archivo.buffer, tipo);
    const nombre = (archivo.originalname || `adjunto.${ext}`).replace(/[^\w.\- ()áéíóúñÁÉÍÓÚÑ]/g, '_').slice(0, 150);
    await this.prisma.$executeRaw`
      UPDATE "ContabGasto" SET "adjuntoKey" = ${key}, "adjuntoNombre" = ${nombre}, "adjuntoTipo" = ${tipo}, "updatedAt" = NOW()
      WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return this.detalleGasto(companyId, id);
  }

  async leerAdjunto(companyId: number, id: number) {
    const [g] = await this.prisma.$queryRaw<{ adjuntoKey: string | null; adjuntoNombre: string | null; adjuntoTipo: string | null }[]>`
      SELECT "adjuntoKey", "adjuntoNombre", "adjuntoTipo" FROM "ContabGasto" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (!g?.adjuntoKey) throw new NotFoundException('Este gasto no tiene archivo adjunto.');
    const buffer = await readStoredFile(this.prisma, g.adjuntoKey, path.join(UPLOADS, g.adjuntoKey), g.adjuntoTipo ?? 'application/octet-stream');
    if (!buffer) throw new NotFoundException('No se encontró el archivo adjunto.');
    return { buffer, nombre: g.adjuntoNombre ?? 'adjunto', tipo: g.adjuntoTipo ?? 'application/octet-stream' };
  }

  async quitarAdjunto(companyId: number, id: number) {
    const [g] = await this.prisma.$queryRaw<{ adjuntoKey: string | null }[]>`
      SELECT "adjuntoKey" FROM "ContabGasto" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (!g) throw new NotFoundException('No se encontró el gasto.');
    if (g.adjuntoKey) await deleteStoredFile(this.prisma, g.adjuntoKey, path.join(UPLOADS, g.adjuntoKey));
    await this.prisma.$executeRaw`
      UPDATE "ContabGasto" SET "adjuntoKey" = NULL, "adjuntoNombre" = NULL, "adjuntoTipo" = NULL, "updatedAt" = NOW()
      WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return this.detalleGasto(companyId, id);
  }

  // ───────────── Importar XML (vista previa, no guarda nada) ─────────────

  async vistaPreviaXml(companyId: number, buffer?: Buffer, emisorId?: number) {
    if (!buffer?.length) throw new BadRequestException('Elige el archivo XML de la factura.');
    if (buffer.length > 2 * 1024 * 1024) throw new BadRequestException('El XML pesa más de 2 MB: no parece una factura.');
    let datos;
    try {
      datos = leerFacturaXml(buffer.toString('utf8'));
    } catch (err) {
      throw new BadRequestException((err as Error).message);
    }
    return this.vistaPreviaDatos(companyId, datos, emisorId);
  }

  /** Vista previa de una factura ya leída (la usan el XML suelto y la carga en lote). Nada se guarda. */
  async vistaPreviaDatos(companyId: number, datos: FacturaXml, emisorId?: number) {
    const avisos = [...datos.avisos];
    const [prov] = await this.prisma.$queryRaw<{ id: number; razonSocial: string; diasCredito: number | null; categoriaDefecto: string }[]>`
      SELECT "id", "razonSocial", "diasCredito", "categoriaDefecto" FROM "ContabProveedor"
      WHERE "companyId" = ${companyId} AND "identificacion" = ${datos.proveedor.identificacion}`;
    let duplicado: { id: number; fechaEmision: string } | null = null;
    if (prov) {
      [duplicado = null] = await this.prisma.$queryRaw<{ id: number; fechaEmision: string }[]>`
        SELECT "id", "fechaEmision"::text AS "fechaEmision" FROM "ContabGasto"
        WHERE "companyId" = ${companyId} AND "proveedorId" = ${prov.id} AND "numero" = ${datos.numero} AND "estado" <> 'ANULADO'`;
    }
    const problemaRuc = problemaIdentificacionProveedor('RUC', datos.proveedor.identificacion);
    if (!prov && problemaRuc) avisos.push(`El RUC del proveedor en el XML no pasa la validación: ${problemaRuc}`);
    // La factura recibida debe estar a nombre de la empresa que la registra: se sugiere la empresa cuyo RUC es el del comprador.
    const empresas = await this.prisma.$queryRaw<{ id: number; nombre: string; ruc: string }[]>`
      SELECT "id", "nombre", "ruc" FROM "ContabEmisor" WHERE "companyId" = ${companyId} AND "activo" = TRUE ORDER BY "esPrincipal" DESC, "id"`;
    const delComprador = datos.compradorIdentificacion ? empresas.find((e) => e.ruc && e.ruc === datos.compradorIdentificacion) : undefined;
    const elegida = emisorId ? empresas.find((e) => e.id === Number(emisorId)) : undefined;
    const conRuc = empresas.some((e) => e.ruc);
    if (datos.compradorIdentificacion && conRuc) {
      if (!delComprador) {
        avisos.push(`Esta factura no está a nombre de ninguna de tus empresas: el comprador es ${datos.compradorRazonSocial || datos.compradorIdentificacion}.`);
      } else if (elegida && elegida.id !== delComprador.id && elegida.ruc) {
        avisos.push(`Esta factura está a nombre de ${delComprador.nombre} (RUC ${delComprador.ruc}), no de ${elegida.nombre}: elige la empresa correcta.`);
      }
    }
    if (datos.fechaEmision > diaEcuador(new Date())) avisos.push('La fecha de emisión del XML es futura: revísala.');
    const dias = datos.plazoDias ?? prov?.diasCredito ?? null;
    const sugerenciaBase = prov ? await this.sugerenciaProveedor(companyId, prov.id) : sugerirDesdeHistorial([], '', datos.proveedor.razonSocial, CATEGORIAS_GASTO);
    const sugerencia = sugerenciaBase.categoria || sugerenciaBase.motivo ? sugerenciaBase
      : { ...sugerenciaBase, motivo: prov ? 'No hay sugerencia: este proveedor aún no tiene gastos registrados.' : 'No hay sugerencia: es un proveedor nuevo y todavía no hay historial.' };
    const posiblesDuplicados = prov && !duplicado
      ? await this.posiblesDuplicados(companyId, { proveedorId: prov.id, total: datos.importeTotal, fecha: datos.fechaEmision, numero: datos.numero })
      : [];
    return {
      ...datos,
      avisos,
      proveedorExistente: prov ? { id: prov.id, razonSocial: prov.razonSocial } : null,
      categoriaSugerida: sugerencia.categoria,
      sugerencia,
      posiblesDuplicados,
      formaPagoSugerida: dias && dias > 0 ? 'CREDITO' : 'CONTADO',
      fechaVencimientoSugerida: dias && dias > 0 ? sumarDias(datos.fechaEmision, dias) : null,
      duplicado: duplicado ? { id: duplicado.id, fechaEmision: duplicado.fechaEmision } : null,
      /** Empresa cuyo RUC es el del comprador del XML (null si ninguna coincide). */
      emisorSugeridoId: delComprador?.id ?? null,
    };
  }

  // ───────────── Ayudas al registrar: sugerencia por historial y posible duplicado (2026-12-22) ─────────────

  /** Categoría (y centro de costo y sustento, si coinciden) según los últimos gastos del proveedor, con el motivo. */
  async sugerenciaProveedor(companyId: number, proveedorId: number) {
    const [prov] = await this.prisma.$queryRaw<{ categoriaDefecto: string; razonSocial: string }[]>`
      SELECT "categoriaDefecto", "razonSocial" FROM "ContabProveedor" WHERE "id" = ${proveedorId} AND "companyId" = ${companyId}`;
    if (!prov) throw new NotFoundException('No se encontró el proveedor.');
    const recientes = await this.prisma.$queryRaw<GastoHistorial[]>`
      SELECT "categoria", "centroCosto", "sustento" FROM "ContabGasto"
      WHERE "companyId" = ${companyId} AND "proveedorId" = ${proveedorId} AND "estado" <> 'ANULADO'
      ORDER BY "fechaEmision" DESC, "id" DESC LIMIT ${GASTOS_A_MIRAR}`;
    const sug = sugerirDesdeHistorial(recientes, prov.categoriaDefecto ?? '', prov.razonSocial, CATEGORIAS_GASTO);
    return sug.categoria || sug.motivo ? sug : { ...sug, motivo: 'No hay sugerencia: este proveedor aún no tiene gastos registrados.' };
  }

  /**
   * Gastos del mismo proveedor con el mismo total y una fecha a menos de 3 días, pero con otro número de comprobante:
   * pueden ser el mismo gasto registrado dos veces. Solo avisa; no bloquea (el duplicado exacto ya se bloquea aparte).
   */
  async posiblesDuplicados(companyId: number, p: { proveedorId: number; total: number; fecha: string; numero?: string; excepto?: number }) {
    if (!(p.proveedorId > 0) || !fechaValida(p.fecha) || !Number.isFinite(p.total) || p.total <= 0) return [];
    return this.prisma.$queryRaw<{ id: number; numero: string; fechaEmision: string; total: number }[]>`
      SELECT "id", "numero", "fechaEmision"::text AS "fechaEmision", "total"::float8 AS "total" FROM "ContabGasto"
      WHERE "companyId" = ${companyId} AND "proveedorId" = ${p.proveedorId} AND "estado" <> 'ANULADO'
        AND ABS("total" - ${r2(p.total)}::numeric) < 0.005
        AND "fechaEmision" BETWEEN (${p.fecha}::date - 3) AND (${p.fecha}::date + 3)
        AND "numero" <> ${p.numero ?? ''} AND "id" <> ${p.excepto ?? 0}
      ORDER BY "fechaEmision" DESC, "id" DESC LIMIT 5`;
  }

  // ───────────── Pagos (cuentas por pagar) ─────────────

  async registrarPago(companyId: number, userId: number, gastoId: number, dto: PagoGastoDto) {
    const hoy = diaEcuador(new Date());
    const fecha = texto(dto?.fecha, 10) || hoy;
    if (!fechaValida(fecha)) throw new BadRequestException('La fecha del pago no existe o está incompleta.');
    if (fecha > hoy) throw new BadRequestException('La fecha del pago no puede ser futura.');
    const monto = Number(dto?.monto);
    if (!Number.isFinite(monto) || r2(monto) <= 0 || monto > 1e10) throw new BadRequestException('El monto debe ser de al menos $0.01.');
    const medio = texto(dto?.medio, 20).toUpperCase() || 'TRANSFERENCIA';
    if (!MEDIOS_PAGO_GASTO[medio]) throw new BadRequestException('El medio de pago no es válido.');
    await this.prisma.$transaction(async (tx) => {
      const [g] = await tx.$queryRaw<{ estado: string; total: number; emision: string; emisorId: number | null }[]>`
        SELECT "estado", "total"::float8 AS "total", "fechaEmision"::text AS "emision", "emisorId"
        FROM "ContabGasto" WHERE "id" = ${gastoId} AND "companyId" = ${companyId} FOR UPDATE`;
      if (!g) throw new NotFoundException('No se encontró el gasto.');
      if (g.estado === 'ANULADO') throw new BadRequestException('No se registran pagos en un gasto anulado.');
      if (fecha < g.emision) throw new BadRequestException(`El pago no puede ser anterior al comprobante (emitido el ${diaDDMMAAAA(g.emision)}).`);
      const [{ pagado }] = await tx.$queryRaw<{ pagado: number }[]>`
        SELECT COALESCE(SUM("monto"), 0)::float8 AS "pagado" FROM "ContabPagoGasto" WHERE "gastoId" = ${gastoId}`;
      const saldo = r2(g.total - pagado);
      if (saldo <= TOLERANCIA) throw new BadRequestException('Este gasto ya está pagado por completo.');
      if (r2(monto) > saldo + TOLERANCIA) throw new BadRequestException(`El pago supera el saldo pendiente ($${saldo.toFixed(2)}).`);
      await tx.$executeRaw`
        INSERT INTO "ContabPagoGasto" ("companyId", "emisorId", "gastoId", "fecha", "monto", "medio", "referencia", "banco", "observaciones", "createdBy")
        VALUES (${companyId}, ${g.emisorId}::int, ${gastoId}, ${fecha}::date, ${r2(monto)}, ${medio}, ${texto(dto?.referencia, 200)},
          ${texto(dto?.banco, 100)}, ${texto(dto?.observaciones, 1000)}, ${userId})`;
    });
    return this.detalleGasto(companyId, gastoId);
  }

  async eliminarPago(companyId: number, pagoId: number) {
    const [p] = await this.prisma.$queryRaw<{ gastoId: number; automatico: boolean; medio: string; retencionNumero: string | null }[]>`
      SELECT x."gastoId", x."automatico", x."medio", r."numero" AS "retencionNumero"
      FROM "ContabPagoGasto" x LEFT JOIN "ContabRetencionEmitida" r ON r."id" = x."retencionId"
      WHERE x."id" = ${pagoId} AND x."companyId" = ${companyId}`;
    if (!p) throw new NotFoundException('No se encontró el pago.');
    if (p.medio === 'RETENCION') {
      throw new BadRequestException(`Este valor viene de la retención ${p.retencionNumero ?? ''}: anula la retención para quitarlo.`.replace('  ', ' '));
    }
    if (p.automatico) throw new BadRequestException('El pago de un gasto de contado se cambia editando el gasto.');
    await this.prisma.$transaction(async (tx) => {
      await liberarConciliacion(tx, companyId, 'PAGO_GASTO', Prisma.sql`SELECT ${pagoId}::int`);
      await tx.$executeRaw`DELETE FROM "ContabPagoGasto" WHERE "id" = ${pagoId} AND "companyId" = ${companyId}`;
    });
    return this.detalleGasto(companyId, p.gastoId);
  }

  /** Cuentas por pagar a hoy: documentos con saldo, resumen por proveedor y antigüedad (como la cartera de clientes). */
  async cuentasPorPagar(companyId: number, emisorIds?: number[]) {
    const hoy = diaEcuador(new Date());
    const todos = await this.listarGastos(companyId, undefined, undefined, undefined, emisorIds);
    const documentos = todos.filter((g) => g.estado !== 'ANULADO' && g.saldo > TOLERANCIA);
    const porProveedor = new Map<number, {
      proveedorId: number; proveedorNombre: string; proveedorIdentificacion: string; documentos: number;
      saldo: number; vencido: number; porVencer: number; venceProximo: string | null;
    }>();
    const tramos = { alDia: 0, d1a30: 0, d31a60: 0, d61a90: 0, mas90: 0 };
    let venceEn7 = 0;
    for (const g of documentos) {
      const a = porProveedor.get(g.proveedorId) ?? {
        proveedorId: g.proveedorId, proveedorNombre: g.proveedorNombre, proveedorIdentificacion: g.proveedorIdentificacion,
        documentos: 0, saldo: 0, vencido: 0, porVencer: 0, venceProximo: null,
      };
      a.documentos += 1;
      a.saldo += g.saldo;
      const dias = g.diasParaVencer;
      if (dias !== null && dias < 0) {
        a.vencido += g.saldo;
        const atraso = -dias;
        if (atraso <= 30) tramos.d1a30 += g.saldo; else if (atraso <= 60) tramos.d31a60 += g.saldo;
        else if (atraso <= 90) tramos.d61a90 += g.saldo; else tramos.mas90 += g.saldo;
      } else {
        a.porVencer += g.saldo;
        tramos.alDia += g.saldo;
        if (dias !== null && dias <= 7) venceEn7 += g.saldo;
        if (g.fechaVencimiento && (!a.venceProximo || g.fechaVencimiento < a.venceProximo)) a.venceProximo = g.fechaVencimiento;
      }
      porProveedor.set(g.proveedorId, a);
    }
    const proveedores = [...porProveedor.values()]
      .map((p) => ({ ...p, saldo: r2(p.saldo), vencido: r2(p.vencido), porVencer: r2(p.porVencer) }))
      .sort((x, y) => y.saldo - x.saldo);
    const total = r2(documentos.reduce((s, g) => s + g.saldo, 0));
    return {
      hoy,
      empresas: await this.empresasIncluidas(companyId, emisorIds),
      totales: {
        total, documentos: documentos.length, proveedores: proveedores.length,
        vencido: r2(tramos.d1a30 + tramos.d31a60 + tramos.d61a90 + tramos.mas90), porVencer: r2(tramos.alDia), venceEn7: r2(venceEn7),
      },
      tramos: Object.fromEntries(Object.entries(tramos).map(([k, v]) => [k, r2(v)])),
      proveedores,
      documentos,
    };
  }

  // ───────────── Reportes ─────────────

  /** Nombres de las empresas que cubre un reporte (los Excel y la pantalla dicen qué empresas incluyen). */
  async empresasIncluidas(companyId: number, emisorIds?: number[]): Promise<string[]> {
    return nombresEmisores(this.prisma, companyId, emisorIds ?? (await this.emisores.ids(companyId)));
  }

  async reporteGastos(companyId: number, desdeIn?: string, hastaIn?: string, emisorIds?: number[]) {
    const { desde, hasta } = resolverPeriodo(undefined, desdeIn, hastaIn);
    const filas = (await this.listarGastos(companyId, desde, hasta, undefined, emisorIds)).filter((g) => g.estado !== 'ANULADO');
    type Acum = { gastos: number; subtotal: number; iva: number; total: number; saldo: number };
    const nuevo = (): Acum => ({ gastos: 0, subtotal: 0, iva: 0, total: 0, saldo: 0 });
    const meses = new Map<string, Acum & { mes: string }>();
    const categorias = new Map<string, Acum & { categoria: string; etiqueta: string }>();
    const proveedores = new Map<number, Acum & { proveedorId: number; proveedorNombre: string; proveedorIdentificacion: string }>();
    const sumar = (a: Acum, g: (typeof filas)[number]) => {
      a.gastos += 1; a.subtotal += g.subtotal; a.iva += g.iva; a.total += g.total; a.saldo += g.saldo;
    };
    for (const g of filas) {
      const mes = g.fechaEmision.slice(0, 7);
      if (!meses.has(mes)) meses.set(mes, { mes, ...nuevo() });
      sumar(meses.get(mes)!, g);
      if (!categorias.has(g.categoria)) categorias.set(g.categoria, { categoria: g.categoria, etiqueta: CATEGORIAS_GASTO[g.categoria] ?? g.categoria, ...nuevo() });
      sumar(categorias.get(g.categoria)!, g);
      if (!proveedores.has(g.proveedorId)) {
        proveedores.set(g.proveedorId, { proveedorId: g.proveedorId, proveedorNombre: g.proveedorNombre, proveedorIdentificacion: g.proveedorIdentificacion, ...nuevo() });
      }
      sumar(proveedores.get(g.proveedorId)!, g);
    }
    const cierra = <T extends Acum>(a: T) => ({ ...a, subtotal: r2(a.subtotal), iva: r2(a.iva), total: r2(a.total), saldo: r2(a.saldo) });
    const totales = cierra(filas.reduce((a, g) => { sumar(a, g); return a; }, nuevo()));

    // M-054: viáticos y pasajes. Por viaje (referencia escrita al registrar el gasto) y por medio de transporte (solo pasajes).
    const delViaje = filas.filter((g) => g.categoria === 'ALIMENTACION_VIATICOS' || g.categoria === 'PASAJES');
    const viajesMapa = new Map<string, { viaje: string; gastos: number; viaticos: number; pasajes: number; total: number }>();
    const mediosMapa = new Map<string, { medio: string; etiqueta: string; gastos: number; total: number }>();
    for (const g of delViaje) {
      const clave = (g.viajeRef ?? '').trim();
      const a = viajesMapa.get(clave) ?? { viaje: clave, gastos: 0, viaticos: 0, pasajes: 0, total: 0 };
      a.gastos += 1;
      if (g.categoria === 'PASAJES') a.pasajes += g.subtotal; else a.viaticos += g.subtotal;
      a.total += g.subtotal;
      viajesMapa.set(clave, a);
      if (g.categoria === 'PASAJES') {
        const m = g.medioTransporte ?? '';
        const b = mediosMapa.get(m) ?? { medio: m, etiqueta: MEDIOS_TRANSPORTE[m] ?? 'Sin indicar', gastos: 0, total: 0 };
        b.gastos += 1;
        b.total += g.subtotal;
        mediosMapa.set(m, b);
      }
    }
    const viajes = [...viajesMapa.values()].map((a) => ({ ...a, viaticos: r2(a.viaticos), pasajes: r2(a.pasajes), total: r2(a.total) })).sort((a, b) => b.total - a.total);
    const mediosTransporte = [...mediosMapa.values()].map((b) => ({ ...b, total: r2(b.total), promedio: r2(b.total / b.gastos) })).sort((a, b) => b.total - a.total);
    const viaticosPasajes = {
      viajes, mediosTransporte,
      totalViaticos: r2(viajes.reduce((s, v) => s + v.viaticos, 0)), totalPasajes: r2(viajes.reduce((s, v) => s + v.pasajes, 0)),
      sinViaje: viajes.filter((v) => !v.viaje).reduce((s, v) => s + v.gastos, 0),
    };
    return {
      periodo: { desde, hasta },
      empresas: await this.empresasIncluidas(companyId, emisorIds),
      totales,
      meses: [...meses.values()].sort((a, b) => a.mes.localeCompare(b.mes)).map(cierra),
      categorias: [...categorias.values()].map(cierra).sort((a, b) => b.subtotal - a.subtotal),
      proveedores: [...proveedores.values()].map(cierra).sort((a, b) => b.subtotal - a.subtotal),
      viaticosPasajes,
      detalle: filas,
    };
  }

  /**
   * Resultado de gestión de un mes (NO es el estado de resultados contable): lo facturado sin IVA, menos las notas de crédito
   * sin IVA, menos los gastos sin IVA. El IVA no es ingreso ni gasto de la empresa, por eso se compara sin él.
   */
  async resultadoGestion(companyId: number, mesIn?: string, emisorIds?: number[]) {
    const mes = typeof mesIn === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(mesIn) ? mesIn : mesActualEcuador();
    const { desde, hasta } = diasDelMes(mes);
    const [fac] = await this.prisma.$queryRaw<{ facturas: number; base: number }[]>`
      SELECT COUNT(*)::int AS "facturas", COALESCE(SUM("baseImponible"), 0)::float8 AS "base"
      FROM "ContabFactura" WHERE "companyId" = ${companyId} AND "estado" = 'EMITIDA'
        AND (${emisorIds ?? null}::int[] IS NULL OR "emisorId" = ANY(${emisorIds ?? null}::int[]))
        AND "fechaEmision" BETWEEN ${desde}::date AND ${hasta}::date`.catch(() => [{ facturas: 0, base: 0 }]);
    const [nc] = await this.prisma.$queryRaw<{ base: number }[]>`
      SELECT COALESCE(SUM("baseImponible"), 0)::float8 AS "base" FROM "ContabNotaCredito"
      WHERE "companyId" = ${companyId} AND "fecha" BETWEEN ${desde}::date AND ${hasta}::date
        AND (${emisorIds ?? null}::int[] IS NULL OR "emisorId" = ANY(${emisorIds ?? null}::int[]))`.catch(() => [{ base: 0 }]);
    const rep = await this.reporteGastos(companyId, desde, hasta, emisorIds);
    const ventasNetas = r2(fac.base - nc.base);
    const gastos = rep.totales.subtotal;
    return {
      mes, desde, hasta,
      facturas: fac.facturas, facturado: r2(fac.base), notasCredito: r2(nc.base), ventasNetas,
      gastos, cantidadGastos: rep.totales.gastos, resultado: r2(ventasNetas - gastos),
      categorias: rep.categorias.map((c) => ({ categoria: c.categoria, etiqueta: c.etiqueta, subtotal: c.subtotal })),
    };
  }
}
