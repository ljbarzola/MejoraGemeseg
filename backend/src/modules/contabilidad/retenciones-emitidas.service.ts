import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { diaDDMMAAAA, diaEcuador } from '../../common/utils/viaje-fechas.util';
import { liberarConciliacion } from './conciliacion-liberar.util';
import { fechaValida, texto, TOLERANCIA } from './facturacion.service';
import { TIPOS_COMPROBANTE } from './gastos.util';
import { RETENCIONES_EMITIDAS_DDL } from './retenciones-emitidas.schema';
import {
  CODIGOS_RETENCION_POR_DEFECTO, DIAS_LEY_RETENCION, MAX_LINEAS_RETENCION, TOLERANCIA_BASE, autorizacionValida, diferenciaDias,
  etiquetaImpuesto, numeroRetencion, r2, resumenCodigos, totalesRetencion, valorLinea, type LineaCalculada,
} from './retenciones-emitidas.util';
import { asegurarEsquemaContabilidad } from './emisores.schema';
import { EmisoresService } from './emisores.service';

type Db = Prisma.TransactionClient;

export interface CodigoRetencion {
  id: number;
  impuesto: 'RENTA' | 'IVA';
  codigo: string;
  descripcion: string;
  porcentaje: number;
  activo: boolean;
  orden: number;
}

/** Serie de retenciones de UNA empresa emisora (vive en ContabEmisor y se edita en Configuración → Empresas). */
export interface SerieRetencion {
  emisorId: number;
  emisorNombre: string;
  establecimiento: string;
  puntoEmision: string;
  siguiente: number;
}

export interface RetencionResumen {
  id: number;
  numero: string;
  emisorId: number | null;
  emisorNombre: string;
  fecha: string;
  estado: 'EMITIDA' | 'ANULADA';
  gastoId: number;
  gastoNumero: string;
  proveedorId: number;
  proveedorNombre: string;
  proveedorIdentificacion: string;
  totalRenta: number;
  totalIva: number;
  total: number;
  autorizacion: string;
  codigos: string;
}

export interface EmitirRetencionDto {
  fecha?: string;
  autorizacion?: string;
  lineas?: { codigoId?: number; base?: number }[];
}

const COLUMNAS_CODIGO = Prisma.sql`"id", "impuesto", "codigo", "descripcion", "porcentaje"::float8 AS "porcentaje", "activo", "orden"`;
const ORDEN_CODIGOS = Prisma.sql`ORDER BY CASE "impuesto" WHEN 'RENTA' THEN 0 ELSE 1 END, "orden", "id"`;

const COLUMNAS_RESUMEN = Prisma.sql`r."id", r."numero", r."emisorId", COALESCE(ee."nombre", '') AS "emisorNombre", r."fecha"::text AS "fecha", r."estado", r."gastoId", g."numero" AS "gastoNumero",
  g."proveedorId", p."razonSocial" AS "proveedorNombre", p."identificacion" AS "proveedorIdentificacion",
  r."totalRenta"::float8 AS "totalRenta", r."totalIva"::float8 AS "totalIva", r."total"::float8 AS "total", r."autorizacion"`;
const DESDE_RESUMEN = Prisma.sql`"ContabRetencionEmitida" r JOIN "ContabGasto" g ON g."id" = r."gastoId"
  JOIN "ContabProveedor" p ON p."id" = g."proveedorId" LEFT JOIN "ContabEmisor" ee ON ee."id" = r."emisorId"`;

const dinero = (n: number) => n.toFixed(2);

/**
 * Etapa 2 · Retenciones emitidas a proveedores (2026-12-07). Todo por companyId; los importes se recalculan en el servidor.
 * El valor retenido se registra como un pago de medio RETENCION del gasto (descuenta lo que se le paga al proveedor).
 */
@Injectable()
export class RetencionesEmitidasService implements OnModuleInit {
  private readonly logger = new Logger(RetencionesEmitidasService.name);
  constructor(private readonly prisma: PrismaService, private readonly emisores: EmisoresService) {}

