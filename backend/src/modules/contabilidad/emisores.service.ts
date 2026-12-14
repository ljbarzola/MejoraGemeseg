import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { join } from 'path';
import { tmpdir } from 'os';
import { PrismaService } from '../../prisma/prisma.service';
import { readStoredFile, saveStoredFile } from '../../common/utils/stored-file.util';
import { CLAVES_PILAR } from '../ventas/ventas-pilares.const';
import { empresaSugerida, pilarUnico } from './emisores.util';
import {
  asegurarEsquemaContabilidad, sqlAsignarSinEmisor, sqlSembrarPrimerEmisor, TABLAS_CON_EMISOR,
} from './emisores.schema';

/** La única empresa activa de un pilar; null si el pilar no se conoce o hay más de una (no se adivina). */
const empresaPorPilar = (emisores: { id: number; pilar: string | null; activo: boolean }[], pilar: string | null): number | null => {
  if (!pilar) return null;
  const delPilar = emisores.filter((e) => e.activo && e.pilar === pilar);
  return delPilar.length === 1 ? delPilar[0].id : null;
};

const texto = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Una empresa emisora tal como la usan los demás servicios (lo sensible, el certificado, nunca sale de aquí). */
export interface EmisorFila {
  id: number;
  companyId: number;
  nombre: string;
  pilar: string | null;
  activo: boolean;
  esPrincipal: boolean;
  orden: number;
  ambiente: number;
  razonSocial: string;
  nombreComercial: string;
  nombreCorto: string;
  ruc: string;
  dirMatriz: string;
  dirEstablecimiento: string;
  obligadoContabilidad: boolean;
  contribuyenteEspecial: string;
  contribuyenteRimpe: string;
  agenteRetencion: string;
  establecimiento: string;
  puntoEmision: string;
  siguienteSecuencial: number;
  siguienteNotaCredito: number;
  retEstablecimiento: string;
  retPuntoEmision: string;
  siguienteRetencion: number;
  diasCredito: number;
  certNombreArchivo: string | null;
  certTitular: string | null;
  certVenceEl: Date | null;
  logoKey: string | null;
}

export interface EmisorDto {
  nombre?: string;
  pilar?: string | null;
  razonSocial?: string;
  nombreComercial?: string;
  nombreCorto?: string;
  ruc?: string;
  dirMatriz?: string;
  dirEstablecimiento?: string;
  obligadoContabilidad?: boolean;
  contribuyenteEspecial?: string;
  contribuyenteRimpe?: string;
  agenteRetencion?: string;
  ambiente?: number;
  establecimiento?: string;
  puntoEmision?: string;
  siguienteSecuencial?: number;
  siguienteNotaCredito?: number;
  retEstablecimiento?: string;
  retPuntoEmision?: string;
  siguienteRetencion?: number;
  diasCredito?: number;
}

const COLUMNAS = `e."id", e."companyId", e."nombre", e."pilar", e."activo", e."esPrincipal", e."orden", e."ambiente", e."razonSocial",
  e."nombreComercial", e."nombreCorto", e."ruc", e."dirMatriz", e."dirEstablecimiento", e."obligadoContabilidad", e."contribuyenteEspecial",
  e."contribuyenteRimpe", e."agenteRetencion", e."establecimiento", e."puntoEmision", e."siguienteSecuencial",
  e."siguienteNotaCredito", e."retEstablecimiento", e."retPuntoEmision", e."siguienteRetencion", e."diasCredito",
  e."certNombreArchivo", e."certTitular", e."certVenceEl", e."logoKey"`;

/**
 * Lista de empresas emisoras de una cuenta (2026-12-14). Todas las personas con Contabilidad ven todas las empresas:
 * no hay permiso por empresa. Lo que sí se valida SIEMPRE en el servidor es que el emisor pertenezca al `companyId`
 * de la sesión (el cliente nunca decide eso).
 */
