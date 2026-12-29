import {
  BadRequestException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { hoyEcuador } from '../bitacora/bitacora-fecha.util';
import { nombreOriginalLimpio, tipoRealDeArchivo } from '../custodias/custodias-procedimientos.util';
import { DriveService } from '../personal/services/drive.service';
import { DRIVE_FOLDER_TYPE_ENTREGAS, NOMBRE_CARPETA_EMPRESA, nombreCarpeta } from '../contratacion-publica/entidades/entidad-folder.util';
import { PROVINCIAS_EC } from '../ventas/ubicacion.util';
import type { ActualizarDocumentoDto, CrearDocumentoDto, TipoDocumentoDto } from './dto/documentos.dto';
import {
  type AlcanceDocumento,
  type EstadoDocumento,
  SUBCARPETA_ARMAS,
  SUBCARPETA_GENERAL,
  TIPOS_INICIALES,
  claveTexto,
  codigoDeTipo,
  permisosDeProvincia,
  diasAvisoATexto,
  diasHasta,
  estadoDeDocumento,
  leerDiasAviso,
  nombreDeDocumento,
  renovarDesde,
  sumarMeses,
} from './documentos.util';
import { idsSoloHistoricas } from '../contratacion-publica/entidades/entidad-historica.util';

export interface ActorDocumentos {
  userId: number;
  companyId: number;
  nombre: string;
}

export interface ArchivoSubido {
  buffer: Buffer;
  originalname?: string;
}

export interface ArchivoDescargable {
  buffer: Buffer;
  mime: string;
  nombre: string;
}

/** Peso máximo del archivo que se muestra desde Drive (el mismo de las entregas). */
const TAMANO_MAXIMO_VISTA = 15 * 1024 * 1024;

/** Lo que Drive responde cuando este equipo no tiene credenciales: se traduce a un mensaje corto. */
const MENSAJE_SIN_DRIVE = 'Google Drive no está conectado en este equipo. Pega un enlace al documento o escribe una nota.';

interface FilaTipo {
  id: number;
  codigo: string;
  nombre: string;
  alcance: string;
  vence: boolean;
  vigenciaMeses: number | null;
  diasRenovar: number;
  diasAviso: string;
  exigeArchivo: boolean;
  enlaceVerificar: string | null;
  esencial: boolean;
  desdePuestos: number | null;
  cubreATipoId: number | null;
  descripcion: string | null;
  activo: boolean;
  enUso?: number;
}

export interface FilaDocumento {
  id: number;
  tipoId: number;
  nombre: string | null;
  alcance: string;
  provincia: string | null;
  entidadId: number | null;
  entidadNombre: string | null;
  armaId: number | null;
  armaSerie: string | null;
  numero: string | null;
  emisor: string | null;
  emitidoEl: string | null;
  venceEl: string | null;
  responsableId: number | null;
  responsableNombre: string | null;
  notas: string | null;
  archivado: boolean;
  creadoPorNombre: string | null;
  createdAt: Date;
  updatedAt: Date;
  tipoCodigo: string;
  tipoNombre: string;
  vence: boolean;
  vigenciaMeses: number | null;
  diasRenovar: number;
  diasAviso: string;
  exigeArchivo: boolean;
  enlaceVerificar: string | null;
  versionId: number | null;
  archivoNombre: string | null;
  driveFileId: string | null;
  enlace: string | null;
  versionNota: string | null;
  subidoAt: Date | null;
  versiones: number;
  enRenovacion: boolean;
  renovarDesdePropio: string | null;
  repiteCadaMeses: number | null;
  pedidoA: string | null;
}

export interface FilaVersion {
  id: number;
  numero: string | null;
  emitidoEl: string | null;
  venceEl: string | null;
  archivoNombre: string | null;
  archivoMime: string | null;
  tieneArchivo: boolean;
  enlace: string | null;
  nota: string | null;
  pedidoId: number | null;
  subidoPorNombre: string | null;
  esActual: boolean;
  createdAt: Date;
}

export const SELECT_DOCUMENTO = `
  d."id", d."tipoId", d."nombre", d."alcance", d."provincia", d."entidadId", d."entidadNombre", d."armaId", d."armaSerie",
  d."numero", d."emisor", d."emitidoEl"::text AS "emitidoEl", d."venceEl"::text AS "venceEl",
  d."responsableId", u."fullName" AS "responsableNombre", d."notas", d."archivado", d."creadoPorNombre", d."createdAt", d."updatedAt",
  t."codigo" AS "tipoCodigo", t."nombre" AS "tipoNombre", t."vence", t."vigenciaMeses", t."diasRenovar", t."diasAviso",
  t."exigeArchivo", t."enlaceVerificar",
  v."id" AS "versionId", v."archivoNombre", v."driveFileId", v."enlace", v."nota" AS "versionNota", v."createdAt" AS "subidoAt",
  (SELECT count(*)::int FROM "DocVersion" x WHERE x."documentoId" = d."id" AND NOT x."esActual") AS "versiones",
  EXISTS (SELECT 1 FROM "CPEntregaDocumento" e WHERE e."documentoId" = d."id" AND e."versionId" IS NULL AND e."estado" <> 'APROBADO') AS "enRenovacion",
  d."renovarDesde"::text AS "renovarDesdePropio",
  (SELECT r."cadaMeses" FROM "CPPedidoRegla" r WHERE r."documentoId" = d."id" AND r."activa" ORDER BY r."id" DESC LIMIT 1) AS "repiteCadaMeses",
  (SELECT string_agg(DISTINCT pu."fullName", ', ') FROM "CPEntregaDocumento" e
     JOIN "CPEntregaResponsable" er ON er."entregaId" = e."id" JOIN "User" pu ON pu."id" = er."userId"
     WHERE e."documentoId" = d."id" AND e."versionId" IS NULL AND e."estado" <> 'APROBADO') AS "pedidoA"`;

export const FROM_DOCUMENTO = `
  FROM "DocDocumento" d
  JOIN "DocTipo" t ON t."id" = d."tipoId"
  LEFT JOIN "User" u ON u."id" = d."responsableId"
  LEFT JOIN LATERAL (SELECT * FROM "DocVersion" x WHERE x."documentoId" = d."id" AND x."esActual" ORDER BY x."id" DESC LIMIT 1) v ON true`;

/** A qué aplica, dicho en una palabra: «General», la provincia, la entidad o la serie del arma. */
export function destinoDeDocumento(f: { alcance: string; provincia: string | null; entidadNombre: string | null; armaSerie: string | null }): string {
  if (f.alcance === 'PROVINCIA') return f.provincia ?? 'Provincia sin indicar';
  if (f.alcance === 'ENTIDAD') return f.entidadNombre ?? 'Entidad sin indicar';
  if (f.alcance === 'ARMA') return f.armaSerie ? `Arma ${f.armaSerie}` : 'Arma sin indicar';
  return 'General';
}

/** Una carpeta de Drive que no sea la de Contratación Pública jamás se toca: solo `CP_ENTREGAS` de la empresa. */
@Injectable()
export class DocumentosService {
  private readonly logger = new Logger(DocumentosService.name);
  private readonly catalogoListo = new Set<number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly drive: DriveService,
  ) {}

  // ───────────────────────────── Catálogo de tipos ─────────────────────────────

  /** La primera vez que una empresa abre Documentos se le siembra el catálogo (idempotente: no toca lo que ya editó). */
  async asegurarCatalogo(companyId: number): Promise<void> {
    if (this.catalogoListo.has(companyId)) return;
    let sucursalNueva = false;
    for (const t of TIPOS_INICIALES) {
      const creadas = await this.prisma.$executeRaw`
        INSERT INTO "DocTipo"
          ("companyId", "codigo", "nombre", "alcance", "vence", "vigenciaMeses", "diasRenovar", "diasAviso",
           "exigeArchivo", "enlaceVerificar", "esencial", "descripcion", "desdePuestos")
        VALUES (${companyId}, ${t.codigo}, ${t.nombre}, ${t.alcance}, ${t.vence}, ${t.vigenciaMeses}::int, ${t.diasRenovar},
                ${diasAvisoATexto(t.diasAviso)}, ${t.exigeArchivo}, ${t.enlaceVerificar}::text, ${t.esencial}, ${t.descripcion}, ${t.desdePuestos ?? null}::int)
        ON CONFLICT ("companyId", "codigo") DO NOTHING`;
      if (t.codigo === 'SUCURSAL' && creadas > 0) sucursalNueva = true;
    }
    // Solo al sembrar: si alguien quita «También cubre a», no se le vuelve a poner.
    if (sucursalNueva) {
      await this.prisma.$executeRaw`
        UPDATE "DocTipo" s SET "cubreATipoId" = a."id" FROM "DocTipo" a
        WHERE s."companyId" = ${companyId} AND a."companyId" = ${companyId} AND s."codigo" = 'SUCURSAL' AND a."codigo" = 'AGENCIA'
          AND s."cubreATipoId" IS NULL`;
    }
    this.catalogoListo.add(companyId);
  }

  private tipoAFila(t: FilaTipo) {
    return {
      id: t.id,
      codigo: t.codigo,
      nombre: t.nombre,
      alcance: t.alcance as AlcanceDocumento,
      vence: t.vence,
      vigenciaMeses: t.vigenciaMeses,
      diasRenovar: t.diasRenovar,
      diasAviso: leerDiasAviso(t.diasAviso),
      exigeArchivo: t.exigeArchivo,
      enlaceVerificar: t.enlaceVerificar,
      esencial: t.esencial,
      desdePuestos: t.desdePuestos,
      cubreATipoId: t.cubreATipoId,
      descripcion: t.descripcion,
      activo: t.activo,
      enUso: t.enUso ?? 0,
    };
  }

  async listarTipos(companyId: number) {
    await this.asegurarCatalogo(companyId);
    const filas = await this.prisma.$queryRaw<FilaTipo[]>`
      SELECT t."id", t."codigo", t."nombre", t."alcance", t."vence", t."vigenciaMeses", t."diasRenovar", t."diasAviso",
             t."exigeArchivo", t."enlaceVerificar", t."esencial", t."descripcion", t."activo", t."desdePuestos", t."cubreATipoId",
             (SELECT count(*)::int FROM "DocDocumento" d WHERE d."tipoId" = t."id" AND d."archivado" = false) AS "enUso"
      FROM "DocTipo" t WHERE t."companyId" = ${companyId} AND t."activo" = true
      ORDER BY t."esencial" DESC, t."nombre" ASC`;
    return filas.map((f) => this.tipoAFila(f));
  }

  private validarTipo(dto: TipoDocumentoDto) {
    if (dto.vence && dto.diasAviso.length === 0) {
      throw new BadRequestException('Escribe al menos un día de aviso (por ejemplo 90, 60 y 30).');
    }
    if (dto.vence && dto.diasRenovar < 1) throw new BadRequestException('Indica con cuántos días de anticipación se renueva.');
  }

  private async validarCubre(companyId: number, dto: TipoDocumentoDto, propio: number | null) {
    if (dto.alcance !== 'PROVINCIA' || !dto.cubreATipoId) return;
    const otro = await this.tipoDeEmpresa(companyId, dto.cubreATipoId);
    if (otro.id === propio || !otro.activo || otro.alcance !== 'PROVINCIA') {
      throw new BadRequestException('En «También cubre a» elige otro tipo de provincia.');
    }
  }

  private async tipoDeEmpresa(companyId: number, id: number): Promise<ReturnType<DocumentosService['tipoAFila']>> {
    const filas = await this.prisma.$queryRaw<FilaTipo[]>`
      SELECT "id", "codigo", "nombre", "alcance", "vence", "vigenciaMeses", "diasRenovar", "diasAviso", "exigeArchivo",
             "enlaceVerificar", "esencial", "descripcion", "activo", "desdePuestos", "cubreATipoId"
      FROM "DocTipo" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    const f = filas[0];
    if (!f) throw new BadRequestException('Ese tipo de documento no existe. Elige otro.');
    return this.tipoAFila(f);
  }

  /** Cualquiera que pida documentos puede crear un tipo. Un nombre que ya existe no se repite. */
  async crearTipo(actor: ActorDocumentos, dto: TipoDocumentoDto) {
    await this.asegurarCatalogo(actor.companyId);
    this.validarTipo(dto);
    const nombre = dto.nombre.trim();
    const existentes = await this.prisma.$queryRaw<{ id: number; nombre: string; codigo: string; activo: boolean }[]>`
      SELECT "id", "nombre", "codigo", "activo" FROM "DocTipo" WHERE "companyId" = ${actor.companyId}`;
    const igual = existentes.find((e) => claveTexto(e.nombre) === claveTexto(nombre));
    if (igual?.activo) throw new BadRequestException(`Ya existe el tipo «${igual.nombre}». Úsalo en vez de crear otro.`);
    // Un tipo que se había eliminado vuelve con lo que se escribió ahora (su fila sigue guardada para que no se vuelva a sembrar).
    if (igual) return this.actualizarTipo(actor.companyId, igual.id, { ...dto, activo: true });
    await this.validarCubre(actor.companyId, dto, null);
    const usados = new Set(existentes.map((e) => e.codigo));
    const base = codigoDeTipo(nombre);
    let codigo = base;
    for (let i = 2; usados.has(codigo) && i < 100; i++) codigo = `${base}_${i}`;
    const creada = await this.prisma.$queryRaw<{ id: number }[]>`
      INSERT INTO "DocTipo"
        ("companyId", "codigo", "nombre", "alcance", "vence", "vigenciaMeses", "diasRenovar", "diasAviso", "exigeArchivo",
         "enlaceVerificar", "esencial", "descripcion", "creadoPorNombre", "desdePuestos", "cubreATipoId")
      VALUES (${actor.companyId}, ${codigo}, ${nombre}, ${dto.alcance}, ${dto.vence}, ${dto.vence ? (dto.vigenciaMeses ?? null) : null}::int,
              ${dto.diasRenovar}, ${diasAvisoATexto(dto.diasAviso)}, ${dto.exigeArchivo}, ${dto.enlaceVerificar ?? null}::text,
              ${dto.alcance === 'GENERAL' && !!dto.esencial}, ${dto.descripcion ?? null}::text, ${actor.nombre},
              ${dto.alcance === 'PROVINCIA' ? (dto.desdePuestos ?? null) : null}::int,
              ${dto.alcance === 'PROVINCIA' ? (dto.cubreATipoId ?? null) : null}::int)
      RETURNING "id"`;
    const id = creada[0]?.id;
    if (!id) throw new BadRequestException('No se pudo crear el tipo. Inténtalo de nuevo.');
    return this.tipoDeEmpresa(actor.companyId, id);
  }

  async actualizarTipo(companyId: number, id: number, dto: TipoDocumentoDto) {
    this.validarTipo(dto);
    const nombre = dto.nombre.trim();
    const otros = await this.prisma.$queryRaw<{ nombre: string }[]>`
      SELECT "nombre" FROM "DocTipo" WHERE "companyId" = ${companyId} AND "id" <> ${id}`;
    if (otros.some((o) => claveTexto(o.nombre) === claveTexto(nombre))) {
      throw new BadRequestException('Ya existe otro tipo con ese nombre.');
    }
    await this.validarCubre(companyId, dto, id);
    const n = await this.prisma.$executeRaw`
      UPDATE "DocTipo" SET
        "nombre" = ${nombre}, "alcance" = ${dto.alcance}, "vence" = ${dto.vence},
        "vigenciaMeses" = ${dto.vence ? (dto.vigenciaMeses ?? null) : null}::int, "diasRenovar" = ${dto.diasRenovar},
        "diasAviso" = ${diasAvisoATexto(dto.diasAviso)}, "exigeArchivo" = ${dto.exigeArchivo},
        "enlaceVerificar" = ${dto.enlaceVerificar ?? null}::text, "descripcion" = ${dto.descripcion ?? null}::text,
        "activo" = ${dto.activo ?? true}, "updatedAt" = now(),
        "esencial" = COALESCE(${dto.esencial ?? null}::boolean, "esencial"),
        "desdePuestos" = CASE WHEN ${dto.alcance !== 'PROVINCIA'} THEN NULL WHEN ${dto.desdePuestos === undefined} THEN "desdePuestos" ELSE ${dto.desdePuestos ?? null}::int END,
        "cubreATipoId" = CASE WHEN ${dto.alcance !== 'PROVINCIA'} THEN NULL WHEN ${dto.cubreATipoId === undefined} THEN "cubreATipoId" ELSE ${dto.cubreATipoId ?? null}::int END
      WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (n === 0) throw new NotFoundException('Ese tipo de documento ya no existe.');
    return this.tipoDeEmpresa(companyId, id);
  }

  /** Qué usa este tipo: documentos de la biblioteca, pedidos sin aprobar y pedidos que se repiten. */
  async usoDeTipo(companyId: number, id: number) {
    await this.tipoDeEmpresa(companyId, id);
    const f = (await this.prisma.$queryRaw<{ documentos: number; pedidos: number; reglas: number }[]>`
      SELECT
        (SELECT count(*)::int FROM "DocDocumento" d WHERE d."companyId" = ${companyId} AND d."tipoId" = ${id} AND d."archivado" = false) AS "documentos",
        (SELECT count(*)::int FROM "CPEntregaDocumento" e JOIN "CPSolicitudMensual" s ON s."id" = e."solicitudId"
          WHERE s."companyId" = ${companyId} AND e."tipoId" = ${id} AND e."estado" <> 'APROBADO') AS "pedidos",
        (SELECT count(*)::int FROM "CPPedidoRegla" r WHERE r."companyId" = ${companyId} AND r."tipoId" = ${id} AND r."activa") AS "reglas"`)[0];
    return { documentos: f?.documentos ?? 0, pedidos: f?.pedidos ?? 0, reglas: f?.reglas ?? 0 };
  }

  /**
   * «Eliminar» un tipo (2026-12-24). La fila queda desactivada, no se borra: así el catálogo inicial no la vuelve a crear al
   * reiniciar, «Deshacer» la recupera y lo ya aprobado conserva su nombre. Si algo lo usa hay que decir por cuál se reemplaza.
   * Devuelve lo que se movió, para que «Deshacer» lo regrese.
   */
  async eliminarTipo(companyId: number, id: number, reemplazarPor: number | null) {
    const tipo = await this.tipoDeEmpresa(companyId, id);
    if (!tipo.activo) return { ok: true, documentos: [], pedidos: [], reglas: [], sinTitulo: [] };
    const uso = await this.usoDeTipo(companyId, id);
    const enUso = uso.documentos + uso.pedidos + uso.reglas > 0;
    if (enUso && !reemplazarPor) throw new BadRequestException('Este tipo está en uso: elige con cuál se reemplaza.');
    if (reemplazarPor) {
      if (reemplazarPor === id) throw new BadRequestException('Elige un tipo distinto al que vas a eliminar.');
      const nuevo = await this.tipoDeEmpresa(companyId, reemplazarPor);
      if (!nuevo.activo) throw new BadRequestException('Ese tipo ya no existe. Elige otro.');
    }
    return this.prisma.$transaction(async (tx) => {
      let documentos: number[] = [];
      let sinTitulo: number[] = [];
      let pedidos: number[] = [];
      let reglas: number[] = [];
      if (reemplazarPor) {
        // El documento que se veía con el nombre del tipo conserva ese título al cambiar de tipo.
        sinTitulo = (await tx.$queryRaw<{ id: number }[]>`
          UPDATE "DocDocumento" SET "nombre" = ${tipo.nombre}::text
          WHERE "companyId" = ${companyId} AND "tipoId" = ${id} AND COALESCE(trim("nombre"), '') = '' RETURNING "id"`).map((f) => f.id);
        documentos = (await tx.$queryRaw<{ id: number }[]>`
          UPDATE "DocDocumento" SET "tipoId" = ${reemplazarPor}, "updatedAt" = now()
          WHERE "companyId" = ${companyId} AND "tipoId" = ${id} RETURNING "id"`).map((f) => f.id);
        pedidos = (await tx.$queryRaw<{ id: number }[]>`
          UPDATE "CPEntregaDocumento" e SET "tipoId" = ${reemplazarPor}
          FROM "CPSolicitudMensual" s
          WHERE s."id" = e."solicitudId" AND s."companyId" = ${companyId} AND e."tipoId" = ${id} AND e."estado" <> 'APROBADO'
          RETURNING e."id"`).map((f) => f.id);
        reglas = (await tx.$queryRaw<{ id: number }[]>`
          UPDATE "CPPedidoRegla" SET "tipoId" = ${reemplazarPor}, "updatedAt" = now()
          WHERE "companyId" = ${companyId} AND "tipoId" = ${id} RETURNING "id"`).map((f) => f.id);
      }
      await tx.$executeRaw`UPDATE "DocTipo" SET "activo" = false, "updatedAt" = now() WHERE "id" = ${id} AND "companyId" = ${companyId}`;
      return { ok: true, documentos, pedidos, reglas, sinTitulo };
    });
  }

  /** «Deshacer» de eliminar un tipo: lo reactiva y regresa lo que se había movido a otro. */
  async restaurarTipo(companyId: number, id: number, movido: { documentos?: number[]; pedidos?: number[]; reglas?: number[]; sinTitulo?: number[] }) {
    await this.tipoDeEmpresa(companyId, id);
    const documentos = movido.documentos ?? [];
    const pedidos = movido.pedidos ?? [];
    const reglas = movido.reglas ?? [];
    const sinTitulo = movido.sinTitulo ?? [];
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE "DocTipo" SET "activo" = true, "updatedAt" = now() WHERE "id" = ${id} AND "companyId" = ${companyId}`;
      if (documentos.length) await tx.$executeRaw`UPDATE "DocDocumento" SET "tipoId" = ${id} WHERE "companyId" = ${companyId} AND "id" = ANY(${documentos}::int[])`;
      if (sinTitulo.length) await tx.$executeRaw`UPDATE "DocDocumento" SET "nombre" = NULL WHERE "companyId" = ${companyId} AND "id" = ANY(${sinTitulo}::int[])`;
      if (pedidos.length) {
        await tx.$executeRaw`UPDATE "CPEntregaDocumento" e SET "tipoId" = ${id} FROM "CPSolicitudMensual" s
          WHERE s."id" = e."solicitudId" AND s."companyId" = ${companyId} AND e."id" = ANY(${pedidos}::int[])`;
      }
      if (reglas.length) await tx.$executeRaw`UPDATE "CPPedidoRegla" SET "tipoId" = ${id} WHERE "companyId" = ${companyId} AND "id" = ANY(${reglas}::int[])`;
    });
    return { ok: true };
  }

  // ───────────────────────────── Listas de apoyo ─────────────────────────────

  /** Quién puede tramitar: personas activas de la empresa, con su cédula o, si no la tienen, su correo. */
  async responsables(companyId: number) {
    return this.prisma.user.findMany({
      where: { companyId, isActive: true },
      select: { id: true, fullName: true, email: true, documentNumber: true },
      orderBy: { fullName: 'asc' },
    });
  }

  private async validarResponsable(companyId: number, userId: number | null | undefined) {
    if (userId === null || userId === undefined) return;
    const u = await this.prisma.user.findFirst({ where: { id: userId, companyId, isActive: true }, select: { id: true } });
    if (!u) throw new BadRequestException('Esa persona no está disponible. Elige otra.');
  }

  /** Entidades de Contratación Pública (con su RUC) para el alcance «Entidad». */
  async entidades(companyId: number) {
    const [filas, historicas] = await Promise.all([
      this.prisma.cPEntidadPublica.findMany({
        where: { companyId, archivada: false },
        select: { id: true, nombre: true, ruc: true },
        orderBy: { nombre: 'asc' },
      }),
      idsSoloHistoricas(this.prisma, companyId),
    ]);
    return filas.map((e) => ({ ...e, soloHistorica: historicas.has(e.id) }));
  }

  /** Armas del inventario de Operaciones (sin las dadas de baja) para el alcance «Arma»: serie, tipo y marca. */
  async armas(companyId: number) {
    return this.prisma.invArma.findMany({
      where: { companyId, estado: { not: 'BAJA' } },
      select: { id: true, serie: true, clase: true, marca: true, modelo: true },
      orderBy: { serie: 'asc' },
    });
  }

  // ───────────────────────────── Lista ─────────────────────────────

  private aFila(f: FilaDocumento, hoy: string) {
    // Vence si el tipo vence o si la persona le puso fecha (Nuevo unificado: «Vence» es libre).
    const vence = f.vence || !!f.venceEl;
    const dias = vence ? diasHasta(f.venceEl, hoy) : null;
    // «Renovar desde» propio del documento o, si no tiene, los días del tipo antes de vencer.
    const desde = f.renovarDesdePropio ?? (vence ? renovarDesde(f.venceEl, f.diasRenovar) : null);
    const diasRenovar = f.renovarDesdePropio && f.venceEl ? Math.max(0, diasHasta(f.venceEl, f.renovarDesdePropio) ?? f.diasRenovar) : f.diasRenovar;
    const estado: EstadoDocumento = estadoDeDocumento({ vence, venceEl: f.venceEl, dias, diasRenovar });
    return {
      id: f.id,
      tipoId: f.tipoId,
      tipoCodigo: f.tipoCodigo,
      tipoNombre: f.tipoNombre,
      nombre: nombreDeDocumento({ tipoNombre: f.tipoNombre, nombre: f.nombre }),
      titulo: f.nombre,
      alcance: f.alcance as AlcanceDocumento,
      aplicaA: destinoDeDocumento(f),
      provincia: f.provincia,
      entidadId: f.entidadId,
      entidadNombre: f.entidadNombre,
      armaId: f.armaId,
      armaSerie: f.armaSerie,
      numero: f.numero,
      emisor: f.emisor,
      emitidoEl: f.emitidoEl,
      venceEl: vence ? f.venceEl : null,
      renovarDesde: desde,
      renovarDesdePropio: f.renovarDesdePropio,
      diasRenovar,
      repiteCadaMeses: f.repiteCadaMeses,
      pedidoA: f.pedidoA,
      dias,
      estado,
      vence,
      enRenovacion: f.enRenovacion,
      responsableId: f.responsableId,
      responsableNombre: f.responsableNombre,
      notas: f.notas,
      archivoNombre: f.archivoNombre,
      tieneArchivo: !!f.driveFileId,
      enlace: f.enlace,
      versionNota: f.versionNota,
      versionId: f.versionId,
      versionesAnteriores: f.versiones,
      exigeArchivo: f.exigeArchivo,
      enlaceVerificar: f.enlaceVerificar,
      vigenciaMeses: f.vigenciaMeses,
      subidoPorNombre: f.creadoPorNombre,
      archivado: f.archivado,
      actualizadoEl: f.subidoAt ?? f.updatedAt,
    };
  }

  /** Los documentos activos (no archivados) con su estado, ordenados por vencimiento. */
  async filasActivas(companyId: number, hoy: string) {
    const filas = await this.prisma.$queryRawUnsafe<FilaDocumento[]>(
      `SELECT ${SELECT_DOCUMENTO} ${FROM_DOCUMENTO}
       WHERE d."companyId" = $1 AND d."archivado" = false
       ORDER BY d."venceEl" ASC NULLS LAST, d."id" ASC`,
      companyId,
    );
    return filas.map((f) => this.aFila(f, hoy));
  }

  /** Tipos básicos que todavía no tienen ningún documento cargado (cifra «Faltan»). */
  private async tiposFaltantes(companyId: number, activos: { tipoId: number }[]) {
    const cargados = new Set(activos.map((a) => a.tipoId));
    const tipos = await this.prisma.$queryRaw<{ id: number; nombre: string; alcance: string }[]>`
      SELECT "id", "nombre", "alcance" FROM "DocTipo"
      WHERE "companyId" = ${companyId} AND "activo" = true AND "esencial" = true
      ORDER BY "nombre"`;
    return tipos.filter((t) => !cargados.has(t.id)).map((t) => ({ tipoId: t.id, tipoNombre: t.nombre, alcance: t.alcance as AlcanceDocumento }));
  }

  /** La lista de la pantalla: un documento por fila y, aparte, los tipos básicos que todavía no se han cargado. */
  async listar(companyId: number) {
    await this.asegurarCatalogo(companyId);
    const documentos = await this.filasActivas(companyId, hoyEcuador());
    return { documentos, faltan: await this.tiposFaltantes(companyId, documentos), tipos: await this.listarTipos(companyId) };
  }

  private async filaDocumento(companyId: number, id: number): Promise<FilaDocumento> {
    const filas = await this.prisma.$queryRawUnsafe<FilaDocumento[]>(
      `SELECT ${SELECT_DOCUMENTO} ${FROM_DOCUMENTO} WHERE d."id" = $1 AND d."companyId" = $2`,
      id,
      companyId,
    );
    const f = filas[0];
    if (!f) throw new NotFoundException('Ese documento ya no existe.');
    return f;
  }

  async detalle(companyId: number, id: number) {
    return this.aFila(await this.filaDocumento(companyId, id), hoyEcuador());
  }

  /** Los documentos de una entidad (ficha de la entidad). */
  async porEntidad(companyId: number, entidadId: number) {
    const todos = await this.filasActivas(companyId, hoyEcuador());
    return todos.filter((d) => d.alcance === 'ENTIDAD' && d.entidadId === entidadId);
  }

  async versiones(companyId: number, id: number): Promise<FilaVersion[]> {
    await this.filaDocumento(companyId, id);
    return this.prisma.$queryRaw<FilaVersion[]>`
      SELECT "id", "numero", "emitidoEl"::text AS "emitidoEl", "venceEl"::text AS "venceEl", "archivoNombre", "archivoMime",
             ("driveFileId" IS NOT NULL) AS "tieneArchivo", "enlace", "nota", "pedidoId", "subidoPorNombre", "esActual", "createdAt"
      FROM "DocVersion" WHERE "documentoId" = ${id} AND "companyId" = ${companyId}
      ORDER BY "id" DESC`;
  }

  /**
   * Los documentos vigentes que se pueden usar para un pedido (de un tipo): sin archivo ni datos delicados. Lo usan quien
   * pide («Adjuntar el vigente») y quien entrega («Usar el vigente»).
   */
  async vigentes(companyId: number, tipoId: number) {
    const hoy = hoyEcuador();
    const todos = await this.filasActivas(companyId, hoy);
    return todos
      .filter((d) => d.tipoId === tipoId && d.versionId !== null)
      .map((d) => ({
        id: d.id,
        versionId: d.versionId as number,
        nombre: d.nombre,
        aplicaA: d.aplicaA,
        venceEl: d.venceEl,
        estado: d.estado,
        tipo: d.tieneArchivo ? ('ARCHIVO' as const) : d.enlace ? ('ENLACE' as const) : ('NOTA' as const),
        archivoNombre: d.archivoNombre,
      }));
  }

  // ───────────────────────────── Validaciones ─────────────────────────────

  /** Nombre canónico de la provincia (como en la lista de las 24) o error. */
  private provinciaValida(texto: string): string {
    const clave = claveTexto(texto);
    const p = PROVINCIAS_EC.find((x) => claveTexto(x.nombre) === clave);
    if (!p) throw new BadRequestException('Esa provincia no es válida. Elige una de la lista.');
    return p.nombre;
  }

  private validarFechas(emitidoEl: string | null, venceEl: string | null) {
    if (emitidoEl && venceEl && venceEl < emitidoEl) {
      throw new BadRequestException('El vencimiento no puede ser anterior a la fecha de emisión.');
    }
  }

  /** A qué aplica: comprueba que la provincia, la entidad o el arma existan (y sean de la empresa) y guarda su nombre como texto. */
  private async resolverDestino(
    companyId: number,
    alcance: AlcanceDocumento,
    d: { provincia?: string | null; entidadId?: number | null; armaId?: number | null },
  ) {
    const vacio = { provincia: null as string | null, entidadId: null as number | null, entidadNombre: null as string | null, armaId: null as number | null, armaSerie: null as string | null };
    if (alcance === 'PROVINCIA') {
      if (!d.provincia) throw new BadRequestException('Indica la provincia de este documento.');
      return { ...vacio, provincia: this.provinciaValida(d.provincia) };
    }
    if (alcance === 'ENTIDAD') {
      if (!d.entidadId) throw new BadRequestException('Elige la entidad de este documento.');
      const e = await this.prisma.cPEntidadPublica.findFirst({ where: { id: d.entidadId, companyId }, select: { id: true, nombre: true } });
      if (!e) throw new BadRequestException('Esa entidad ya no existe. Elige otra.');
      return { ...vacio, entidadId: e.id, entidadNombre: e.nombre };
    }
    if (alcance === 'ARMA') {
      if (!d.armaId) throw new BadRequestException('Elige el arma de este documento.');
      const a = await this.prisma.invArma.findFirst({ where: { id: d.armaId, companyId }, select: { id: true, serie: true } });
      if (!a) throw new BadRequestException('Esa arma ya no está en el inventario. Elige otra.');
      return { ...vacio, armaId: a.id, armaSerie: a.serie };
    }
    return vacio;
  }

  private async existeIgual(
    companyId: number,
    tipoId: number,
    alcance: AlcanceDocumento,
    destino: { provincia: string | null; entidadId: number | null; armaId: number | null },
    nombre: string | null,
    exceptoId: number | null,
  ) {
    const filas = await this.prisma.$queryRaw<{ nombre: string | null; provincia: string | null; entidadId: number | null; armaId: number | null }[]>`
      SELECT "nombre", "provincia", "entidadId", "armaId" FROM "DocDocumento"
      WHERE "companyId" = ${companyId} AND "tipoId" = ${tipoId} AND "archivado" = false AND "id" <> ${exceptoId ?? 0}`;
    const nom = claveTexto(nombre ?? '');
    return filas.some((f) => {
      if (claveTexto(f.nombre ?? '') !== nom) return false;
      if (alcance === 'PROVINCIA') return !!f.provincia && !!destino.provincia && claveTexto(f.provincia) === claveTexto(destino.provincia);
      if (alcance === 'ENTIDAD') return f.entidadId === destino.entidadId;
      if (alcance === 'ARMA') return f.armaId === destino.armaId;
      return !f.provincia && !f.entidadId && !f.armaId;
    });
  }

  // ───────────────────────────── Crear y actualizar ─────────────────────────────

  /** Alcance Arma: el número y el vencimiento se copian al arma del inventario (sus lecturas actuales no cambian). */
  private async sincronizarArma(
    tx: Pick<PrismaService, '$executeRaw'>,
    companyId: number,
    d: { alcance: string; armaId: number | null; numero: string | null; venceEl: string | null },
  ) {
    if (d.alcance !== 'ARMA' || !d.armaId) return;
    await tx.$executeRaw`
      UPDATE "InvArma" SET "permisoNumero" = COALESCE(${d.numero}::text, "permisoNumero"), "permisoVence" = ${d.venceEl}::date, "updatedAt" = now()
      WHERE "id" = ${d.armaId} AND "companyId" = ${companyId}`;
  }

  /** Vence: el que escribió la persona o, si el tipo tiene vigencia y puso la emisión, emisión + vigencia. */
  private calcularVence(tipo: { vence: boolean; vigenciaMeses: number | null }, emitidoEl: string | null, venceEl: string | null): string | null {
    if (venceEl) return venceEl;
    if (!tipo.vence) return null;
    if (emitidoEl && tipo.vigenciaMeses) return sumarMeses(emitidoEl, tipo.vigenciaMeses);
    return null;
  }

  async crear(actor: ActorDocumentos, dto: CrearDocumentoDto, archivo: ArchivoSubido | undefined) {
    const tipo = await this.tipoDeEmpresa(actor.companyId, dto.tipoId);
    if (!tipo.activo) throw new BadRequestException('Ese tipo de documento está desactivado. Elige otro.');
    const alcance = (dto.alcance as AlcanceDocumento | null | undefined) ?? tipo.alcance;
    const destino = await this.resolverDestino(actor.companyId, alcance, dto);
    const emitidoEl = dto.emitidoEl ?? null;
    const venceEl = this.calcularVence(tipo, emitidoEl, dto.venceEl ?? null);
    if (tipo.vence && !venceEl) throw new BadRequestException('Escribe la fecha de vencimiento del documento.');
    this.validarFechas(emitidoEl, venceEl);
    await this.validarResponsable(actor.companyId, dto.responsableId);
    if (tipo.exigeArchivo && !archivo && !dto.enlace) {
      throw new BadRequestException('Este tipo de documento exige el archivo o un enlace. Sube el archivo o pega el enlace.');
    }
    const nombre = dto.nombre ?? null;
    if (await this.existeIgual(actor.companyId, tipo.id, alcance, destino, nombre, null)) {
      throw new BadRequestException('Ya hay un documento igual. Usa «Actualizar» o «Renovar» en esa fila.');
    }
    // El archivo va primero a Drive: si Drive falla no queda un documento a medias.
    const subido = archivo ? await this.subirADrive(actor.companyId, nombreDeDocumento({ tipoNombre: tipo.nombre, nombre }), alcance, destino, archivo) : null;
    const id = await this.prisma.$transaction(async (tx) => {
      const filas = await tx.$queryRaw<{ id: number }[]>`
        INSERT INTO "DocDocumento"
          ("companyId", "tipoId", "nombre", "alcance", "provincia", "entidadId", "entidadNombre", "armaId", "armaSerie",
           "numero", "emisor", "emitidoEl", "venceEl", "responsableId", "notas", "creadoPorNombre", "renovarDesde")
        VALUES (${actor.companyId}, ${tipo.id}, ${nombre}::text, ${alcance}, ${destino.provincia}::text, ${destino.entidadId}::int,
                ${destino.entidadNombre}::text, ${destino.armaId}::int, ${destino.armaSerie}::text, ${dto.numero ?? null}::text,
                ${dto.emisor ?? null}::text, ${emitidoEl}::date, ${venceEl}::date, ${dto.responsableId ?? null}::int,
                ${dto.notas ?? null}::text, ${actor.nombre}, ${venceEl ? dto.renovarDesde ?? null : null}::date)
        RETURNING "id"`;
      const nuevo = filas[0]?.id;
      if (!nuevo) throw new BadRequestException('No se pudo guardar el documento. Inténtalo de nuevo.');
      if (subido || dto.enlace) {
        await tx.$executeRaw`
          INSERT INTO "DocVersion"
            ("documentoId", "companyId", "numero", "emitidoEl", "venceEl", "archivoNombre", "archivoMime", "driveFileId", "driveUrl",
             "enlace", "subidoPorNombre", "esActual")
          VALUES (${nuevo}, ${actor.companyId}, ${dto.numero ?? null}::text, ${emitidoEl}::date, ${venceEl}::date,
                  ${subido?.nombre ?? null}::text, ${subido?.mime ?? null}::text, ${subido?.id ?? null}::text, ${subido?.url ?? null}::text,
                  ${dto.enlace ?? null}::text, ${actor.nombre}, true)`;
      }
      await this.sincronizarArma(tx, actor.companyId, { alcance, armaId: destino.armaId, numero: dto.numero ?? null, venceEl });
      return nuevo;
    });
    if (dto.repetirCadaMeses) await this.guardarRepetir(actor, id, dto.repetirCadaMeses);
    return this.detalle(actor.companyId, id);
  }

  /**
   * «Editar» corrige datos (tipo, a qué aplica, fechas, responsable…) SIN crear versión. «Actualizar» además carga el archivo
   * o enlace nuevo: solo entonces lo anterior pasa a «Versiones anteriores» (no se borra).
   * Si cambia el vencimiento, los avisos vuelven a empezar para la fecha nueva.
   */
  async actualizar(actor: ActorDocumentos, id: number, dto: ActualizarDocumentoDto, archivo: ArchivoSubido | undefined) {
    const f = await this.filaDocumento(actor.companyId, id);
    // «Editar» puede cambiar el tipo: tipoDeEmpresa comprueba que sea de la misma empresa.
    const cambiaTipo = !!dto.tipoId && dto.tipoId !== f.tipoId;
    const tipo = await this.tipoDeEmpresa(actor.companyId, cambiaTipo && dto.tipoId ? dto.tipoId : f.tipoId);
    if (cambiaTipo && !tipo.activo) throw new BadRequestException('Ese tipo de documento está desactivado. Elige otro.');
    const pick = <T>(nuevo: T | null | undefined, actual: T | null): T | null => (nuevo === undefined ? actual : nuevo);
    const alcance = ((dto.alcance as AlcanceDocumento | null | undefined) ?? f.alcance) as AlcanceDocumento;
    const destino = await this.resolverDestino(actor.companyId, alcance, {
      provincia: pick(dto.provincia, f.provincia),
      entidadId: pick(dto.entidadId, f.entidadId),
      armaId: pick(dto.armaId, f.armaId),
    });
    const nombre = pick(dto.nombre, f.nombre);
    const emitidoEl = pick(dto.emitidoEl, f.emitidoEl);
    const venceEl = this.calcularVence(tipo, emitidoEl, pick(dto.venceEl, f.venceEl));
    if (tipo.vence && !venceEl) throw new BadRequestException('Escribe la fecha de vencimiento del documento.');
    this.validarFechas(emitidoEl, venceEl);
    const numero = pick(dto.numero, f.numero);
    const responsableId = pick(dto.responsableId, f.responsableId);
    if (dto.responsableId !== undefined) await this.validarResponsable(actor.companyId, dto.responsableId);
    if (await this.existeIgual(actor.companyId, tipo.id, alcance, destino, nombre, id)) {
      throw new BadRequestException('Ya hay otro documento igual. Cambia a qué aplica o el título.');
    }
    const enlace = dto.enlace ?? null;
    const subido = archivo ? await this.subirADrive(actor.companyId, nombreDeDocumento({ tipoNombre: tipo.nombre, nombre }), alcance, destino, archivo) : null;
    const cambiaFecha = venceEl !== f.venceEl || cambiaTipo || (dto.renovarDesde !== undefined && dto.renovarDesde !== f.renovarDesdePropio);
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        UPDATE "DocDocumento" SET
          "tipoId" = ${tipo.id}::int, "alcance" = ${alcance}::text,
          "nombre" = ${nombre}::text, "provincia" = ${destino.provincia}::text, "entidadId" = ${destino.entidadId}::int,
          "entidadNombre" = ${destino.entidadNombre}::text, "armaId" = ${destino.armaId}::int, "armaSerie" = ${destino.armaSerie}::text,
          "numero" = ${numero}::text, "emisor" = ${pick(dto.emisor, f.emisor)}::text, "emitidoEl" = ${emitidoEl}::date,
          "venceEl" = ${venceEl}::date, "responsableId" = ${responsableId}::int, "notas" = ${pick(dto.notas, f.notas)}::text,
          "renovarDesde" = ${venceEl ? pick(dto.renovarDesde, f.renovarDesdePropio) : null}::date,
          "hitosAvisados" = CASE WHEN ${cambiaFecha}::boolean THEN ARRAY[]::text[] ELSE "hitosAvisados" END,
          "updatedAt" = now()
        WHERE "id" = ${id} AND "companyId" = ${actor.companyId}`;
      if (subido || enlace) {
        await tx.$executeRaw`UPDATE "DocVersion" SET "esActual" = false WHERE "documentoId" = ${id} AND "companyId" = ${actor.companyId}`;
        await tx.$executeRaw`
          INSERT INTO "DocVersion"
            ("documentoId", "companyId", "numero", "emitidoEl", "venceEl", "archivoNombre", "archivoMime", "driveFileId", "driveUrl",
             "enlace", "subidoPorNombre", "esActual")
          VALUES (${id}, ${actor.companyId}, ${numero}::text, ${emitidoEl}::date, ${venceEl}::date,
                  ${subido?.nombre ?? null}::text, ${subido?.mime ?? null}::text, ${subido?.id ?? null}::text, ${subido?.url ?? null}::text,
                  ${enlace}::text, ${actor.nombre}, true)`;
      }
      await this.sincronizarArma(tx, actor.companyId, { alcance, armaId: destino.armaId, numero, venceEl });
    });
    if (dto.repetirCadaMeses !== undefined) await this.guardarRepetir(actor, id, dto.repetirCadaMeses);
    return this.detalle(actor.companyId, id);
  }

  /**
   * «Repetir» de un documento guardado (2026-12-18): cada vez que llega su «Renovar desde», la tarea diaria le pide la
   * renovación al responsable (ver EntregasRepetirService). null quita la repetición. Una sola regla activa por documento.
   */
  private async guardarRepetir(actor: ActorDocumentos, documentoId: number, cadaMeses: number | null) {
    await this.prisma.$executeRaw`UPDATE "CPPedidoRegla" SET "activa" = false, "updatedAt" = now() WHERE "documentoId" = ${documentoId} AND "companyId" = ${actor.companyId} AND "fechaLimiteBase" IS NULL`;
    if (!cadaMeses) return;
    const f = await this.filaDocumento(actor.companyId, documentoId);
    await this.prisma.$executeRaw`
      INSERT INTO "CPPedidoRegla" ("companyId", "cadaMeses", "documentoId", "nombre", "tipoId", "alcance", "provincia", "armaId", "armaSerie",
        "entidadId", "pedidoPorId", "pedidoPorNombre")
      VALUES (${actor.companyId}, ${cadaMeses}, ${documentoId}, ${nombreDeDocumento({ tipoNombre: f.tipoNombre, nombre: f.nombre })}, ${f.tipoId},
        ${f.alcance}, ${f.provincia}::text, ${f.armaId}::int, ${f.armaSerie}::text, ${f.entidadId}::int, ${actor.userId}, ${actor.nombre}::text)`;
  }

  /**
   * «Eliminar» un documento es archivarlo (sus archivos y versiones se conservan y «Deshacer» lo recupera). También se apaga
   * su «Repetir»; `reglas` son las que se apagaron, para volver a encenderlas al deshacer.
   */
  async archivar(companyId: number, id: number, archivar: boolean, reglasAReactivar: number[] = []) {
    await this.filaDocumento(companyId, id);
    await this.prisma.$executeRaw`
      UPDATE "DocDocumento" SET "archivado" = ${archivar}, "updatedAt" = now() WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    let reglas: number[] = [];
    if (archivar) {
      reglas = (await this.prisma.$queryRaw<{ id: number }[]>`
        UPDATE "CPPedidoRegla" SET "activa" = false, "updatedAt" = now()
        WHERE "documentoId" = ${id} AND "companyId" = ${companyId} AND "activa" RETURNING "id"`).map((f) => f.id);
    } else {
      // Si entre tanto se eliminó su tipo, el documento recuperado lo trae de vuelta.
      await this.prisma.$executeRaw`
        UPDATE "DocTipo" SET "activo" = true WHERE "companyId" = ${companyId} AND "id" IN (SELECT "tipoId" FROM "DocDocumento" WHERE "id" = ${id})`;
      if (reglasAReactivar.length) {
        await this.prisma.$executeRaw`
          UPDATE "CPPedidoRegla" SET "activa" = true, "updatedAt" = now()
          WHERE "documentoId" = ${id} AND "companyId" = ${companyId} AND "id" = ANY(${reglasAReactivar}::int[])`;
      }
    }
    return { ok: true, reglas };
  }

  // ───────────────────────────── Pedidos unidos ─────────────────────────────

  /**
   * Antes de aprobar un pedido ligado a un documento («Renovar»): comprueba que lo entregado pueda pasar a ser la versión
   * vigente (hay nueva fecha de vencimiento si el tipo vence). Devuelve null si el pedido no está ligado a un documento o ya
   * usó uno vigente. Se llama ANTES de marcar el pedido como aprobado, para no dejarlo aprobado a medias.
   */
  async planDeAprobacion(
    companyId: number,
    entregaId: number,
    datos: { numero?: string | null; emitidoEl?: string | null; venceEl?: string | null },
  ) {
    const filas = await this.prisma.$queryRaw<
      { documentoId: number | null; versionId: number | null; origen: string | null; url: string | null; notaEntrega: string | null; entregadoPorNombre: string | null }[]
    >`
      SELECT e."documentoId", e."versionId", e."origen", e."url", e."notaEntrega", e."entregadoPorNombre"
      FROM "CPEntregaDocumento" e JOIN "CPSolicitudMensual" s ON s."id" = e."solicitudId"
      WHERE e."id" = ${entregaId} AND s."companyId" = ${companyId}`;
    const e = filas[0];
    // Pedido sin tipo (ronda 12): al aprobarse también queda en Documentos, con el tipo «Otro» y su mismo título.
    if (e && !e.documentoId && !e.versionId) e.documentoId = await this.documentoSinTipo(companyId, entregaId);
    if (!e?.documentoId || e.versionId) return null;
    const doc = await this.prisma.$queryRaw<{ id: number }[]>`SELECT "id" FROM "DocDocumento" WHERE "id" = ${e.documentoId} AND "companyId" = ${companyId}`;
    if (!doc[0]) return null; // el documento se borró: se aprueba el pedido y no hay nada que actualizar
    const f = await this.filaDocumento(companyId, e.documentoId);
    const tipo = await this.tipoDeEmpresa(companyId, f.tipoId);
    const emitidoEl = datos.emitidoEl ?? null;
    const venceEl = this.calcularVence(tipo, emitidoEl, datos.venceEl ?? null);
    if (tipo.vence && !venceEl) throw new BadRequestException('Escribe la nueva fecha de vencimiento del documento.');
    this.validarFechas(emitidoEl, venceEl);
    return {
      entregaId,
      companyId,
      documentoId: e.documentoId,
      alcance: f.alcance,
      armaId: f.armaId,
      numero: datos.numero ?? f.numero,
      emitidoEl,
      venceEl,
      origen: e.origen,
      url: e.url,
      nota: e.notaEntrega,
      entregadoPorNombre: e.entregadoPorNombre,
    };
  }

  /** El tipo «Otro» de la empresa (no vence, no es básico): lo usan los pedidos aprobados que no tenían tipo. */
  private async tipoOtro(companyId: number): Promise<number> {
    await this.prisma.$executeRaw`
      INSERT INTO "DocTipo" ("companyId", "codigo", "nombre", "alcance", "vence", "vigenciaMeses", "diasRenovar", "diasAviso",
        "exigeArchivo", "enlaceVerificar", "esencial", "descripcion")
      VALUES (${companyId}, 'OTRO', 'Otro', 'GENERAL', false, NULL, 0, ${diasAvisoATexto([])}, false, NULL, false,
        'Documentos pedidos sin tipo: quedan aquí al aprobarse.')
      ON CONFLICT ("companyId", "codigo") DO UPDATE SET "activo" = true`;
    const t = await this.prisma.$queryRaw<{ id: number }[]>`SELECT "id" FROM "DocTipo" WHERE "companyId" = ${companyId} AND "codigo" = 'OTRO'`;
    if (!t[0]) throw new BadRequestException('No se pudo guardar el documento en Documentos. Inténtalo de nuevo.');
    return t[0].id;
  }

  /** Une un pedido sin tipo a un documento de la biblioteca (tipo «Otro»), en el lugar al que aplica el pedido. */
  private async documentoSinTipo(companyId: number, entregaId: number): Promise<number> {
    const f = (await this.prisma.$queryRaw<{ nombre: string; alcance: string | null; provincia: string | null; armaId: number | null; armaSerie: string | null; entidadId: number | null; entidadNombre: string | null; pedidoPorNombre: string | null }[]>`
      SELECT e."nombre", e."alcance", e."provincia", e."armaId", e."armaSerie", s."entidadId", COALESCE(ent."nombre", s."entidadNombre") AS "entidadNombre", e."pedidoPorNombre"
      FROM "CPEntregaDocumento" e JOIN "CPSolicitudMensual" s ON s."id" = e."solicitudId"
      LEFT JOIN "CPEntidadPublica" ent ON ent."id" = s."entidadId"
      WHERE e."id" = ${entregaId} AND s."companyId" = ${companyId}`)[0];
    if (!f) throw new BadRequestException('Ese documento ya no existe.');
    const alcance: AlcanceDocumento = f.alcance === 'PROVINCIA' && f.provincia ? 'PROVINCIA'
      : f.alcance === 'ARMA' && f.armaId ? 'ARMA'
        : f.entidadId ? 'ENTIDAD' : 'GENERAL';
    const tipoId = await this.tipoOtro(companyId);
    const documentoId = await this.documentoParaPedido(companyId, tipoId, alcance, {
      provincia: alcance === 'PROVINCIA' ? f.provincia : null,
      entidadId: alcance === 'ENTIDAD' ? f.entidadId : null,
      entidadNombre: alcance === 'ENTIDAD' ? f.entidadNombre : null,
      armaId: alcance === 'ARMA' ? f.armaId : null,
      armaSerie: alcance === 'ARMA' ? f.armaSerie : null,
    }, f.nombre, f.pedidoPorNombre);
    await this.prisma.$executeRaw`UPDATE "CPEntregaDocumento" SET "tipoId" = ${tipoId}, "documentoId" = ${documentoId} WHERE "id" = ${entregaId}`;
    return documentoId;
  }

  /** Lo entregado y aprobado pasa a ser la versión vigente; la anterior queda en «Versiones anteriores». */
  async aplicarAprobacion(plan: NonNullable<Awaited<ReturnType<DocumentosService['planDeAprobacion']>>>, aprobadoPor: string | null) {
    let driveId: string | null = null;
    let archivoNombre: string | null = null;
    let archivoMime: string | null = null;
    if (plan.origen === 'ARCHIVO' && plan.url) {
      driveId = extraerIdDrive(plan.url);
      if (driveId) {
        try {
          const meta = await this.drive.getFileMetadata(driveId);
          archivoNombre = meta.name;
          archivoMime = meta.mimeType;
        } catch (err) {
          this.logger.warn(`No se pudo leer el nombre del archivo entregado ${driveId}: ${(err as Error).message}`);
        }
      }
    }
    const enlace = plan.origen === 'ENLACE' ? plan.url : plan.origen === 'ARCHIVO' && !driveId ? plan.url : null;
    const nota = plan.origen === 'NOTA' ? plan.nota : null;
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE "DocVersion" SET "esActual" = false WHERE "documentoId" = ${plan.documentoId} AND "companyId" = ${plan.companyId}`;
      const nueva = await tx.$queryRaw<{ id: number }[]>`
        INSERT INTO "DocVersion"
          ("documentoId", "companyId", "numero", "emitidoEl", "venceEl", "archivoNombre", "archivoMime", "driveFileId", "driveUrl",
           "enlace", "nota", "pedidoId", "subidoPorNombre", "esActual")
        VALUES (${plan.documentoId}, ${plan.companyId}, ${plan.numero}::text, ${plan.emitidoEl}::date, ${plan.venceEl}::date,
                ${archivoNombre ?? (driveId ? 'Archivo entregado' : null)}::text, ${archivoMime}::text, ${driveId}::text, ${driveId ? plan.url : null}::text,
                ${enlace}::text, ${nota}::text, ${plan.entregaId}, ${plan.entregadoPorNombre ?? aprobadoPor}::text, true)
        RETURNING "id"`;
      await tx.$executeRaw`
        UPDATE "DocDocumento" SET "numero" = ${plan.numero}::text, "emitidoEl" = ${plan.emitidoEl}::date, "venceEl" = ${plan.venceEl}::date,
          "hitosAvisados" = ARRAY[]::text[], "archivado" = false, "updatedAt" = now()
        WHERE "id" = ${plan.documentoId} AND "companyId" = ${plan.companyId}`;
      await tx.$executeRaw`UPDATE "CPEntregaDocumento" SET "versionId" = ${nueva[0]?.id ?? null}::int WHERE "id" = ${plan.entregaId}`;
      await this.sincronizarArma(tx, plan.companyId, { alcance: plan.alcance, armaId: plan.armaId, numero: plan.numero, venceEl: plan.venceEl });
    });
  }

  /** La versión de un documento vigente (para «Usar el vigente»): sale solo si es de la empresa. */
  async versionDeEmpresa(companyId: number, versionId: number) {
    const filas = await this.prisma.$queryRaw<
      { id: number; documentoId: number; tipoId: number; archivoNombre: string | null; archivoMime: string | null; driveFileId: string | null; enlace: string | null; nota: string | null }[]
    >`
      SELECT v."id", v."documentoId", d."tipoId", v."archivoNombre", v."archivoMime", v."driveFileId", v."enlace", v."nota"
      FROM "DocVersion" v JOIN "DocDocumento" d ON d."id" = v."documentoId"
      WHERE v."id" = ${versionId} AND v."companyId" = ${companyId} AND d."companyId" = ${companyId}`;
    const v = filas[0];
    if (!v) throw new BadRequestException('Ese documento vigente ya no está disponible. Elige otro.');
    return v;
  }

  /** Un pedido de un tipo de documento: el tipo debe ser de la empresa. */
  async tipoDePedido(companyId: number, tipoId: number) {
    const t = await this.tipoDeEmpresa(companyId, tipoId);
    if (!t.activo) throw new BadRequestException('Ese tipo de documento está desactivado. Elige otro.');
    return { id: t.id, nombre: t.nombre, exigeArchivo: t.exigeArchivo };
  }

  /** A qué aplica un pedido (Nuevo unificado): comprueba provincia, entidad o arma de la empresa, igual que un documento. */
  async destinoDePedido(
    companyId: number,
    alcance: AlcanceDocumento,
    d: { provincia?: string | null; entidadId?: number | null; armaId?: number | null },
  ) {
    return this.resolverDestino(companyId, alcance, d);
  }

  /**
   * Un pedido con tipo queda en la biblioteca: se usa el documento de ese tipo y a qué aplica que ya existe o se crea uno
   * sin versión (sale como «pedido, esperando entrega»). Al aprobar lo entregado pasa a ser su versión vigente.
   */
  async documentoParaPedido(
    companyId: number,
    tipoId: number,
    alcance: AlcanceDocumento,
    destino: { provincia: string | null; entidadId: number | null; entidadNombre: string | null; armaId: number | null; armaSerie: string | null },
    nombre: string,
    creadoPor: string | null,
  ): Promise<number> {
    const candidatos = await this.prisma.$queryRaw<{ id: number; nombre: string | null; provincia: string | null; entidadId: number | null; armaId: number | null }[]>`
      SELECT "id", "nombre", "provincia", "entidadId", "armaId" FROM "DocDocumento"
      WHERE "companyId" = ${companyId} AND "tipoId" = ${tipoId} AND "alcance" = ${alcance} AND "archivado" = false
      ORDER BY "id"`;
    const mismoDestino = candidatos.filter((f) =>
      alcance === 'PROVINCIA' ? !!f.provincia && !!destino.provincia && claveTexto(f.provincia) === claveTexto(destino.provincia)
        : alcance === 'ENTIDAD' ? f.entidadId === destino.entidadId
          : alcance === 'ARMA' ? f.armaId === destino.armaId
            : true);
    // Solo se reusa el documento con el MISMO título (es su renovación). Antes caía en el primero del tipo y el aprobado
    // quedaba con el nombre de un documento viejo y como «Renovación» (2026-12-21).
    const igual = mismoDestino.find((f) => claveTexto(f.nombre ?? '') === claveTexto(nombre));
    if (igual) return igual.id;
    const filas = await this.prisma.$queryRaw<{ id: number }[]>`
      INSERT INTO "DocDocumento" ("companyId", "tipoId", "nombre", "alcance", "provincia", "entidadId", "entidadNombre", "armaId", "armaSerie", "creadoPorNombre")
      VALUES (${companyId}, ${tipoId}, ${nombre}::text, ${alcance}, ${destino.provincia}::text, ${destino.entidadId}::int,
              ${destino.entidadNombre}::text, ${destino.armaId}::int, ${destino.armaSerie}::text, ${creadoPor}::text)
      RETURNING "id"`;
    const id = filas[0]?.id;
    if (!id) throw new BadRequestException('No se pudo guardar el pedido. Inténtalo de nuevo.');
    return id;
  }

  /** «Renovar»: el documento debe ser de la empresa y no tener ya un pedido de renovación abierto. */
  async documentoParaRenovar(companyId: number, documentoId: number) {
    const f = await this.filaDocumento(companyId, documentoId);
    if (f.enRenovacion) throw new BadRequestException('Este documento ya tiene un pedido de renovación abierto.');
    return { id: f.id, tipoId: f.tipoId, nombre: nombreDeDocumento({ tipoNombre: f.tipoNombre, nombre: f.nombre }), aplicaA: destinoDeDocumento(f) };
  }

  /** Los bytes de un archivo ya guardado en Drive (para copiarlo a la carpeta del mes de una entidad). */
  async bytesDeDrive(driveFileId: string): Promise<Buffer> {
    try {
      return await this.drive.downloadFileBuffer(driveFileId);
    } catch (err) {
      throw this.errorDeDrive(err, 'No se pudo leer el archivo del documento vigente en Google Drive. Inténtalo de nuevo.');
    }
  }

  // ───────────────────────────── Por provincia ─────────────────────────────

  /**
   * Una fila por provincia con puestos activos (contratos activos, públicos y privados), con una columna por cada tipo que
   * aplica a Provincia (ver `permisosDeProvincia`). Gris: hay puestos cuya entidad no tiene provincia.
   */
  async porProvincia(companyId: number) {
    await this.asegurarCatalogo(companyId);
    const hoy = hoyEcuador();
    const tipos = await this.prisma.$queryRaw<{ id: number; nombre: string; desdePuestos: number | null; cubreATipoId: number | null }[]>`
      SELECT "id", "nombre", "desdePuestos", "cubreATipoId" FROM "DocTipo"
      WHERE "companyId" = ${companyId} AND "activo" = true AND "alcance" = 'PROVINCIA'
      ORDER BY "id"`;
    const puestos = await this.prisma.$queryRaw<{ provincia: string | null; puestos: number; privados: number }[]>`
      SELECT e."provincia" AS "provincia", count(*)::int AS "puestos", (count(*) FILTER (WHERE e."tipo" = 'PRIVADA'))::int AS "privados"
      FROM "CPPuestoServicio" ps
      JOIN "CPContrato" c ON c."id" = ps."contratoId" AND c."companyId" = ${companyId}
      JOIN "CPEntidadPublica" e ON e."id" = c."entidadId"
      WHERE ps."companyId" = ${companyId} AND c."estado" = 'ACTIVO'
      GROUP BY e."provincia"`;
    const docs = (await this.filasActivas(companyId, hoy)).filter((p) => p.alcance === 'PROVINCIA');
    const vigente = (e: EstadoDocumento) => e === 'VIGENTE' || e === 'POR_RENOVAR' || e === 'SIN_VENCIMIENTO';
    const resumen = (p: (typeof docs)[number]) => ({ id: p.id, estado: p.estado, venceEl: p.venceEl, dias: p.dias });
    const mejor = (lista: typeof docs) =>
      [...lista].sort((a, b) => (vigente(b.estado) ? 1 : 0) - (vigente(a.estado) ? 1 : 0) || (b.venceEl ?? '').localeCompare(a.venceEl ?? ''))[0];

    // Se juntan por provincia sin distinguir mayúsculas ni tildes («Manabí» = «MANABI»).
    const grupos = new Map<string, { provincia: string; puestos: number; privados: number }>();
    for (const f of puestos) {
      const nombre = f.provincia?.trim() ?? '';
      const clave = nombre ? claveTexto(nombre) : '';
      const actual = grupos.get(clave);
      if (actual) {
        actual.puestos += f.puestos;
        actual.privados += f.privados ?? 0;
      } else grupos.set(clave, { provincia: nombre, puestos: f.puestos, privados: f.privados ?? 0 });
    }

    const orden = { ROJO: 0, AMARILLO: 1, GRIS: 2, VERDE: 3 } as const;
    const filas = [...grupos.entries()].map(([clave, g]) => {
      const base = { puestos: g.puestos, puestosPrivados: g.privados };
      if (!clave) {
        return { ...base, provincia: 'Sin provincia', nivel: 'GRIS' as const, mensaje: 'Falta indicar la provincia de la entidad de estos contratos.', permisos: {}, faltan: [] as number[] };
      }
      const delaProvincia = docs.filter((p) => p.provincia && claveTexto(p.provincia) === clave);
      const permisos: Record<number, ReturnType<typeof resumen>> = {};
      for (const t of tipos) {
        const d = mejor(delaProvincia.filter((p) => p.tipoId === t.id));
        if (d) permisos[t.id] = resumen(d);
      }
      const vigentes = new Set(tipos.filter((t) => permisos[t.id] && vigente(permisos[t.id].estado)).map((t) => t.id));
      const { nivel, faltan } = permisosDeProvincia(tipos, vigentes, g.puestos);
      const mensaje = faltan.length
        ? `Falta: ${tipos.filter((t) => faltan.includes(t.id)).map((t) => (permisos[t.id] ? `${t.nombre} (vencido)` : t.nombre)).join(', ')}.`
        : 'Permisos al día.';
      return { ...base, provincia: g.provincia, nivel, mensaje, permisos, faltan };
    });
    filas.sort((a, b) => orden[a.nivel] - orden[b.nivel] || b.puestos - a.puestos || a.provincia.localeCompare(b.provincia));
    return { tipos, filas };
  }

  // ───────────────────────────── Resumen (tarjeta del Dashboard de CP) ─────────────────────────────

  async resumen(companyId: number) {
    await this.asegurarCatalogo(companyId);
    const documentos = await this.filasActivas(companyId, hoyEcuador());
    const faltantes = await this.tiposFaltantes(companyId, documentos);
    const provincias = await this.porProvincia(companyId);
    const urgentes = documentos
      .filter((p) => p.estado === 'VENCIDO' || p.estado === 'POR_RENOVAR')
      .sort((a, b) => (a.dias ?? 0) - (b.dias ?? 0))
      .slice(0, 5)
      .map((p) => ({ id: p.id, nombre: p.nombre, aplicaA: p.aplicaA, estado: p.estado, dias: p.dias, venceEl: p.venceEl, enRenovacion: p.enRenovacion }));
    return {
      vencidos: documentos.filter((p) => p.estado === 'VENCIDO').length,
      porRenovar: documentos.filter((p) => p.estado === 'POR_RENOVAR').length,
      faltan: faltantes.length,
      enRenovacion: documentos.filter((p) => p.enRenovacion).length,
      provinciasEnRojo: provincias.filas.filter((f) => f.nivel === 'ROJO').length,
      provinciasEnAmarillo: provincias.filas.filter((f) => f.nivel === 'AMARILLO').length,
      urgentes,
    };
  }

  // ───────────────────────────── Drive ─────────────────────────────

  private async asegurarSubcarpeta(parentId: string, nombre: string): Promise<string> {
    const existente = await this.drive.findChildFolderByName(parentId, nombre);
    return existente?.id ?? this.drive.createSubfolder(parentId, nombre);
  }

  /** Sin credenciales de Drive el mensaje es corto y dice qué hacer; cualquier otro fallo se registra y se responde corto. */
  private errorDeDrive(err: unknown, mensajeGeneral: string): HttpException {
    const texto = (err as Error)?.message ?? '';
    if (/Google Drive no configurado/i.test(texto)) return new ServiceUnavailableException(MENSAJE_SIN_DRIVE);
    if (err instanceof HttpException) return err;
    this.logger.error(`${mensajeGeneral} (${texto})`);
    return new ServiceUnavailableException(mensajeGeneral);
  }

  /**
   * El archivo va a la carpeta única de Contratación Pública (la misma de las entregas), dentro de «Documentación de la
   * empresa»: «General», la provincia, la entidad o «Armas». Sin carpeta configurada o sin credenciales de Drive se dice con
   * un mensaje claro y corto (queda el enlace o la nota como alternativa).
   */
  private async subirADrive(
    companyId: number,
    nombre: string,
    alcance: AlcanceDocumento,
    destino: { provincia: string | null; entidadNombre: string | null },
    archivo: ArchivoSubido,
  ) {
    const tipoArchivo = tipoRealDeArchivo(archivo.buffer);
    if (!tipoArchivo) throw new BadRequestException('Sube el documento en PDF, JPG o PNG.');
    const original = nombreOriginalLimpio(archivo.originalname, tipoArchivo.ext);
    try {
      const raiz = await this.drive.getConfig(companyId, DRIVE_FOLDER_TYPE_ENTREGAS);
      if (!raiz?.driveFolderId) {
        throw new BadRequestException(
          'Aún no se configuró la carpeta de Google Drive de Contratación Pública. Pide que la configuren, o pega un enlace al documento.',
        );
      }
      const subcarpeta =
        alcance === 'PROVINCIA' && destino.provincia ? nombreCarpeta(destino.provincia)
        : alcance === 'ENTIDAD' && destino.entidadNombre ? nombreCarpeta(destino.entidadNombre)
        : alcance === 'ARMA' ? SUBCARPETA_ARMAS
        : SUBCARPETA_GENERAL;
      const base = await this.asegurarSubcarpeta(raiz.driveFolderId, NOMBRE_CARPETA_EMPRESA);
      const carpeta = await this.asegurarSubcarpeta(base, subcarpeta);
      const { id, url } = await this.drive.uploadFile(carpeta, archivo.buffer, `${nombreCarpeta(nombre)} - ${hoyEcuador()} - ${original}`, tipoArchivo.mime);
      return { id, url, mime: tipoArchivo.mime, nombre: original };
    } catch (err) {
      throw this.errorDeDrive(err, 'No se pudo guardar el archivo en Google Drive. Inténtalo de nuevo en un momento, o pega un enlace.');
    }
  }

  /** El archivo (el vigente o el de una versión anterior) leído de Drive: el navegador no tiene acceso directo. */
  async archivo(companyId: number, id: number, versionId?: number): Promise<ArchivoDescargable> {
    await this.filaDocumento(companyId, id);
    const filas = await this.prisma.$queryRaw<{ driveFileId: string | null; archivoNombre: string | null; archivoMime: string | null }[]>`
      SELECT "driveFileId", "archivoNombre", "archivoMime" FROM "DocVersion"
      WHERE "documentoId" = ${id} AND "companyId" = ${companyId}
        AND (${versionId ?? null}::int IS NULL AND "esActual" OR "id" = ${versionId ?? null}::int)
      ORDER BY "id" DESC LIMIT 1`;
    const v = filas[0];
    if (!v?.driveFileId) throw new NotFoundException('Este documento no tiene archivo guardado (puede ser un enlace o una nota).');
    try {
      const meta = await this.drive.getFileMetadata(v.driveFileId);
      if (meta.trashed) throw new NotFoundException('El archivo ya no está en Google Drive (se envió a la papelera).');
      if (meta.size !== null && meta.size > TAMANO_MAXIMO_VISTA) {
        throw new BadRequestException('El archivo es demasiado grande para mostrarlo aquí.');
      }
      const buffer = await this.drive.downloadFileBuffer(v.driveFileId);
      return { buffer, mime: v.archivoMime || meta.mimeType || 'application/octet-stream', nombre: v.archivoNombre ?? 'documento' };
    } catch (err) {
      throw this.errorDeDrive(err, 'No se pudo abrir el archivo desde Google Drive. Inténtalo de nuevo.');
    }
  }
}

/** El id de un archivo de Drive a partir de su enlace (`/file/d/<id>/view` o `?id=<id>`); null si no es de Drive. */
export function extraerIdDrive(url: string): string | null {
  const m = /\/d\/([\w-]{10,})/.exec(url) ?? /[?&]id=([\w-]{10,})/.exec(url);
  return m?.[1] ?? null;
}