  async onModuleInit() {
    try {
      await asegurarEsquemaContabilidad(this.prisma);
    } catch (err) {
      this.logger.warn(`No se pudieron asegurar las tablas de Retenciones emitidas: ${(err as Error).message}`);
    }
  }

  private esDuplicadoBd(err: unknown) {
    const e = err as { code?: string; meta?: { code?: string }; message?: string };
    return e?.meta?.code === '23505' || (e?.code === 'P2010' && /23505|duplicate key/.test(e?.message ?? ''));
  }

  // ───────────── Configuración: códigos y serie ─────────────

  /** Siembra los códigos por defecto si la empresa no tiene ninguno (la serie de cada empresa emisora vive en ContabEmisor). */
  private async sembrar(db: Db, companyId: number) {
    const [{ n }] = await db.$queryRaw<{ n: number }[]>`SELECT COUNT(*)::int AS "n" FROM "ContabRetencionCodigo" WHERE "companyId" = ${companyId}`;
    if (n === 0) {
      let orden = 0;
      for (const c of CODIGOS_RETENCION_POR_DEFECTO) {
        orden += 1;
        await db.$executeRaw`
          INSERT INTO "ContabRetencionCodigo" ("companyId", "impuesto", "codigo", "descripcion", "porcentaje", "orden")
          VALUES (${companyId}, ${c.impuesto}, ${c.codigo}, ${c.descripcion}, ${c.porcentaje}, ${orden})
          ON CONFLICT DO NOTHING`;
      }
    }
  }

  private async leerConfig(db: Db, companyId: number) {
    await this.emisores.asegurarPrimero(companyId);
    const series = await db.$queryRaw<SerieRetencion[]>`
      SELECT "id" AS "emisorId", "nombre" AS "emisorNombre", "retEstablecimiento" AS "establecimiento", "retPuntoEmision" AS "puntoEmision",
        "siguienteRetencion" AS "siguiente"
      FROM "ContabEmisor" WHERE "companyId" = ${companyId} ORDER BY "esPrincipal" DESC, "orden", "id"`;
    const codigos = await db.$queryRaw<CodigoRetencion[]>`
      SELECT ${COLUMNAS_CODIGO} FROM "ContabRetencionCodigo" WHERE "companyId" = ${companyId} ${ORDEN_CODIGOS}`;
    return { series, codigos };
  }

  async config(companyId: number) {
    await this.sembrar(this.prisma, companyId);
    return this.leerConfig(this.prisma, companyId);
  }

  private porcentajeValido(v: unknown): number {
    const n = typeof v === 'string' ? Number(v.replace(',', '.')) : Number(v);
    if (v === '' || v === null || v === undefined || !Number.isFinite(n) || n < 0 || n > 100) {
      throw new BadRequestException('El porcentaje debe ser un número entre 0 y 100.');
    }
    return r2(n);
  }