@Injectable()
export class EmisoresService implements OnModuleInit {
  private readonly logger = new Logger(EmisoresService.name);
  private readonly sembradas = new Set<number>();

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    await asegurarEsquemaContabilidad(this.prisma);
  }

  /** Si la empresa todavía no tiene ningún emisor (primer uso), se crea el principal con lo que ya hubiera. */
  async asegurarPrimero(companyId: number): Promise<void> {
    if (this.sembradas.has(companyId)) return;
    await asegurarEsquemaContabilidad(this.prisma);
    const [{ n }] = await this.prisma.$queryRaw<{ n: number }[]>`
      SELECT COUNT(*)::int AS "n" FROM "ContabEmisor" WHERE "companyId" = ${companyId}`;
    if (n === 0) {
      await this.prisma.$executeRawUnsafe(sqlSembrarPrimerEmisor(true), companyId);
      for (const t of TABLAS_CON_EMISOR) await this.prisma.$executeRawUnsafe(sqlAsignarSinEmisor(t, true), companyId);
    }
    this.sembradas.add(companyId);
  }

  // ───────────── Lectura ─────────────

  async fila(companyId: number, id: number): Promise<EmisorFila> {
    await this.asegurarPrimero(companyId);
    const [e] = await this.prisma.$queryRawUnsafe<EmisorFila[]>(
      `SELECT ${COLUMNAS} FROM "ContabEmisor" e WHERE e."companyId" = $1 AND e."id" = $2`, companyId, id);
    if (!e) throw new NotFoundException('Empresa emisora no encontrada.');
    return e;
  }

  /** Todas las empresas emisoras de la cuenta con lo que la pantalla de Configuración necesita (sin secretos). */
  async listar(companyId: number) {
    await this.asegurarPrimero(companyId);
    const filas = await this.prisma.$queryRawUnsafe<(EmisorFila & { nDocumentos: number })[]>(
      `SELECT ${COLUMNAS},
        ((SELECT COUNT(*) FROM "ContabFactura" WHERE "emisorId" = e."id") + (SELECT COUNT(*) FROM "ContabNotaCredito" WHERE "emisorId" = e."id")
         + (SELECT COUNT(*) FROM "ContabRetencionEmitida" WHERE "emisorId" = e."id") + (SELECT COUNT(*) FROM "ContabGasto" WHERE "emisorId" = e."id")
         + (SELECT COUNT(*) FROM "ContabCajaChica" WHERE "emisorId" = e."id") + (SELECT COUNT(*) FROM "ContabExtracto" WHERE "emisorId" = e."id")
         + (SELECT COUNT(*) FROM "ContabPagoCustodia" WHERE "emisorId" = e."id") + (SELECT COUNT(*) FROM "ContabAjusteCustodia" WHERE "emisorId" = e."id"))::int AS "nDocumentos"
       FROM "ContabEmisor" e WHERE e."companyId" = $1 ORDER BY e."esPrincipal" DESC, e."orden", e."id"`, companyId);
    const ahora = Date.now();
    return filas.map((e) => ({
      id: e.id, nombre: e.nombre, pilar: e.pilar, activo: e.activo, esPrincipal: e.esPrincipal,
      ambiente: e.ambiente, razonSocial: e.razonSocial, nombreComercial: e.nombreComercial, nombreCorto: e.nombreCorto || '', ruc: e.ruc,
      dirMatriz: e.dirMatriz, dirEstablecimiento: e.dirEstablecimiento, obligadoContabilidad: e.obligadoContabilidad,
      contribuyenteEspecial: e.contribuyenteEspecial, contribuyenteRimpe: e.contribuyenteRimpe, agenteRetencion: e.agenteRetencion,
      establecimiento: e.establecimiento, puntoEmision: e.puntoEmision, siguienteSecuencial: e.siguienteSecuencial,
      siguienteNotaCredito: e.siguienteNotaCredito, retEstablecimiento: e.retEstablecimiento, retPuntoEmision: e.retPuntoEmision,
      siguienteRetencion: e.siguienteRetencion, diasCredito: e.diasCredito,
      certificado: e.certNombreArchivo || e.certTitular
        ? { nombreArchivo: e.certNombreArchivo, titular: e.certTitular, venceEl: e.certVenceEl ? e.certVenceEl.toISOString() : null,
            vencido: e.certVenceEl ? e.certVenceEl.getTime() < ahora : false }
        : null,
      tieneLogo: !!e.logoKey,
      nDocumentos: e.nDocumentos,
      completa: this.faltantes(e).length === 0,
      faltan: this.faltantes(e),
    }));
  }

  /** Lo que falta para poder armar un comprobante del SRI con este emisor (vacío si está completo). */
  faltantes(e: Pick<EmisorFila, 'razonSocial' | 'ruc' | 'dirMatriz'>): string[] {
    const falta: string[] = [];
    if (!e.razonSocial) falta.push('razón social');
    if (!/^\d{13}$/.test(e.ruc)) falta.push('RUC');
    if (!e.dirMatriz) falta.push('dirección de la matriz');
    return falta;
  }

  /** Lo mínimo de cada empresa (para sugerir y filtrar sin traer contadores ni documentos). */
  async basicos(companyId: number): Promise<{ id: number; nombre: string; pilar: string | null; activo: boolean; esPrincipal: boolean }[]> {
    await this.asegurarPrimero(companyId);
    return this.prisma.$queryRaw`SELECT "id", "nombre", "pilar", "activo", "esPrincipal" FROM "ContabEmisor"
      WHERE "companyId" = ${companyId} ORDER BY "esPrincipal" DESC, "orden", "id"`;
  }

  /**
   * Empresa que se propone para cada viaje de custodia que aún no se paga ni se factura: la del pilar de los servicios que
   * el cliente tiene contratados (si todos son del mismo pilar). null = no se puede deducir («Por asignar»).
   */
  async sugeridasDeViajes(companyId: number, viajes: { id: number; clienteId?: number | null; cliente?: string | null }[]): Promise<Map<number, number | null>> {
    const resultado = new Map<number, number | null>();
    if (!viajes.length) return resultado;
    const basicos = await this.basicos(companyId);
    const contratos = await this.prisma.salesAgreement.findMany({
      where: { companyId },
      select: {
        salesClientId: true,
        salesClient: { select: { name: true, razonSocial: true } },
        services: { select: { service: { select: { pilar: true } } } },
      },
    });
    const norm = (t?: string | null) => (t ?? '').trim().toLowerCase();
    const porId = new Map<number, (string | null)[]>();
    const porNombre = new Map<string, (string | null)[]>();
    for (const c of contratos) {
      const pilares = c.services.map((x) => x.service.pilar);
      porId.set(c.salesClientId, [...(porId.get(c.salesClientId) ?? []), ...pilares]);
      for (const n of [norm(c.salesClient.name), norm(c.salesClient.razonSocial)]) {
        if (n) porNombre.set(n, [...(porNombre.get(n) ?? []), ...pilares]);
      }
    }
    for (const v of viajes) {
      const pilares = (v.clienteId ? porId.get(v.clienteId) : undefined) ?? porNombre.get(norm(v.cliente)) ?? [];
      resultado.set(v.id, pilares.length ? empresaPorPilar(basicos, pilarUnico(pilares)) : null);
    }
    return resultado;
  }

  /** Ids de todos los emisores de la cuenta (activos o no). */
  async ids(companyId: number): Promise<number[]> {
    await this.asegurarPrimero(companyId);
    const filas = await this.prisma.$queryRaw<{ id: number }[]>`SELECT "id" FROM "ContabEmisor" WHERE "companyId" = ${companyId} ORDER BY "id"`;
    return filas.map((f) => f.id);
  }

  async principal(companyId: number): Promise<EmisorFila> {
    await this.asegurarPrimero(companyId);
    const [e] = await this.prisma.$queryRawUnsafe<EmisorFila[]>(
      `SELECT ${COLUMNAS} FROM "ContabEmisor" e WHERE e."companyId" = $1 ORDER BY e."esPrincipal" DESC, e."activo" DESC, e."id" LIMIT 1`, companyId);
    return e;
  }

  /**
   * Lo marcado en el filtro «Empresas» de la pantalla (`emisores=1,2`). Vacío o ausente = todas. Solo se aceptan ids de la
   * cuenta de la sesión: lo ajeno se ignora, y si nada es válido se devuelve todo (nunca una lista vacía).
   */
  async resolver(companyId: number, crudo?: string | string[] | null): Promise<number[]> {
    const todos = await this.ids(companyId);
    const lista = (Array.isArray(crudo) ? crudo.join(',') : crudo ?? '')
      .split(',').map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0);
    if (lista.length === 0) return todos;
    const validos = todos.filter((id) => lista.includes(id));
    return validos.length ? validos : todos;
  }

  /** El emisor para CREAR un documento: obligatorio, de la cuenta y activo. */
  async exigir(companyId: number, emisorId: unknown, etiqueta = 'la empresa'): Promise<EmisorFila> {
    const id = Number(emisorId);
    if (emisorId === undefined || emisorId === null || emisorId === '' || !Number.isInteger(id) || id <= 0) {
      throw new BadRequestException(`Elige ${etiqueta}.`);
    }
    const e = await this.fila(companyId, id).catch(() => null);
    if (!e) throw new BadRequestException('La empresa elegida no existe en tu cuenta.');
    if (!e.activo) throw new BadRequestException(`La empresa «${e.nombre}» está desactivada. Elige otra o actívala en Configuración.`);
    return e;
  }

  /** Empresa sugerida para un documento nuevo: la única marcada en el filtro o la del pilar del cliente o contrato. */
  async sugerir(companyId: number, filtro: number[], pilar?: string | null): Promise<number | null> {
    return empresaSugerida(await this.listar(companyId), filtro, pilar);
  }

  // ───────────── Alta y edición ─────────────

  private normalizar(dto: EmisorDto, actual: Partial<EmisorFila>) {
    const nombre = texto(dto.nombre ?? actual.nombre, 80);
    if (!nombre) throw new BadRequestException('Escribe el nombre de la empresa (por ejemplo «Megamont»).');
    const pilar = dto.pilar === undefined ? actual.pilar ?? null : (dto.pilar || null);
    if (pilar && !CLAVES_PILAR.includes(pilar)) throw new BadRequestException('La línea de servicio no es válida.');
    const ruc = texto(dto.ruc ?? actual.ruc ?? '', 13).replace(/\D/g, '');
    if (ruc && !/^\d{13}$/.test(ruc)) throw new BadRequestException('El RUC tiene 13 dígitos.');
    if (ruc && !ruc.endsWith('001')) throw new BadRequestException('El RUC de una empresa termina en 001.');
    const ambiente = dto.ambiente === undefined ? actual.ambiente ?? 1 : Number(dto.ambiente);
    if (ambiente !== 1) throw new BadRequestException('Por ahora solo está habilitado el ambiente de pruebas. La emisión real se activa más adelante.');
    const especial = texto(dto.contribuyenteEspecial ?? actual.contribuyenteEspecial ?? '', 13);
    if (especial && !/^\d{3,13}$/.test(especial)) throw new BadRequestException('El número de contribuyente especial solo lleva dígitos.');
    const agente = texto(dto.agenteRetencion ?? actual.agenteRetencion ?? '', 8);
    if (agente && !/^\d{1,8}$/.test(agente)) throw new BadRequestException('La resolución de agente de retención solo lleva dígitos.');
    const tres = (v: unknown, def: string, etiqueta: string) => {
      const t = texto(v ?? def, 3);
      if (!/^\d{3}$/.test(t)) throw new BadRequestException(`${etiqueta} debe tener 3 dígitos.`);
      return t;
    };
    const dias = dto.diasCredito === undefined ? actual.diasCredito ?? 30 : Number(dto.diasCredito);
    if (!Number.isInteger(dias) || dias < 0 || dias > 365) throw new BadRequestException('Los días de crédito deben ser un número entero entre 0 y 365.');
    return {
      nombre, pilar, ruc, ambiente,
      razonSocial: texto(dto.razonSocial ?? actual.razonSocial ?? '', 300),
      nombreComercial: texto(dto.nombreComercial ?? actual.nombreComercial ?? '', 300),
      nombreCorto: texto(dto.nombreCorto ?? actual.nombreCorto ?? '', 20),
      dirMatriz: texto(dto.dirMatriz ?? actual.dirMatriz ?? '', 300),
      dirEstablecimiento: texto(dto.dirEstablecimiento ?? actual.dirEstablecimiento ?? '', 300),
      obligado: dto.obligadoContabilidad === undefined ? !!actual.obligadoContabilidad : !!dto.obligadoContabilidad,
      especial, agente, dias,
      rimpe: texto(dto.contribuyenteRimpe ?? actual.contribuyenteRimpe ?? '', 60),
      establecimiento: tres(dto.establecimiento, actual.establecimiento ?? '001', 'El establecimiento'),
      puntoEmision: tres(dto.puntoEmision, actual.puntoEmision ?? '900', 'El punto de emisión'),
      retEstablecimiento: tres(dto.retEstablecimiento, actual.retEstablecimiento ?? '001', 'El establecimiento de las retenciones'),
      retPuntoEmision: tres(dto.retPuntoEmision, actual.retPuntoEmision ?? '900', 'El punto de emisión de las retenciones'),
    };
  }

  private entero(v: unknown, def: number, etiqueta: string): number {
    const n = v === undefined || v === null || v === '' ? def : Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 999999999) throw new BadRequestException(`${etiqueta} no es válido.`);
    return n;
  }

  private errorUnico(err: unknown): never {
    const e = err as { code?: string; meta?: { code?: string }; message?: string };
    const dup = e?.meta?.code === '23505' || (e?.code === 'P2010' && /23505|duplicate key/.test(e?.message ?? ''));
    if (dup) {
      if (/ruc/i.test(e?.message ?? '')) throw new BadRequestException('Ese RUC ya pertenece a otra empresa de tu cuenta.');
      throw new BadRequestException('Ya existe una empresa con ese nombre.');
    }
    this.logger.error(`Empresa emisora: ${(err as Error).message}`);
    throw new BadRequestException('No se pudo guardar la empresa. Inténtalo de nuevo.');
  }

  async crear(companyId: number, userId: number, dto: EmisorDto) {
    await this.asegurarPrimero(companyId);
    const n = this.normalizar(dto ?? {}, {});
    const siguiente = this.entero(dto?.siguienteSecuencial, 1, 'El siguiente número de factura');
    const siguienteNc = this.entero(dto?.siguienteNotaCredito, 1, 'El siguiente número de nota de crédito');
    const siguienteRet = this.entero(dto?.siguienteRetencion, 1, 'El siguiente número de retención');
    try {
      const [{ id }] = await this.prisma.$queryRaw<{ id: number }[]>`
        INSERT INTO "ContabEmisor" ("companyId", "nombre", "pilar", "orden", "ambiente", "razonSocial", "nombreComercial", "nombreCorto", "ruc", "dirMatriz",
          "dirEstablecimiento", "obligadoContabilidad", "contribuyenteEspecial", "contribuyenteRimpe", "agenteRetencion", "establecimiento",
          "puntoEmision", "siguienteSecuencial", "siguienteNotaCredito", "retEstablecimiento", "retPuntoEmision", "siguienteRetencion",
          "diasCredito", "createdBy")
        VALUES (${companyId}, ${n.nombre}, ${n.pilar},
          (SELECT COALESCE(MAX("orden"), 0) + 1 FROM "ContabEmisor" WHERE "companyId" = ${companyId}),
          ${n.ambiente}, ${n.razonSocial}, ${n.nombreComercial}, ${n.nombreCorto}, ${n.ruc}, ${n.dirMatriz}, ${n.dirEstablecimiento}, ${n.obligado},
          ${n.especial}, ${n.rimpe}, ${n.agente}, ${n.establecimiento}, ${n.puntoEmision}, ${siguiente}, ${siguienteNc},
          ${n.retEstablecimiento}, ${n.retPuntoEmision}, ${siguienteRet}, ${n.dias}, ${userId})
        RETURNING "id"`;
      return (await this.listar(companyId)).find((e) => e.id === id);
    } catch (err) {
      return this.errorUnico(err);
    }
  }

  /** Último número ya emitido en cada serie del emisor: el siguiente nunca puede quedar en uno usado. */
  private async maximos(emisorId: number, e: { establecimiento: string; puntoEmision: string; retEstablecimiento: string; retPuntoEmision: string }) {
    const [f] = await this.prisma.$queryRaw<{ m: number }[]>`
      SELECT COALESCE(MAX("secuencial"), 0)::int AS "m" FROM "ContabFactura"
      WHERE "emisorId" = ${emisorId} AND "establecimiento" = ${e.establecimiento} AND "puntoEmision" = ${e.puntoEmision}`;
    const [nc] = await this.prisma.$queryRaw<{ m: number }[]>`
      SELECT COALESCE(MAX("secuencial"), 0)::int AS "m" FROM "ContabNotaCredito"
      WHERE "emisorId" = ${emisorId} AND "establecimiento" = ${e.establecimiento} AND "puntoEmision" = ${e.puntoEmision}`;
    const [r] = await this.prisma.$queryRaw<{ m: number }[]>`
      SELECT COALESCE(MAX("secuencial"), 0)::int AS "m" FROM "ContabRetencionEmitida"
      WHERE "emisorId" = ${emisorId} AND "establecimiento" = ${e.retEstablecimiento} AND "puntoEmision" = ${e.retPuntoEmision}`;
    return { factura: f.m, notaCredito: nc.m, retencion: r.m };
  }

  async actualizar(companyId: number, id: number, dto: EmisorDto) {
    const actual = await this.fila(companyId, id);
    const n = this.normalizar(dto ?? {}, actual);
    const max = await this.maximos(id, n);
    let sig = this.entero(dto?.siguienteSecuencial, actual.siguienteSecuencial, 'El siguiente número de factura');
    let sigNc = this.entero(dto?.siguienteNotaCredito, actual.siguienteNotaCredito, 'El siguiente número de nota de crédito');
    let sigRet = this.entero(dto?.siguienteRetencion, actual.siguienteRetencion, 'El siguiente número de retención');
    const control = (valor: number, maximo: number, pidio: boolean, etiqueta: string) => {
      if (valor > maximo) return valor;
      if (pidio) throw new BadRequestException(`Ya se emitió el ${etiqueta} ${maximo} en esa serie: el siguiente debe ser mayor.`);
      return maximo + 1;
    };
    sig = control(sig, max.factura, dto?.siguienteSecuencial !== undefined, 'número de factura');
    sigNc = control(sigNc, max.notaCredito, dto?.siguienteNotaCredito !== undefined, 'número de nota de crédito');
    sigRet = control(sigRet, max.retencion, dto?.siguienteRetencion !== undefined, 'número de retención');
    // Un RUC con facturas no se cambia a la ligera: el SRI las firmó con ese RUC.
    if (actual.ruc && n.ruc !== actual.ruc && actual.activo) {
      const [{ c }] = await this.prisma.$queryRaw<{ c: number }[]>`
        SELECT COUNT(*)::int AS "c" FROM "ContabFactura" WHERE "emisorId" = ${id} AND "estado" = 'EMITIDA'`;
      if (c > 0) throw new BadRequestException('Esta empresa ya tiene facturas emitidas con ese RUC: el RUC no se puede cambiar.');
    }
    try {
      await this.prisma.$executeRaw`
        UPDATE "ContabEmisor" SET "nombre" = ${n.nombre}, "pilar" = ${n.pilar}, "ambiente" = ${n.ambiente}, "razonSocial" = ${n.razonSocial},
          "nombreComercial" = ${n.nombreComercial}, "nombreCorto" = ${n.nombreCorto}, "ruc" = ${n.ruc}, "dirMatriz" = ${n.dirMatriz}, "dirEstablecimiento" = ${n.dirEstablecimiento},
          "obligadoContabilidad" = ${n.obligado}, "contribuyenteEspecial" = ${n.especial}, "contribuyenteRimpe" = ${n.rimpe},
          "agenteRetencion" = ${n.agente}, "establecimiento" = ${n.establecimiento}, "puntoEmision" = ${n.puntoEmision},
          "siguienteSecuencial" = ${sig}, "siguienteNotaCredito" = ${sigNc}, "retEstablecimiento" = ${n.retEstablecimiento},
          "retPuntoEmision" = ${n.retPuntoEmision}, "siguienteRetencion" = ${sigRet}, "diasCredito" = ${n.dias}, "updatedAt" = now()
        WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    } catch (err) {
      return this.errorUnico(err);
    }
    return (await this.listar(companyId)).find((e) => e.id === id);
  }

  /** Desactivar nunca borra: los documentos de la empresa siguen a la vista y ya no se puede elegir para crear nuevos. */
  async cambiarActivo(companyId: number, id: number, activo: boolean) {
    const e = await this.fila(companyId, id);
    if (!activo) {
      if (e.esPrincipal) {
        const otros = await this.prisma.$queryRaw<{ id: number }[]>`
          SELECT "id" FROM "ContabEmisor" WHERE "companyId" = ${companyId} AND "id" <> ${id} AND "activo" = TRUE LIMIT 1`;
        if (!otros.length) throw new BadRequestException('Tiene que quedar al menos una empresa activa.');
        // La principal pasa a ser otra empresa activa.
        await this.prisma.$transaction([
          this.prisma.$executeRaw`UPDATE "ContabEmisor" SET "esPrincipal" = FALSE WHERE "id" = ${id}`,
          this.prisma.$executeRaw`UPDATE "ContabEmisor" SET "esPrincipal" = TRUE WHERE "id" = ${otros[0].id}`,
        ]);
      } else {
        const [{ c }] = await this.prisma.$queryRaw<{ c: number }[]>`
          SELECT COUNT(*)::int AS "c" FROM "ContabEmisor" WHERE "companyId" = ${companyId} AND "activo" = TRUE`;
        if (c <= 1) throw new BadRequestException('Tiene que quedar al menos una empresa activa.');
      }
    }
    await this.prisma.$executeRaw`UPDATE "ContabEmisor" SET "activo" = ${activo}, "updatedAt" = now() WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return (await this.listar(companyId)).find((x) => x.id === id);
  }

  // ───────────── Logo ─────────────

  private rutaLogo(key: string) {
    return join(tmpdir(), 'gemeseg-stored', key);
  }

  async subirLogo(companyId: number, id: number, archivo: { buffer: Buffer; originalname?: string; mimetype?: string } | undefined) {
    await this.fila(companyId, id);
    if (!archivo?.buffer?.length) throw new BadRequestException('Elige la imagen del logo.');
    const tipo = String(archivo.mimetype ?? '').toLowerCase();
    if (!['image/png', 'image/jpeg'].includes(tipo)) throw new BadRequestException('El logo debe ser una imagen PNG o JPG.');
    const ext = tipo === 'image/png' ? 'png' : 'jpg';
    const key = `contabilidad/emisores/${companyId}/${id}/logo.${ext}`;
    await saveStoredFile(this.prisma, key, this.rutaLogo(key), archivo.buffer, tipo);
    await this.prisma.$executeRaw`UPDATE "ContabEmisor" SET "logoKey" = ${key}, "updatedAt" = now() WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return (await this.listar(companyId)).find((x) => x.id === id);
  }

  async quitarLogo(companyId: number, id: number) {
    await this.fila(companyId, id);
    await this.prisma.$executeRaw`UPDATE "ContabEmisor" SET "logoKey" = NULL, "updatedAt" = now() WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return (await this.listar(companyId)).find((x) => x.id === id);
  }

  async leerLogo(companyId: number, id: number): Promise<{ buffer: Buffer; tipo: string } | null> {
    const e = await this.fila(companyId, id);
    if (!e.logoKey) return null;
    const tipo = e.logoKey.endsWith('.png') ? 'image/png' : 'image/jpeg';
    const buffer = await readStoredFile(this.prisma, e.logoKey, this.rutaLogo(e.logoKey), tipo);
    return buffer ? { buffer, tipo } : null;
  }
}
