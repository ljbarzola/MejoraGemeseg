import { BadRequestException, ConflictException, HttpException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as path from 'path';
import { PrismaService } from '../../prisma/prisma.service';
import { deleteStoredFile, readStoredFile, saveStoredFile } from '../../common/utils/stored-file.util';
import { diaDDMMAAAA, diaEcuador } from '../../common/utils/viaje-fechas.util';
import { r2 } from '../ventas/cotizador-precios.util';
import { fechaValida, texto } from './facturacion.service';
import { CAJA_CHICA_DDL } from './caja-chica.schema';
import { GastosService } from './gastos.service';
import { CATEGORIAS_GASTO, MEDIOS_PAGO_GASTO, SUSTENTOS, TIPOS_COMPROBANTE, TIPOS_CON_AUTORIZACION, TIPOS_CON_SERIE, normalizarNumero } from './gastos.util';
import { ADJUNTO_MAX, ADJUNTO_TIPOS, dinero, saldoCaja, totalesMovimiento } from './caja-chica.util';
import { asegurarEsquemaContabilidad } from './emisores.schema';
import { EmisoresService } from './emisores.service';

type Db = Prisma.TransactionClient;

export interface CajaDto {
  nombre?: string;
  responsableUserId?: number;
  montoFondo?: number;
  fechaApertura?: string;
  /** Empresa de la caja (obligatoria al crear; no se cambia después). */
  emisorId?: number;
}

export interface MovimientoDto {
  fecha?: string;
  descripcion?: string;
  categoria?: string;
  conComprobante?: boolean;
  proveedorId?: number;
  tipoComprobante?: string;
  numero?: string;
  autorizacion?: string;
  sustento?: string;
  subtotal15?: number;
  subtotal0?: number;
  montoSinComprobante?: number;
}

export interface IngresoDto {
  fecha?: string;
  concepto?: string;
  monto?: number;
}

export interface ReposicionDto {
  fecha?: string;
  medio?: string;
  referencia?: string;
}

type Archivo = { buffer: Buffer; mimetype: string; originalname: string; size: number };

interface CajaBase { id: number; emisorId: number | null; estado: string; montoFondo: number; fechaApertura: string; nombre: string }

const UPLOADS = path.resolve(process.cwd(), 'uploads');

const COLUMNAS_CAJA = Prisma.sql`c."id", c."nombre", c."emisorId", COALESCE(e."nombre", '') AS "emisorNombre", c."responsableUserId", c."responsableNombre", COALESCE((SELECT u."documentNumber" FROM "User" u WHERE u."id" = c."responsableUserId"), '') AS "responsableCedula", c."montoFondo"::float8 AS "montoFondo",
  c."estado", c."fechaApertura"::text AS "fechaApertura",
  COALESCE((SELECT SUM(m."total") FROM "ContabCajaChicaMovimiento" m WHERE m."cajaId" = c."id" AND m."estado" = 'PENDIENTE'), 0)::float8 AS "gastado",
  COALESCE((SELECT SUM(i."monto") FROM "ContabCajaChicaIngreso" i WHERE i."cajaId" = c."id" AND i."estado" = 'ACTIVO'), 0)::float8 AS "ingresos",
  (SELECT COUNT(*) FROM "ContabCajaChicaMovimiento" m WHERE m."cajaId" = c."id" AND m."estado" = 'PENDIENTE')::int AS "pendientes",
  (SELECT MAX(r."fecha")::text FROM "ContabCajaChicaReposicion" r WHERE r."cajaId" = c."id") AS "ultimaReposicion",
  (SELECT COUNT(*) FROM "ContabCajaChicaReposicion" r WHERE r."cajaId" = c."id")::int AS "reposiciones"`;

const COLUMNAS_MOV = Prisma.sql`m."id", m."fecha"::text AS "fecha", m."descripcion", m."categoria", m."conComprobante", m."proveedorId",
  p."razonSocial" AS "proveedorNombre", p."identificacion" AS "proveedorIdentificacion", m."tipoComprobante", m."numero", m."autorizacion",
  m."sustento", m."subtotal15"::float8 AS "subtotal15", m."subtotal0"::float8 AS "subtotal0", m."iva"::float8 AS "iva", m."total"::float8 AS "total",
  m."adjuntoNombre", m."adjuntoTipo", m."estado", m."reposicionId", r."numero" AS "reposicionNumero", m."gastoId", m."anuladoMotivo"`;

const DESDE_MOV = Prisma.sql`FROM "ContabCajaChicaMovimiento" m
  LEFT JOIN "ContabProveedor" p ON p."id" = m."proveedorId"
  LEFT JOIN "ContabCajaChicaReposicion" r ON r."id" = m."reposicionId"`;

/**
 * Etapa 2 · Caja chica (2026-12-07): fondo fijo por responsable, gastos menores con su comprobante y reposición que convierte
 * los gastos menores con comprobante en gastos de contado (origen CAJA_CHICA). Todo por companyId; el servidor recalcula el dinero.
 */
@Injectable()
export class CajaChicaService implements OnModuleInit {
  private readonly logger = new Logger(CajaChicaService.name);
  constructor(private readonly prisma: PrismaService, private readonly gastos: GastosService, private readonly emisores: EmisoresService) {}

  async onModuleInit() {
    try {
      await asegurarEsquemaContabilidad(this.prisma);
    } catch (err) {
      this.logger.warn(`No se pudieron asegurar las tablas de Caja chica: ${(err as Error).message}`);
    }
  }

  // ───────────── Utilidades ─────────────

  private esDuplicadoBd(err: unknown) {
    const e = err as { code?: string; meta?: { code?: string }; message?: string };
    return e?.meta?.code === '23505' || (e?.code === 'P2010' && /23505|duplicate key/.test(e?.message ?? ''));
  }

  private numero(v: unknown, mensaje: string, max = 1e9): number {
    const n = v === undefined || v === null || v === '' ? NaN : Number(v);
    if (!Number.isFinite(n) || n < 0 || n > max) throw new BadRequestException(mensaje);
    return r2(n);
  }

  private async responsable(companyId: number, userId: unknown) {
    const id = Number(userId);
    if (!Number.isInteger(id) || id <= 0) throw new BadRequestException('Elige el responsable de la caja.');
    const u = await this.prisma.user.findFirst({ where: { id, companyId, isActive: true }, select: { id: true, fullName: true } });
    if (!u) throw new BadRequestException('El responsable elegido no existe o está inactivo.');
    return u;
  }

  /** Bloquea la fila de la caja dentro de la transacción (evita que dos gastos a la vez pasen el saldo). */
  private async bloquearCaja(tx: Db, companyId: number, cajaId: number): Promise<CajaBase & { gastado: number; ingresos: number }> {
    const [c] = await tx.$queryRaw<CajaBase[]>`
      SELECT "id", "emisorId", "estado", "montoFondo"::float8 AS "montoFondo", "fechaApertura"::text AS "fechaApertura", "nombre"
      FROM "ContabCajaChica" WHERE "id" = ${cajaId} AND "companyId" = ${companyId} FOR UPDATE`;
    if (!c) throw new NotFoundException('No se encontró la caja chica.');
    const [{ gastado }] = await tx.$queryRaw<{ gastado: number }[]>`
      SELECT COALESCE(SUM("total"), 0)::float8 AS "gastado" FROM "ContabCajaChicaMovimiento" WHERE "cajaId" = ${cajaId} AND "estado" = 'PENDIENTE'`;
    const [{ ingresos }] = await tx.$queryRaw<{ ingresos: number }[]>`
      SELECT COALESCE(SUM("monto"), 0)::float8 AS "ingresos" FROM "ContabCajaChicaIngreso" WHERE "cajaId" = ${cajaId} AND "estado" = 'ACTIVO'`;
    return { ...c, gastado: r2(gastado), ingresos: r2(ingresos) };
  }

  // ───────────── Cajas ─────────────

  async responsables(companyId: number) {
    const us = await this.prisma.user.findMany({
      where: { companyId, isActive: true }, select: { id: true, fullName: true, documentNumber: true }, orderBy: { fullName: 'asc' },
    });
    return us.map((u) => ({ id: u.id, nombre: u.fullName, cedula: u.documentNumber ?? '' }));
  }

  private conSaldo<T extends { montoFondo: number; gastado: number; ingresos: number }>(c: T) {
    return { ...c, gastado: r2(c.gastado), ingresos: r2(c.ingresos), saldo: saldoCaja(c.montoFondo, c.gastado, c.ingresos) };
  }

  async listar(companyId: number, emisorIds?: number[]) {
    const filas = await this.prisma.$queryRaw<{ montoFondo: number; gastado: number; ingresos: number }[]>`
      SELECT ${COLUMNAS_CAJA} FROM "ContabCajaChica" c LEFT JOIN "ContabEmisor" e ON e."id" = c."emisorId"
      WHERE c."companyId" = ${companyId} AND (${emisorIds ?? null}::int[] IS NULL OR c."emisorId" = ANY(${emisorIds ?? null}::int[]))
      ORDER BY (c."estado" = 'ABIERTA') DESC, c."nombre"`;
    return filas.map((c) => this.conSaldo(c));
  }

  private async cajaCompleta(companyId: number, id: number, db: Db = this.prisma) {
    const [c] = await db.$queryRaw<{ montoFondo: number; gastado: number; ingresos: number }[]>`
      SELECT ${COLUMNAS_CAJA} FROM "ContabCajaChica" c LEFT JOIN "ContabEmisor" e ON e."id" = c."emisorId" WHERE c."id" = ${id} AND c."companyId" = ${companyId}`;
    if (!c) throw new NotFoundException('No se encontró la caja chica.');
    return this.conSaldo(c);
  }

  async detalle(companyId: number, id: number) {
    const caja = await this.cajaCompleta(companyId, id);
    const movimientos = await this.prisma.$queryRaw<unknown[]>`
      SELECT ${COLUMNAS_MOV} ${DESDE_MOV} WHERE m."cajaId" = ${id} AND m."companyId" = ${companyId}
      ORDER BY m."fecha" DESC, m."id" DESC`;
    const reposicionesLista = await this.prisma.$queryRaw<unknown[]>`
      SELECT r."id", r."numero", r."fecha"::text AS "fecha", r."total"::float8 AS "total",
        r."totalConComprobante"::float8 AS "totalConComprobante", r."totalSinComprobante"::float8 AS "totalSinComprobante",
        r."medio", r."referencia",
        (SELECT COUNT(*) FROM "ContabCajaChicaMovimiento" m WHERE m."reposicionId" = r."id")::int AS "movimientos",
        (SELECT COUNT(*) FROM "ContabCajaChicaMovimiento" m WHERE m."reposicionId" = r."id" AND m."gastoId" IS NOT NULL)::int AS "gastosCreados"
      FROM "ContabCajaChicaReposicion" r WHERE r."cajaId" = ${id} AND r."companyId" = ${companyId}
      ORDER BY r."numero" DESC`;
    const ingresos = await this.prisma.$queryRaw<unknown[]>`
      SELECT i."id", i."fecha"::text AS "fecha", i."concepto", i."monto"::float8 AS "monto", i."estado", i."anuladoMotivo"
      FROM "ContabCajaChicaIngreso" i WHERE i."cajaId" = ${id} AND i."companyId" = ${companyId}
      ORDER BY i."fecha" DESC, i."id" DESC`;
    return { ...caja, movimientos, reposicionesLista, ingresosLista: ingresos };
  }

  async crear(companyId: number, userId: number, dto: CajaDto) {
    // La empresa es obligatoria y se valida contra la cuenta de la sesión.
    const emisor = await this.emisores.exigir(companyId, dto?.emisorId);
    const nombre = texto(dto.nombre, 120);
    if (nombre.length < 2) throw new BadRequestException('Escribe el nombre de la caja (ejemplo: Caja chica Oficina Quito).');
    const resp = await this.responsable(companyId, dto.responsableUserId);
    const monto = this.numero(dto.montoFondo, 'El fondo debe ser un valor mayor que $0.');
    if (monto <= 0) throw new BadRequestException('El fondo debe ser un valor mayor que $0.');
    const fecha = texto(dto.fechaApertura, 10) || diaEcuador(new Date());
    if (!fechaValida(fecha)) throw new BadRequestException('La fecha de apertura no existe o está incompleta.');
    if (fecha > diaEcuador(new Date())) throw new BadRequestException('La fecha de apertura no puede ser futura.');
    if (fecha < '2015-01-01') throw new BadRequestException('La fecha de apertura es demasiado antigua: revisa el año.');
    try {
      const [c] = await this.prisma.$queryRaw<{ id: number }[]>`
        INSERT INTO "ContabCajaChica" ("companyId", "emisorId", "nombre", "responsableUserId", "responsableNombre", "montoFondo", "fechaApertura", "createdBy")
        VALUES (${companyId}, ${emisor.id}, ${nombre}, ${resp.id}, ${resp.fullName}, ${monto}, ${fecha}::date, ${userId}) RETURNING "id"`;
      return this.cajaCompleta(companyId, c.id);
    } catch (err) {
      if (this.esDuplicadoBd(err)) throw new ConflictException('Ya existe una caja con ese nombre en esa empresa.');
      throw err;
    }
  }

  async actualizar(companyId: number, id: number, dto: CajaDto) {
    try {
      await this.prisma.$transaction(async (tx) => {
        const c = await this.bloquearCaja(tx, companyId, id);
        if (c.estado !== 'ABIERTA') throw new BadRequestException('Una caja cerrada no se puede modificar.');
        if (dto.emisorId !== undefined && dto.emisorId !== null && Number(dto.emisorId) !== c.emisorId) {
          throw new BadRequestException('La empresa de una caja no se puede cambiar. Cierra esta caja y abre otra con la empresa correcta.');
        }
        const sets: Prisma.Sql[] = [];
        if (dto.nombre !== undefined) {
          const nombre = texto(dto.nombre, 120);
          if (nombre.length < 2) throw new BadRequestException('Escribe el nombre de la caja.');
          sets.push(Prisma.sql`"nombre" = ${nombre}`);
        }
        if (dto.responsableUserId !== undefined) {
          const r = await this.responsable(companyId, dto.responsableUserId);
          sets.push(Prisma.sql`"responsableUserId" = ${r.id}`, Prisma.sql`"responsableNombre" = ${r.fullName}`);
        }
        if (dto.montoFondo !== undefined) {
          const monto = this.numero(dto.montoFondo, 'El fondo debe ser un valor mayor que $0.');
          if (monto <= 0) throw new BadRequestException('El fondo debe ser un valor mayor que $0.');
          if (monto < c.gastado) throw new BadRequestException(`El fondo no puede ser menor a lo ya gastado sin reponer (${dinero(c.gastado)}). Repón primero.`);
          sets.push(Prisma.sql`"montoFondo" = ${monto}`);
        }
        if (!sets.length) return;
        await tx.$executeRaw`UPDATE "ContabCajaChica" SET ${Prisma.join(sets, ', ')}, "updatedAt" = NOW() WHERE "id" = ${id} AND "companyId" = ${companyId}`;
      });
    } catch (err) {
      if (this.esDuplicadoBd(err)) throw new ConflictException('Ya existe una caja con ese nombre.');
      throw err;
    }
    return this.cajaCompleta(companyId, id);
  }

  async cerrar(companyId: number, id: number) {
    await this.prisma.$transaction(async (tx) => {
      const c = await this.bloquearCaja(tx, companyId, id);
      if (c.estado !== 'ABIERTA') throw new BadRequestException('Esta caja ya está cerrada.');
      const [{ n }] = await tx.$queryRaw<{ n: number }[]>`
        SELECT COUNT(*)::int AS "n" FROM "ContabCajaChicaMovimiento" WHERE "cajaId" = ${id} AND "estado" = 'PENDIENTE'`;
      if (n > 0) throw new BadRequestException(`La caja tiene ${n} ${n === 1 ? 'gasto sin reponer' : 'gastos sin reponer'} (${dinero(c.gastado)}). Repón el fondo antes de cerrarla.`);
      await tx.$executeRaw`UPDATE "ContabCajaChica" SET "estado" = 'CERRADA', "cerradaAt" = NOW(), "updatedAt" = NOW() WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    });
    return this.cajaCompleta(companyId, id);
  }

  // ───────────── Movimientos (gastos menores) ─────────────

  private async movimiento(companyId: number, id: number, db: Db = this.prisma) {
    const [m] = await db.$queryRaw<{ id: number }[]>`
      SELECT ${COLUMNAS_MOV} ${DESDE_MOV} WHERE m."id" = ${id} AND m."companyId" = ${companyId}`;
    if (!m) throw new NotFoundException('No se encontró el gasto menor.');
    return m;
  }

  async crearMovimiento(companyId: number, userId: number, cajaId: number, dto: MovimientoDto) {
    const hoy = diaEcuador(new Date());
    const id = await this.prisma.$transaction(async (tx) => {
      const caja = await this.bloquearCaja(tx, companyId, cajaId);
      if (caja.estado !== 'ABIERTA') throw new BadRequestException('Esta caja está cerrada: no admite gastos.');

      const fecha = texto(dto.fecha, 10);
      if (!fechaValida(fecha)) throw new BadRequestException('La fecha del gasto no existe o está incompleta.');
      if (fecha > hoy) throw new BadRequestException('La fecha del gasto no puede ser futura.');
      if (fecha < caja.fechaApertura) throw new BadRequestException(`El gasto no puede ser anterior a la apertura de la caja (${diaDDMMAAAA(caja.fechaApertura)}).`);
      const descripcion = texto(dto.descripcion, 500);
      if (descripcion.length < 3) throw new BadRequestException('Describe en qué se gastó (ejemplo: Compra de resmas de papel).');
      const categoria = texto(dto.categoria, 40) || 'OTROS';
      if (!CATEGORIAS_GASTO[categoria]) throw new BadRequestException('La categoría elegida no es válida.');

      const conComprobante = dto.conComprobante !== false && (dto.conComprobante as unknown) !== 'false';
      let proveedorId: number | null = null;
      let tipo = '';
      let numero = '';
      let autorizacion = '';
      let sustento = '02';
      let subtotal15 = 0;
      let subtotal0 = 0;
      let iva = 0;
      let total: number;

      if (conComprobante) {
        const pid = Number(dto.proveedorId);
        if (!Number.isInteger(pid) || pid <= 0) throw new BadRequestException('Elige el proveedor del comprobante.');
        const [prov] = await tx.$queryRaw<{ id: number }[]>`SELECT "id" FROM "ContabProveedor" WHERE "id" = ${pid} AND "companyId" = ${companyId}`;
        if (!prov) throw new BadRequestException('El proveedor elegido no existe.');
        proveedorId = pid;
        tipo = texto(dto.tipoComprobante, 4) || '01';
        if (!TIPOS_COMPROBANTE[tipo]) throw new BadRequestException('El tipo de comprobante no es válido.');
        const num = normalizarNumero(tipo, texto(dto.numero, 60));
        if (!num) {
          throw new BadRequestException(TIPOS_CON_SERIE.includes(tipo)
            ? 'El número del comprobante va como 001-001-000123 (establecimiento, punto de emisión y secuencial).'
            : 'Escribe el número del comprobante.');
        }
        numero = num;
        autorizacion = texto(dto.autorizacion, 60).replace(/\s/g, '');
        if (autorizacion && !/^(\d{10}|\d{37}|\d{49})$/.test(autorizacion)) {
          throw new BadRequestException('La autorización del SRI tiene 10 dígitos (comprobante impreso) o 49 (electrónico), solo números.');
        }
        if (!autorizacion && TIPOS_CON_AUTORIZACION.includes(tipo)) throw new BadRequestException('Escribe el número de autorización del SRI.');
        subtotal15 = dto.subtotal15 === undefined || dto.subtotal15 === null || (dto.subtotal15 as unknown) === '' ? 0 : this.numero(dto.subtotal15, 'Los subtotales deben ser números de $0 o más.');
        subtotal0 = dto.subtotal0 === undefined || dto.subtotal0 === null || (dto.subtotal0 as unknown) === '' ? 0 : this.numero(dto.subtotal0, 'Los subtotales deben ser números de $0 o más.');
        const t = totalesMovimiento(subtotal15, subtotal0);
        iva = t.iva;
        total = t.total;
        sustento = texto(dto.sustento, 4) || (iva > 0 ? '01' : '02');
        if (!SUSTENTOS[sustento]) throw new BadRequestException('El sustento tributario no es válido.');
        if (subtotal15 + subtotal0 <= 0) throw new BadRequestException('Escribe al menos una base mayor que cero.');
        // Duplicados: contra los gastos ya registrados y contra otros gastos menores pendientes.
        const [dupGasto] = await tx.$queryRaw<{ fechaEmision: string }[]>`
          SELECT "fechaEmision"::text AS "fechaEmision" FROM "ContabGasto"
          WHERE "companyId" = ${companyId} AND "proveedorId" = ${pid} AND "numero" = ${numero} AND "estado" <> 'ANULADO'`;
        if (dupGasto) throw new ConflictException(`Ese comprobante ya está registrado: ${numero} de este proveedor, del ${diaDDMMAAAA(dupGasto.fechaEmision)}.`);
        const [dupMov] = await tx.$queryRaw<{ fecha: string }[]>`
          SELECT "fecha"::text AS "fecha" FROM "ContabCajaChicaMovimiento"
          WHERE "companyId" = ${companyId} AND "proveedorId" = ${pid} AND "numero" = ${numero} AND "conComprobante" AND "estado" = 'PENDIENTE'`;
        if (dupMov) throw new ConflictException(`Ese comprobante ya está en un gasto menor pendiente: ${numero} de este proveedor, del ${diaDDMMAAAA(dupMov.fecha)}.`);
      } else {
        total = this.numero(dto.montoSinComprobante, 'Escribe el monto del gasto (mayor que $0).');
        if (total <= 0) throw new BadRequestException('Escribe el monto del gasto (mayor que $0).');
      }

      const saldo = saldoCaja(caja.montoFondo, caja.gastado, caja.ingresos);
      if (total > saldo + 0.004) {
        throw new BadRequestException(`Este gasto (${dinero(total)}) supera lo que queda en la caja (${dinero(saldo)}). Repón el fondo primero.`);
      }
      const [m] = await tx.$queryRaw<{ id: number }[]>`
        INSERT INTO "ContabCajaChicaMovimiento" ("companyId", "emisorId", "cajaId", "fecha", "descripcion", "categoria", "conComprobante", "proveedorId",
          "tipoComprobante", "numero", "autorizacion", "sustento", "subtotal15", "subtotal0", "iva", "total", "createdBy")
        VALUES (${companyId}, ${caja.emisorId}::int, ${cajaId}, ${fecha}::date, ${descripcion}, ${categoria}, ${conComprobante}, ${proveedorId}::int,
          ${tipo}, ${numero}, ${autorizacion}, ${sustento}, ${subtotal15}, ${subtotal0}, ${iva}, ${total}, ${userId}) RETURNING "id"`;
      return m.id;
    });
    return this.movimiento(companyId, id);
  }

  async anularMovimiento(companyId: number, movId: number, motivo?: string) {
    const m = texto(motivo, 300);
    if (m.length < 3) throw new BadRequestException('Escribe el motivo de la anulación.');
    await this.prisma.$transaction(async (tx) => {
      const [mov] = await tx.$queryRaw<{ cajaId: number; estado: string }[]>`
        SELECT "cajaId", "estado" FROM "ContabCajaChicaMovimiento" WHERE "id" = ${movId} AND "companyId" = ${companyId}`;
      if (!mov) throw new NotFoundException('No se encontró el gasto menor.');
      await this.bloquearCaja(tx, companyId, mov.cajaId);
      const [vivo] = await tx.$queryRaw<{ estado: string }[]>`SELECT "estado" FROM "ContabCajaChicaMovimiento" WHERE "id" = ${movId} FOR UPDATE`;
      if (vivo.estado === 'ANULADO') throw new BadRequestException('Este gasto menor ya está anulado.');
      if (vivo.estado !== 'PENDIENTE') throw new BadRequestException('Este gasto menor ya fue repuesto: anula el gasto desde Gastos, no desde la caja.');
      await tx.$executeRaw`
        UPDATE "ContabCajaChicaMovimiento" SET "estado" = 'ANULADO', "anuladoMotivo" = ${m}, "updatedAt" = NOW() WHERE "id" = ${movId} AND "companyId" = ${companyId}`;
    });
    return this.movimiento(companyId, movId);
  }

  // ───────────── Ingresos (M-053) ─────────────

  /** Registra dinero que entra a la caja fuera de la reposición (devolución, aporte, reintegro). Suma al saldo. */
  async crearIngreso(companyId: number, userId: number, cajaId: number, dto: IngresoDto) {
    const hoy = diaEcuador(new Date());
    const fecha = texto(dto?.fecha, 10) || hoy;
    if (!fechaValida(fecha)) throw new BadRequestException('La fecha del ingreso no existe o está incompleta.');
    if (fecha > hoy) throw new BadRequestException('La fecha del ingreso no puede ser futura.');
    const concepto = texto(dto?.concepto, 200);
    if (concepto.length < 3) throw new BadRequestException('Escribe de dónde viene el ingreso (mínimo 3 letras).');
    const monto = this.numero(dto?.monto, 'El monto del ingreso debe ser mayor que cero.', 1e8);
    if (monto < 0.01) throw new BadRequestException('El monto del ingreso debe ser de al menos $0.01.');
    const id = await this.prisma.$transaction(async (tx) => {
      const caja = await this.bloquearCaja(tx, companyId, cajaId);
      if (caja.estado !== 'ABIERTA') throw new BadRequestException('Esta caja está cerrada.');
      if (fecha < caja.fechaApertura) throw new BadRequestException(`El ingreso no puede ser anterior a la apertura de la caja (${diaDDMMAAAA(caja.fechaApertura)}).`);
      const [r] = await tx.$queryRaw<{ id: number }[]>`
        INSERT INTO "ContabCajaChicaIngreso" ("companyId", "cajaId", "fecha", "concepto", "monto", "createdBy")
        VALUES (${companyId}, ${cajaId}, ${fecha}::date, ${concepto}, ${monto}, ${userId}) RETURNING "id"`;
      return r.id;
    });
    return { id, caja: await this.cajaCompleta(companyId, cajaId) };
  }

  async anularIngreso(companyId: number, ingresoId: number, motivo?: string) {
    const m = texto(motivo, 300);
    if (m.length < 3) throw new BadRequestException('Escribe el motivo de la anulación.');
    const cajaId = await this.prisma.$transaction(async (tx) => {
      const [ing] = await tx.$queryRaw<{ cajaId: number }[]>`
        SELECT "cajaId" FROM "ContabCajaChicaIngreso" WHERE "id" = ${ingresoId} AND "companyId" = ${companyId}`;
      if (!ing) throw new NotFoundException('No se encontró el ingreso.');
      const caja = await this.bloquearCaja(tx, companyId, ing.cajaId);
      const [vivo] = await tx.$queryRaw<{ estado: string; monto: number }[]>`SELECT "estado", "monto"::float8 AS "monto" FROM "ContabCajaChicaIngreso" WHERE "id" = ${ingresoId} FOR UPDATE`;
      if (vivo.estado === 'ANULADO') throw new BadRequestException('Este ingreso ya está anulado.');
      // Anular un ingreso baja el saldo: no puede dejar la caja en negativo.
      if (saldoCaja(caja.montoFondo, caja.gastado, caja.ingresos) - vivo.monto < -0.004) {
        throw new BadRequestException('No se puede anular: el saldo de la caja quedaría en negativo. Repón primero los gastos pendientes.');
      }
      await tx.$executeRaw`UPDATE "ContabCajaChicaIngreso" SET "estado" = 'ANULADO', "anuladoMotivo" = ${m} WHERE "id" = ${ingresoId}`;
      return ing.cajaId;
    });
    return this.cajaCompleta(companyId, cajaId);
  }

  // ───────────── Reposición ─────────────

  async reponer(companyId: number, userId: number, cajaId: number, dto: ReposicionDto) {
    const hoy = diaEcuador(new Date());
    const fecha = texto(dto.fecha, 10) || hoy;
    if (!fechaValida(fecha)) throw new BadRequestException('La fecha de la reposición no existe o está incompleta.');
    if (fecha > hoy) throw new BadRequestException('La fecha de la reposición no puede ser futura.');
    const medio = texto(dto.medio, 20).toUpperCase() || 'TRANSFERENCIA';
    if (!MEDIOS_PAGO_GASTO[medio]) throw new BadRequestException('El medio de la reposición no es válido.');
    const referencia = texto(dto.referencia, 200);

    const copias: { movId: number; gastoId: number }[] = [];
    const reposicionId = await this.prisma.$transaction(async (tx) => {
      const caja = await this.bloquearCaja(tx, companyId, cajaId);
      if (caja.estado !== 'ABIERTA') throw new BadRequestException('Esta caja está cerrada.');
      if (fecha < caja.fechaApertura) throw new BadRequestException(`La reposición no puede ser anterior a la apertura de la caja (${diaDDMMAAAA(caja.fechaApertura)}).`);
      const movs = await tx.$queryRaw<{
        id: number; fecha: string; descripcion: string; categoria: string; conComprobante: boolean; proveedorId: number | null;
        tipoComprobante: string; numero: string; autorizacion: string; sustento: string; subtotal15: number; subtotal0: number; iva: number; total: number;
        adjuntoKey: string | null;
      }[]>`
        SELECT "id", "fecha"::text AS "fecha", "descripcion", "categoria", "conComprobante", "proveedorId", "tipoComprobante", "numero",
          "autorizacion", "sustento", "subtotal15"::float8 AS "subtotal15", "subtotal0"::float8 AS "subtotal0", "iva"::float8 AS "iva",
          "total"::float8 AS "total", "adjuntoKey"
        FROM "ContabCajaChicaMovimiento" WHERE "cajaId" = ${cajaId} AND "estado" = 'PENDIENTE' ORDER BY "fecha", "id"`;
      if (!movs.length) throw new BadRequestException('No hay gastos menores pendientes por reponer.');

      // Los gastos que nacen de la reposición son de la empresa de la caja.
      const emisorGastos = caja.emisorId ?? (await this.emisores.principal(companyId)).id;
      const [{ numero }] = await tx.$queryRaw<{ numero: number }[]>`
        SELECT COALESCE(MAX("numero"), 0)::int + 1 AS "numero" FROM "ContabCajaChicaReposicion" WHERE "cajaId" = ${cajaId}`;
      const total = r2(movs.reduce((s, m) => s + m.total, 0));
      const conComp = r2(movs.filter((m) => m.conComprobante).reduce((s, m) => s + m.total, 0));
      const [rep] = await tx.$queryRaw<{ id: number }[]>`
        INSERT INTO "ContabCajaChicaReposicion" ("companyId", "emisorId", "cajaId", "numero", "fecha", "total", "totalConComprobante", "totalSinComprobante", "medio", "referencia", "createdBy")
        VALUES (${companyId}, ${caja.emisorId}::int, ${cajaId}, ${numero}, ${fecha}::date, ${total}, ${conComp}, ${r2(total - conComp)}, ${medio}, ${referencia}, ${userId}) RETURNING "id"`;

      for (const m of movs) {
        let gastoId: number | null = null;
        if (m.conComprobante) {
          try {
            gastoId = await this.gastos.crearGastoEnTx(tx, companyId, userId, {
              proveedorId: m.proveedorId ?? undefined, tipoComprobante: m.tipoComprobante, numero: m.numero, autorizacion: m.autorizacion,
              fechaEmision: m.fecha, sustento: m.sustento, categoria: m.categoria, centroCosto: '', descripcion: m.descripcion,
              subtotal15: m.subtotal15, subtotal0: m.subtotal0, iva: m.iva,
              medioPago: 'EFECTIVO', fechaPago: fecha > m.fecha ? fecha : m.fecha,
              referenciaPago: `Caja chica ${caja.nombre} · reposición N.º ${numero}`,
            }, emisorGastos);
          } catch (err) {
            const [, mes, dia] = m.fecha.split('-');
            const cuando = `${dia}/${mes}`;
            if (err instanceof HttpException && err.getStatus() < 500) {
              throw new BadRequestException(`El gasto menor del ${cuando} "${m.descripcion}": ${err.message}`);
            }
            if (this.esDuplicadoBd(err)) throw new BadRequestException(`El gasto menor del ${cuando} "${m.descripcion}": ese comprobante de este proveedor ya está registrado.`);
            throw err;
          }
          if (m.adjuntoKey) copias.push({ movId: m.id, gastoId });
        }
        await tx.$executeRaw`
          UPDATE "ContabCajaChicaMovimiento" SET "estado" = 'REPUESTO', "reposicionId" = ${rep.id}, "gastoId" = ${gastoId}::int, "updatedAt" = NOW()
          WHERE "id" = ${m.id}`;
      }
      return rep.id;
    }, { timeout: 60000, maxWait: 10000 });

    // Fuera de la transacción: el comprobante adjunto del gasto menor se copia al gasto creado (si falla, solo se registra).
    for (const c of copias) await this.copiarAdjuntoAGasto(companyId, c.movId, c.gastoId);

    const [r] = await this.prisma.$queryRaw<unknown[]>`
      SELECT r."id", r."numero", r."fecha"::text AS "fecha", r."total"::float8 AS "total", r."totalConComprobante"::float8 AS "totalConComprobante",
        r."totalSinComprobante"::float8 AS "totalSinComprobante", r."medio", r."referencia",
        (SELECT COUNT(*) FROM "ContabCajaChicaMovimiento" m WHERE m."reposicionId" = r."id")::int AS "movimientos",
        (SELECT COUNT(*) FROM "ContabCajaChicaMovimiento" m WHERE m."reposicionId" = r."id" AND m."gastoId" IS NOT NULL)::int AS "gastosCreados"
      FROM "ContabCajaChicaReposicion" r WHERE r."id" = ${reposicionId}`;
    return r;
  }

  // ───────────── Adjunto (StoredFile) ─────────────

  private claveAdjunto(companyId: number, movId: number, ext: string) {
    return `contabilidad/caja-chica/${companyId}/${movId}.${ext}`;
  }

  private async copiarAdjuntoAGasto(companyId: number, movId: number, gastoId: number) {
    try {
      const a = await this.leerAdjunto(companyId, movId);
      await this.gastos.guardarAdjunto(companyId, gastoId, { buffer: a.buffer, mimetype: a.tipo, originalname: a.nombre, size: a.buffer.length });
    } catch (err) {
      this.logger.warn(`No se pudo copiar el comprobante del gasto menor ${movId} al gasto ${gastoId}: ${(err as Error).message}`);
    }
  }

  async guardarAdjunto(companyId: number, movId: number, archivo?: Archivo) {
    if (!archivo?.buffer?.length) throw new BadRequestException('Elige el archivo a adjuntar.');
    if (archivo.size > ADJUNTO_MAX) throw new BadRequestException('El archivo pesa más de 5 MB.');
    const ext = ADJUNTO_TIPOS[archivo.mimetype];
    if (!ext) throw new BadRequestException('Solo se adjuntan PDF o imágenes JPG y PNG.');
    const m = (await this.movimiento(companyId, movId)) as unknown as { estado: string; adjuntoNombre: string | null; adjuntoTipo: string | null; gastoId: number | null };
    if (m.estado === 'ANULADO') throw new BadRequestException('Un gasto menor anulado no admite archivos.');
    if (m.adjuntoNombre && m.adjuntoTipo) {
      const viejo = this.claveAdjunto(companyId, movId, ADJUNTO_TIPOS[m.adjuntoTipo] ?? 'bin');
      await deleteStoredFile(this.prisma, viejo, path.join(UPLOADS, viejo)).catch(() => undefined);
    }
    const key = this.claveAdjunto(companyId, movId, ext);
    await saveStoredFile(this.prisma, key, path.join(UPLOADS, key), archivo.buffer, archivo.mimetype);
    const nombre = (archivo.originalname || `comprobante.${ext}`).replace(/[^\w.\- ()áéíóúñÁÉÍÓÚÑ]/g, '_').slice(0, 150);
    await this.prisma.$executeRaw`
      UPDATE "ContabCajaChicaMovimiento" SET "adjuntoKey" = ${key}, "adjuntoNombre" = ${nombre}, "adjuntoTipo" = ${archivo.mimetype}, "updatedAt" = NOW()
      WHERE "id" = ${movId} AND "companyId" = ${companyId}`;
    if (m.gastoId) await this.copiarAdjuntoAGasto(companyId, movId, m.gastoId);
    return this.movimiento(companyId, movId);
  }

  async leerAdjunto(companyId: number, movId: number) {
    const [m] = await this.prisma.$queryRaw<{ adjuntoKey: string | null; adjuntoNombre: string | null; adjuntoTipo: string | null }[]>`
      SELECT "adjuntoKey", "adjuntoNombre", "adjuntoTipo" FROM "ContabCajaChicaMovimiento" WHERE "id" = ${movId} AND "companyId" = ${companyId}`;
    if (!m?.adjuntoKey) throw new NotFoundException('Este gasto menor no tiene archivo adjunto.');
    const buffer = await readStoredFile(this.prisma, m.adjuntoKey, path.join(UPLOADS, m.adjuntoKey), m.adjuntoTipo ?? 'application/octet-stream');
    if (!buffer) throw new NotFoundException('No se encontró el archivo adjunto.');
    return { buffer, nombre: m.adjuntoNombre ?? 'comprobante', tipo: m.adjuntoTipo ?? 'application/octet-stream' };
  }

  async quitarAdjunto(companyId: number, movId: number) {
    const [m] = await this.prisma.$queryRaw<{ adjuntoKey: string | null; estado: string }[]>`
      SELECT "adjuntoKey", "estado" FROM "ContabCajaChicaMovimiento" WHERE "id" = ${movId} AND "companyId" = ${companyId}`;
    if (!m) throw new NotFoundException('No se encontró el gasto menor.');
    if (m.estado === 'REPUESTO') throw new BadRequestException('Este gasto menor ya fue repuesto: el comprobante ya es parte del gasto.');
    if (m.adjuntoKey) await deleteStoredFile(this.prisma, m.adjuntoKey, path.join(UPLOADS, m.adjuntoKey));
    await this.prisma.$executeRaw`
      UPDATE "ContabCajaChicaMovimiento" SET "adjuntoKey" = NULL, "adjuntoNombre" = NULL, "adjuntoTipo" = NULL, "updatedAt" = NOW()
      WHERE "id" = ${movId} AND "companyId" = ${companyId}`;
    return this.movimiento(companyId, movId);
  }
}