  async crearCodigo(companyId: number, dto: { impuesto?: string; codigo?: string; descripcion?: string; porcentaje?: unknown }) {
    const impuesto = texto(dto?.impuesto, 10).toUpperCase();
    if (impuesto !== 'RENTA' && impuesto !== 'IVA') throw new BadRequestException('El impuesto es «Renta» o «IVA».');
    const codigo = texto(dto?.codigo, 10);
    if (!/^[0-9A-Za-z]{1,10}$/.test(codigo)) throw new BadRequestException('El código lleva solo letras y números (máximo 10).');
    const descripcion = texto(dto?.descripcion, 200);
    if (descripcion.length < 3) throw new BadRequestException('Escribe la descripción del código.');
    const porcentaje = this.porcentajeValido(dto?.porcentaje);
    await this.sembrar(this.prisma, companyId);
    const repetido = () => new ConflictException(`Ya existe el código ${codigo} de ${etiquetaImpuesto(impuesto)}.`);
    const [dup] = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "ContabRetencionCodigo" WHERE "companyId" = ${companyId} AND "impuesto" = ${impuesto} AND "codigo" = ${codigo}`;
    if (dup) throw repetido();
    try {
      const [c] = await this.prisma.$queryRaw<CodigoRetencion[]>`
        INSERT INTO "ContabRetencionCodigo" ("companyId", "impuesto", "codigo", "descripcion", "porcentaje", "orden")
        VALUES (${companyId}, ${impuesto}, ${codigo}, ${descripcion}, ${porcentaje},
          (SELECT COALESCE(MAX("orden"), 0) + 1 FROM "ContabRetencionCodigo" WHERE "companyId" = ${companyId}))
        RETURNING ${COLUMNAS_CODIGO}`;
      return c;
    } catch (err) {
      if (this.esDuplicadoBd(err)) throw repetido();
      throw err;
    }
  }

  async actualizarCodigo(companyId: number, id: number, dto: { descripcion?: string; porcentaje?: unknown; activo?: unknown }) {
    const [actual] = await this.prisma.$queryRaw<CodigoRetencion[]>`
      SELECT ${COLUMNAS_CODIGO} FROM "ContabRetencionCodigo" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (!actual) throw new NotFoundException('No se encontró el código.');
    let descripcion = actual.descripcion;
    let porcentaje = actual.porcentaje;
    let activo = actual.activo;
    if (dto?.descripcion !== undefined) {
      descripcion = texto(dto.descripcion, 200);
      if (descripcion.length < 3) throw new BadRequestException('Escribe la descripción del código.');
    }
    if (dto?.porcentaje !== undefined) porcentaje = this.porcentajeValido(dto.porcentaje);
    if (dto?.activo !== undefined) activo = !!dto.activo;
    const [c] = await this.prisma.$queryRaw<CodigoRetencion[]>`
      UPDATE "ContabRetencionCodigo" SET "descripcion" = ${descripcion}, "porcentaje" = ${porcentaje}, "activo" = ${activo}, "updatedAt" = NOW()
      WHERE "id" = ${id} AND "companyId" = ${companyId}
      RETURNING ${COLUMNAS_CODIGO}`;
    return c;
  }

  // ───────────── Consultas ─────────────

  private async conCodigos(db: Db, filas: Omit<RetencionResumen, 'codigos'>[]): Promise<RetencionResumen[]> {
    if (filas.length === 0) return [];
    const lineas = await db.$queryRaw<{ retencionId: number; impuesto: string; codigo: string; porcentaje: number }[]>`
      SELECT "retencionId", "impuesto", "codigo", "porcentaje"::float8 AS "porcentaje"
      FROM "ContabRetencionEmitidaLinea" WHERE "retencionId" IN (${Prisma.join(filas.map((f) => f.id))}) ORDER BY "orden", "id"`;
    const porRet = new Map<number, typeof lineas>();
    for (const l of lineas) porRet.set(l.retencionId, [...(porRet.get(l.retencionId) ?? []), l]);
    return filas.map((f) => ({ ...f, codigos: resumenCodigos(porRet.get(f.id) ?? []) }));
  }

  async listar(companyId: number, desdeIn?: string, hastaIn?: string, emisorIds?: number[]): Promise<RetencionResumen[]> {
    const anio = diaEcuador(new Date()).slice(0, 4);
    const desde = desdeIn || `${anio}-01-01`;
    const hasta = hastaIn || `${anio}-12-31`;
    if (!fechaValida(desde)) throw new BadRequestException('La fecha «desde» no es válida.');
    if (!fechaValida(hasta)) throw new BadRequestException('La fecha «hasta» no es válida.');
    const filas = await this.prisma.$queryRaw<Omit<RetencionResumen, 'codigos'>[]>`
      SELECT ${COLUMNAS_RESUMEN} FROM ${DESDE_RESUMEN}
      WHERE r."companyId" = ${companyId} AND r."fecha" >= ${desde}::date AND r."fecha" <= ${hasta}::date
        AND (${emisorIds ?? null}::int[] IS NULL OR r."emisorId" = ANY(${emisorIds ?? null}::int[]))
      ORDER BY r."fecha" DESC, r."id" DESC`;
    return this.conCodigos(this.prisma, filas);
  }

  async detalle(companyId: number, id: number, db: Db = this.prisma) {
    const [fila] = await db.$queryRaw<(Omit<RetencionResumen, 'codigos'> & {
      anuladoMotivo: string | null; gastoFechaEmision: string; gastoTipo: string; gastoSubtotal: number; gastoIva: number; gastoTotal: number;
    })[]>`
      SELECT ${COLUMNAS_RESUMEN}, r."anuladoMotivo", g."fechaEmision"::text AS "gastoFechaEmision", g."tipoComprobante" AS "gastoTipo",
        g."subtotal"::float8 AS "gastoSubtotal", g."iva"::float8 AS "gastoIva", g."total"::float8 AS "gastoTotal"
      FROM ${DESDE_RESUMEN} WHERE r."id" = ${id} AND r."companyId" = ${companyId}`;
    if (!fila) throw new NotFoundException('No se encontró la retención.');
    const lineas = await db.$queryRaw<{ impuesto: string; codigo: string; descripcion: string; base: number; porcentaje: number; valor: number }[]>`
      SELECT "impuesto", "codigo", "descripcion", "base"::float8 AS "base", "porcentaje"::float8 AS "porcentaje", "valor"::float8 AS "valor"
      FROM "ContabRetencionEmitidaLinea" WHERE "retencionId" = ${id} ORDER BY "orden", "id"`;
    const { anuladoMotivo, gastoFechaEmision, gastoTipo, gastoSubtotal, gastoIva, gastoTotal, ...resumen } = fila;
    return {
      ...resumen,
      codigos: resumenCodigos(lineas),
      lineas,
      anuladoMotivo,
      gasto: { fechaEmision: gastoFechaEmision, tipoComprobante: gastoTipo, subtotal: gastoSubtotal, iva: gastoIva, total: gastoTotal },
      ejercicioFiscal: `${fila.fecha.slice(5, 7)}/${fila.fecha.slice(0, 4)}`,
    };
  }

  /** Datos del emisor para el PDF: los de la EMPRESA que emitió la retención (razón social, RUC, matriz y logo). */
  async datosEmisor(companyId: number, emisorId?: number | null) {
    const e = await this.emisores.fila(companyId, emisorId ?? (await this.emisores.principal(companyId)).id);
    const empresa = await this.prisma.company.findFirst({ where: { id: companyId }, select: { name: true } });
    return {
      razonSocial: e.razonSocial || e.nombre || empresa?.name || 'Empresa',
      ruc: e.ruc || '',
      direccion: e.dirMatriz || '',
    };
  }

  // ───────────── Propuesta y emisión ─────────────

  private async cargarGasto(db: Db, companyId: number, gastoId: number, bloquear = false) {
    const filas = await db.$queryRaw<{
      id: number; numero: string; fechaEmision: string; proveedorId: number; proveedorNombre: string; proveedorIdentificacion: string;
      tipoComprobante: string; subtotal: number; iva: number; total: number; formaPago: string; estado: string; emisorId: number | null;
    }[]>`
      SELECT g."id", g."numero", g."fechaEmision"::text AS "fechaEmision", g."proveedorId", p."razonSocial" AS "proveedorNombre",
        p."identificacion" AS "proveedorIdentificacion", g."tipoComprobante", g."subtotal"::float8 AS "subtotal", g."iva"::float8 AS "iva",
        g."total"::float8 AS "total", g."formaPago", g."estado", g."emisorId"
      FROM "ContabGasto" g JOIN "ContabProveedor" p ON p."id" = g."proveedorId"
      WHERE g."id" = ${gastoId} AND g."companyId" = ${companyId} ${bloquear ? Prisma.sql`FOR UPDATE OF g` : Prisma.empty}`;
    if (!filas[0]) throw new NotFoundException('No se encontró el gasto.');
    return filas[0];
  }

  private async retencionVigente(db: Db, companyId: number, gastoId: number): Promise<RetencionResumen | null> {
    const filas = await db.$queryRaw<Omit<RetencionResumen, 'codigos'>[]>`
      SELECT ${COLUMNAS_RESUMEN} FROM ${DESDE_RESUMEN}
      WHERE r."companyId" = ${companyId} AND r."gastoId" = ${gastoId} AND r."estado" = 'EMITIDA'`;
    return (await this.conCodigos(db, filas))[0] ?? null;
  }

  /** Lo que se le debe al proveedor sin contar la retención: total menos pagos que no son automáticos ni de retención (contado = total). */
  private async saldoSinRetencion(db: Db, gastoId: number, total: number, formaPago: string): Promise<number> {
    if (formaPago === 'CONTADO') return r2(total);
    const [{ pagado }] = await db.$queryRaw<{ pagado: number }[]>`
      SELECT COALESCE(SUM("monto"), 0)::float8 AS "pagado" FROM "ContabPagoGasto" WHERE "gastoId" = ${gastoId} AND "medio" <> 'RETENCION'`;
    return r2(total - pagado);
  }

  async propuesta(companyId: number, gastoId: number) {
    const config = await this.config(companyId);
    const g = await this.cargarGasto(this.prisma, companyId, gastoId);
    // La numeración es la de la empresa del gasto: la retención de un gasto es de SU empresa.
    const serie = config.series.find((x) => x.emisorId === g.emisorId) ?? config.series[0];
    const vigente = await this.retencionVigente(this.prisma, companyId, gastoId);
    const saldo = await this.saldoSinRetencion(this.prisma, gastoId, g.total, g.formaPago);
    let motivo: string | null = null;
    if (g.estado === 'ANULADO') motivo = 'Este gasto está anulado.';
    else if (g.tipoComprobante === '99') motivo = 'Un cargo del banco no lleva retención (no tiene comprobante).';
    else if (vigente) motivo = `Este gasto ya tiene la retención ${vigente.numero}.`;
    else if (g.formaPago !== 'CONTADO' && saldo <= TOLERANCIA) motivo = 'Este gasto ya está pagado por completo: no queda nada de lo que descontar.';
    const siguienteNumero = numeroRetencion(serie.establecimiento, serie.puntoEmision, serie.siguiente);
    return {
      gasto: {
        id: g.id, numero: g.numero, fechaEmision: g.fechaEmision, proveedorNombre: g.proveedorNombre,
        proveedorIdentificacion: g.proveedorIdentificacion, tipoComprobante: g.tipoComprobante,
        subtotal: g.subtotal, iva: g.iva, total: g.total, saldo,
      },
      baseRenta: g.subtotal,
      baseIva: g.iva,
      codigos: config.codigos.filter((c) => c.activo),
      emisorId: g.emisorId,
      emisorNombre: serie.emisorNombre,
      serie,
      siguienteNumero,
      retencionVigente: vigente,
      puedeRetener: motivo === null,
      motivo,
    };
  }

  async emitir(companyId: number, userId: number, gastoId: number, dto: EmitirRetencionDto) {
    const hoy = diaEcuador(new Date());
    const fecha = texto(dto?.fecha, 10) || hoy;
    if (!fechaValida(fecha)) throw new BadRequestException('La fecha de la retención no existe o está incompleta.');
    if (fecha > hoy) throw new BadRequestException('La fecha de la retención no puede ser futura.');
    const autorizacion = autorizacionValida(dto?.autorizacion);
    if (autorizacion === null) throw new BadRequestException('La autorización del SRI tiene 10, 37 o 49 dígitos, solo números.');
    const entrada = Array.isArray(dto?.lineas) ? dto.lineas : [];
    if (entrada.length === 0) throw new BadRequestException('Agrega al menos una línea de retención.');
    if (entrada.length > MAX_LINEAS_RETENCION) throw new BadRequestException(`Una retención lleva como máximo ${MAX_LINEAS_RETENCION} líneas.`);
    const pedidas = entrada.map((l) => {
      const codigoId = Number(l?.codigoId);
      const base = Number(l?.base);
      if (!Number.isInteger(codigoId) || codigoId <= 0) throw new BadRequestException('Elige el código de cada línea.');
      if (!Number.isFinite(base) || r2(base) <= 0 || base > 1e9) throw new BadRequestException('La base de cada línea debe ser mayor que $0.');
      return { codigoId, base: r2(base) };
    });
    if (new Set(pedidas.map((p) => p.codigoId)).size !== pedidas.length) {
      throw new BadRequestException('No repitas el mismo código en dos líneas: junta sus bases en una sola.');
    }

    try {
      const { id, avisos } = await this.prisma.$transaction(async (tx) => {
        const g = await this.cargarGasto(tx, companyId, gastoId, true);
        if (g.estado === 'ANULADO') throw new BadRequestException('Este gasto está anulado: no se le puede emitir una retención.');
        if (g.tipoComprobante === '99') throw new BadRequestException('Un cargo del banco no lleva retención (no tiene comprobante).');
        const vigente = await this.retencionVigente(tx, companyId, gastoId);
        if (vigente) throw new BadRequestException(`Este gasto ya tiene la retención ${vigente.numero}. Anúlala si quieres emitir otra.`);
        if (fecha < g.fechaEmision) throw new BadRequestException(`La retención no puede ser anterior al comprobante (emitido el ${diaDDMMAAAA(g.fechaEmision)}).`);

        const codigos = await tx.$queryRaw<CodigoRetencion[]>`
          SELECT ${COLUMNAS_CODIGO} FROM "ContabRetencionCodigo"
          WHERE "companyId" = ${companyId} AND "id" IN (${Prisma.join(pedidas.map((p) => p.codigoId))})`;
        const lineas: LineaCalculada[] = pedidas.map((p) => {
          const c = codigos.find((x) => x.id === p.codigoId);
          if (!c) throw new BadRequestException('Uno de los códigos elegidos no existe.');
          if (!c.activo) throw new BadRequestException(`El código ${c.codigo} de ${etiquetaImpuesto(c.impuesto)} está desactivado.`);
          return {
            impuesto: c.impuesto, codigo: c.codigo, descripcion: c.descripcion, base: p.base, porcentaje: c.porcentaje,
            valor: valorLinea(p.base, c.porcentaje),
          };
        });
        const baseRenta = r2(lineas.filter((l) => l.impuesto === 'RENTA').reduce((s, l) => s + l.base, 0));
        const baseIva = r2(lineas.filter((l) => l.impuesto === 'IVA').reduce((s, l) => s + l.base, 0));
        if (baseRenta > g.subtotal + TOLERANCIA_BASE) {
          throw new BadRequestException(`La base de renta ($${dinero(baseRenta)}) supera el subtotal del gasto ($${dinero(g.subtotal)}).`);
        }
        if (baseIva > g.iva + TOLERANCIA_BASE) {
          throw new BadRequestException(`La base de IVA ($${dinero(baseIva)}) supera el IVA del gasto ($${dinero(g.iva)}).`);
        }
        const tot = totalesRetencion(lineas);
        if (tot.total <= 0) throw new BadRequestException('La retención da $0: elige códigos con un porcentaje mayor que cero.');

        // Descuento en cuentas por pagar.
        let pagoAuto: { id: number } | undefined;
        if (g.formaPago === 'CONTADO') {
          [pagoAuto] = await tx.$queryRaw<{ id: number }[]>`
            SELECT "id" FROM "ContabPagoGasto" WHERE "gastoId" = ${gastoId} AND "companyId" = ${companyId} AND "automatico" LIMIT 1`;
        } else {
          const [{ pagado }] = await tx.$queryRaw<{ pagado: number }[]>`
            SELECT COALESCE(SUM("monto"), 0)::float8 AS "pagado" FROM "ContabPagoGasto" WHERE "gastoId" = ${gastoId}`;
          const saldo = r2(g.total - pagado);
          if (tot.total > saldo + TOLERANCIA) {
            throw new BadRequestException(`La retención ($${dinero(tot.total)}) supera lo que aún se le debe al proveedor ($${dinero(Math.max(saldo, 0))}). Deshaz un pago primero.`);
          }
        }

        // Numeración: la fila de la EMPRESA del gasto se bloquea hasta terminar (cada empresa tiene su serie y su RUC).
        const emisorId = g.emisorId ?? (await this.emisores.principal(companyId)).id;
        const [serie] = await tx.$queryRaw<{ establecimiento: string; puntoEmision: string; siguiente: number }[]>`
          SELECT "retEstablecimiento" AS "establecimiento", "retPuntoEmision" AS "puntoEmision", "siguienteRetencion" AS "siguiente"
          FROM "ContabEmisor" WHERE "id" = ${emisorId} AND "companyId" = ${companyId} FOR UPDATE`;
        if (!serie) throw new BadRequestException('No se encontró la empresa del gasto.');
        // El número nunca baja de lo ya emitido en esa serie y esa empresa.
        const [{ max }] = await tx.$queryRaw<{ max: number }[]>`
          SELECT COALESCE(MAX("secuencial"), 0)::int AS "max" FROM "ContabRetencionEmitida"
          WHERE "emisorId" = ${emisorId} AND "establecimiento" = ${serie.establecimiento} AND "puntoEmision" = ${serie.puntoEmision}`;
        const secuencial = Math.max(serie.siguiente, max + 1);
        if (secuencial > 999999999) throw new BadRequestException('Se agotó la numeración de las retenciones de esta empresa.');
        const numero = numeroRetencion(serie.establecimiento, serie.puntoEmision, secuencial);
        const [ret] = await tx.$queryRaw<{ id: number }[]>`
          INSERT INTO "ContabRetencionEmitida" ("companyId", "emisorId", "gastoId", "proveedorId", "establecimiento", "puntoEmision", "secuencial", "numero",
            "fecha", "autorizacion", "totalRenta", "totalIva", "total", "createdBy")
          VALUES (${companyId}, ${emisorId}, ${gastoId}, ${g.proveedorId}, ${serie.establecimiento}, ${serie.puntoEmision}, ${secuencial}, ${numero},
            ${fecha}::date, ${autorizacion}, ${tot.totalRenta}, ${tot.totalIva}, ${tot.total}, ${userId})
          RETURNING "id"`;
        await tx.$executeRaw`
          UPDATE "ContabEmisor" SET "siguienteRetencion" = ${secuencial + 1}, "updatedAt" = NOW() WHERE "id" = ${emisorId} AND "companyId" = ${companyId}`;
        let orden = 0;
        for (const l of lineas) {
          orden += 1;
          await tx.$executeRaw`
            INSERT INTO "ContabRetencionEmitidaLinea" ("retencionId", "impuesto", "codigo", "descripcion", "base", "porcentaje", "valor", "orden")
            VALUES (${ret.id}, ${l.impuesto}, ${l.codigo}, ${l.descripcion}, ${l.base}, ${l.porcentaje}, ${l.valor}, ${orden})`;
        }

        if (g.formaPago === 'CONTADO' && pagoAuto) {
          const nuevo = r2(g.total - tot.total);
          if (nuevo <= TOLERANCIA) await tx.$executeRaw`DELETE FROM "ContabPagoGasto" WHERE "id" = ${pagoAuto.id}`;
          else await tx.$executeRaw`UPDATE "ContabPagoGasto" SET "monto" = ${nuevo} WHERE "id" = ${pagoAuto.id}`;
        }
        await tx.$executeRaw`
          INSERT INTO "ContabPagoGasto" ("companyId", "emisorId", "gastoId", "fecha", "monto", "medio", "referencia", "automatico", "retencionId", "createdBy")
          VALUES (${companyId}, ${emisorId}, ${gastoId}, ${fecha}::date, ${tot.total}, 'RETENCION', ${`Retención ${numero}`}, FALSE, ${ret.id}, ${userId})`;

        const avisos: string[] = [];
        if (diferenciaDias(g.fechaEmision, fecha) > DIAS_LEY_RETENCION) {
          avisos.push(`La ley pide emitirla dentro de ${DIAS_LEY_RETENCION} días de recibido el comprobante.`);
        }
        return { id: ret.id, avisos };
      });
      return { ...(await this.detalle(companyId, id)), avisos };
    } catch (err) {
      if (this.esDuplicadoBd(err)) {
        throw new ConflictException('No se pudo numerar la retención o el gasto ya la tiene. Revisa la numeración de la empresa en Configuración e inténtalo de nuevo.');
      }
      throw err;
    }
  }

  // ───────────── Anular y corregir ─────────────

  async anular(companyId: number, id: number, motivo?: string) {
    const m = texto(motivo, 300);
    if (m.length < 3) throw new BadRequestException('Escribe el motivo de la anulación.');
    await this.prisma.$transaction(async (tx) => {
      const [r] = await tx.$queryRaw<{ estado: string; gastoId: number; numero: string }[]>`
        SELECT "estado", "gastoId", "numero" FROM "ContabRetencionEmitida" WHERE "id" = ${id} AND "companyId" = ${companyId} FOR UPDATE`;
      if (!r) throw new NotFoundException('No se encontró la retención.');
      if (r.estado === 'ANULADA') throw new BadRequestException('Esta retención ya está anulada.');
      const g = await this.cargarGasto(tx, companyId, r.gastoId, true);
      await liberarConciliacion(tx, companyId, 'PAGO_GASTO', Prisma.sql`SELECT "id" FROM "ContabPagoGasto" WHERE "retencionId" = ${id} AND "companyId" = ${companyId}`);
      await tx.$executeRaw`DELETE FROM "ContabPagoGasto" WHERE "retencionId" = ${id} AND "companyId" = ${companyId}`;
      if (g.formaPago === 'CONTADO') {
        // Vuelve el pago automático por el total (menos otras retenciones, que no debería haber).
        const [{ otras }] = await tx.$queryRaw<{ otras: number }[]>`
          SELECT COALESCE(SUM("monto"), 0)::float8 AS "otras" FROM "ContabPagoGasto" WHERE "gastoId" = ${g.id} AND "medio" = 'RETENCION'`;
        const monto = r2(g.total - otras);
        const [auto] = await tx.$queryRaw<{ id: number }[]>`
          SELECT "id" FROM "ContabPagoGasto" WHERE "gastoId" = ${g.id} AND "companyId" = ${companyId} AND "automatico" LIMIT 1`;
        if (monto > TOLERANCIA) {
          if (auto) await tx.$executeRaw`UPDATE "ContabPagoGasto" SET "monto" = ${monto} WHERE "id" = ${auto.id}`;
          else {
            await tx.$executeRaw`
              INSERT INTO "ContabPagoGasto" ("companyId", "emisorId", "gastoId", "fecha", "monto", "medio", "referencia", "automatico")
              VALUES (${companyId}, ${g.emisorId}::int, ${g.id}, ${g.fechaEmision}::date, ${monto}, 'TRANSFERENCIA', ${`Restituido al anular la retención ${r.numero}`}, TRUE)`;
          }
        }
      }
      await tx.$executeRaw`
        UPDATE "ContabRetencionEmitida" SET "estado" = 'ANULADA', "anuladoMotivo" = ${m}, "anuladoAt" = NOW(), "updatedAt" = NOW()
        WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    });
    return this.detalle(companyId, id);
  }

  async actualizarAutorizacion(companyId: number, id: number, dto: { autorizacion?: unknown }) {
    const aut = autorizacionValida(dto?.autorizacion);
    if (aut === null) throw new BadRequestException('La autorización del SRI tiene 10, 37 o 49 dígitos, solo números.');
    const [r] = await this.prisma.$queryRaw<{ estado: string }[]>`
      SELECT "estado" FROM "ContabRetencionEmitida" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (!r) throw new NotFoundException('No se encontró la retención.');
    if (r.estado !== 'EMITIDA') throw new BadRequestException('Una retención anulada no se puede modificar.');
    await this.prisma.$executeRaw`
      UPDATE "ContabRetencionEmitida" SET "autorizacion" = ${aut}, "updatedAt" = NOW() WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return this.detalle(companyId, id);
  }

  /** Nombre legible del tipo de comprobante (para el PDF). */
  nombreTipoComprobante(codigo: string): string {
    return TIPOS_COMPROBANTE[codigo] ?? codigo;
  }
}
