import { randomUUID } from 'crypto';
import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PermissionsService } from '../permissions/permissions.service';
import { CustodiaArchivosService } from './custodia-archivos.storage';
import {
  CATEGORIAS_BASE,
  MAX_ARCHIVO_PROCEDIMIENTO_BYTES,
  claveProcedimiento,
  hitoDeVencimiento,
  leerDatosProcedimiento,
  nombreOriginalLimpio,
  textoAvisoVencimiento,
  tipoRealDeArchivo,
  type HitoVencimiento,
} from './custodias-procedimientos.util';

export const ENLACE_PROCEDIMIENTOS = '/custodias/procedimientos';
const HOY_ECUADOR = `(now() AT TIME ZONE 'America/Guayaquil')::date`;

export interface ArchivoSubido {
  buffer: Buffer;
  originalname: string;
  mimetype?: string;
}

/** Lo que la oficina ve de cada documento. */
export interface ProcedimientoOficina {
  id: number;
  titulo: string;
  categoria: string;
  descripcion: string | null;
  texto: string | null;
  tieneArchivo: boolean;
  archivoNombre: string | null;
  archivoTipo: string | null;
  archivoTamano: number | null;
  visibleCustodios: boolean;
  visibleClientes: boolean;
  venceEl: string | null;
  diasParaVencer: number | null;
  archivado: boolean;
  version: number;
  creadoPor: string | null;
  creadoEn: string;
  actualizadoEn: string;
}

/** Lo que el celular del custodio ve: nada de quién lo subió ni de a quién más se muestra. */
export interface ProcedimientoCampo {
  id: number;
  titulo: string;
  categoria: string;
  descripcion: string | null;
  texto: string | null;
  tieneArchivo: boolean;
  archivoNombre: string | null;
  archivoTipo: string | null;
  archivoTamano: number | null;
  venceEl: string | null;
  version: number;
  actualizadoEn: string;
}

interface FilaProcedimiento {
  id: number;
  companyId: number;
  titulo: string;
  categoria: string;
  descripcion: string | null;
  texto: string | null;
  archivoClave: string | null;
  archivoNombre: string | null;
  archivoTipo: string | null;
  archivoTamano: number | null;
  visibleCustodios: boolean;
  visibleClientes: boolean;
  venceEl: string | null;
  diasParaVencer: number | null;
  archivado: boolean;
  version: number;
  creadoPor: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ArchivoDescargable {
  buffer: Buffer;
  nombre: string;
  mime: string;
  version: number;
}

/** Documentos informativos de Custodias (permisos, procedimientos, instructivos): oficina, celular y avisos de vencimiento. */
@Injectable()
export class CustodiasProcedimientosService {
  private readonly logger = new Logger(CustodiasProcedimientosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly archivos: CustodiaArchivosService,
    private readonly notificaciones: NotificationsService,
    private readonly permissions: PermissionsService,
  ) {}

  // Las columnas de siempre; `venceEl` va como texto para evitar los corrimientos de zona horaria de las fechas.
  private readonly columnas = `p."id", p."companyId", p."titulo", p."categoria", p."descripcion", p."texto",
    p."archivoClave", p."archivoNombre", p."archivoTipo", p."archivoTamano", p."visibleCustodios", p."visibleClientes",
    to_char(p."venceEl", 'YYYY-MM-DD') AS "venceEl",
    CASE WHEN p."venceEl" IS NULL THEN NULL ELSE (p."venceEl" - ${HOY_ECUADOR})::int END AS "diasParaVencer",
    p."archivado", p."version", p."createdAt", p."updatedAt",
    (SELECT u."fullName" FROM "User" u WHERE u."id" = p."createdBy") AS "creadoPor"`;

  private aOficina(f: FilaProcedimiento): ProcedimientoOficina {
    return {
      id: f.id,
      titulo: f.titulo,
      categoria: f.categoria,
      descripcion: f.descripcion,
      texto: f.texto,
      tieneArchivo: !!f.archivoClave,
      archivoNombre: f.archivoNombre,
      archivoTipo: f.archivoTipo,
      archivoTamano: f.archivoTamano,
      visibleCustodios: f.visibleCustodios,
      visibleClientes: f.visibleClientes,
      venceEl: f.venceEl,
      diasParaVencer: f.diasParaVencer,
      archivado: f.archivado,
      version: f.version,
      creadoPor: f.creadoPor,
      creadoEn: f.createdAt.toISOString(),
      actualizadoEn: f.updatedAt.toISOString(),
    };
  }

  private async fila(
    companyId: number,
    id: number,
  ): Promise<FilaProcedimiento> {
    const f = await this.prisma.$queryRawUnsafe<FilaProcedimiento[]>(
      `SELECT ${this.columnas} FROM "CustodiaProcedimiento" p WHERE p."id" = $1 AND p."companyId" = $2`,
      id,
      companyId,
    );
    if (!f[0]) throw new NotFoundException('No se encontró el documento.');
    return f[0];
  }

  // ───────────────────────────── Oficina ─────────────────────────────

  categorias() {
    return [...CATEGORIAS_BASE];
  }

  async listar(
    companyId: number,
    incluirArchivados: boolean,
  ): Promise<ProcedimientoOficina[]> {
    const f = await this.prisma.$queryRawUnsafe<FilaProcedimiento[]>(
      `SELECT ${this.columnas} FROM "CustodiaProcedimiento" p
       WHERE p."companyId" = $1 ${incluirArchivados ? '' : 'AND p."archivado" = false'}
       ORDER BY p."archivado" ASC, p."updatedAt" DESC, p."id" DESC`,
      companyId,
    );
    return f.map((x) => this.aOficina(x));
  }

  /** Valida el archivo subido (tamaño y tipo real) y lo guarda. Devuelve lo que se anota en la tabla. */
  private async guardarArchivo(companyId: number, archivo: ArchivoSubido) {
    if (!archivo.buffer?.length)
      throw new BadRequestException('El archivo está vacío.');
    if (archivo.buffer.length > MAX_ARCHIVO_PROCEDIMIENTO_BYTES) {
      throw new BadRequestException(
        'El archivo pesa más de 10 MB. Reduce su tamaño e inténtalo de nuevo.',
      );
    }
    const tipo = tipoRealDeArchivo(archivo.buffer);
    if (!tipo)
      throw new BadRequestException('Solo se aceptan archivos PDF, JPG o PNG.');
    const clave = claveProcedimiento(companyId, randomUUID(), tipo.ext);
    try {
      await this.archivos.guardar(clave, archivo.buffer, tipo.mime);
    } catch (err) {
      this.logger.error(
        `No se pudo guardar el documento ${clave}: ${(err as Error).message}`,
      );
      throw new BadRequestException(
        'No se pudo guardar el archivo. Inténtalo de nuevo en un momento.',
      );
    }
    return {
      clave,
      nombre: nombreOriginalLimpio(archivo.originalname, tipo.ext),
      tipo: tipo.mime,
      tamano: archivo.buffer.length,
    };
  }

  private async borrarSilencioso(clave: string) {
    try {
      await this.archivos.borrar(clave);
    } catch {
      /* un archivo suelto no estorba; ya se avisó en el registro */
    }
  }

  async crear(
    companyId: number,
    userId: number,
    body: Record<string, unknown> | undefined,
    archivo?: ArchivoSubido,
  ) {
    const d = leerDatosProcedimiento(body, true);
    if (!archivo && !d.texto)
      throw new BadRequestException(
        'Sube un archivo o escribe el texto del documento.',
      );
    const guardado = archivo
      ? await this.guardarArchivo(companyId, archivo)
      : null;
    try {
      const f = await this.prisma.$queryRaw<{ id: number }[]>`
        INSERT INTO "CustodiaProcedimiento"
          ("companyId", "titulo", "categoria", "descripcion", "texto", "archivoClave", "archivoNombre", "archivoTipo",
           "archivoTamano", "visibleCustodios", "visibleClientes", "venceEl", "createdBy")
        VALUES (${companyId}, ${d.titulo}, ${d.categoria}, ${d.descripcion ?? null}, ${d.texto ?? null},
                ${guardado?.clave ?? null}, ${guardado?.nombre ?? null}, ${guardado?.tipo ?? null},
                ${guardado?.tamano ?? null}, ${d.visibleCustodios ?? false}, ${d.visibleClientes ?? false},
                ${d.venceEl ?? null}::date, ${userId})
        RETURNING "id"`;
      return this.aOficina(await this.fila(companyId, f[0].id));
    } catch (err) {
      if (guardado) await this.borrarSilencioso(guardado.clave);
      throw err;
    }
  }

  async actualizar(
    companyId: number,
    id: number,
    body: Record<string, unknown> | undefined,
  ) {
    const actual = await this.fila(companyId, id);
    const d = leerDatosProcedimiento(body, false);
    const textoFinal = d.texto !== undefined ? d.texto : actual.texto;
    if (!actual.archivoClave && !textoFinal) {
      throw new BadRequestException(
        'El documento necesita un archivo o un texto.',
      );
    }
    // Si cambia la fecha de vencimiento, los avisos ya enviados dejan de valer.
    const cambiaFecha = d.venceEl !== undefined && d.venceEl !== actual.venceEl;
    await this.prisma.$executeRaw`
      UPDATE "CustodiaProcedimiento" SET
        "titulo" = ${d.titulo ?? actual.titulo},
        "categoria" = ${d.categoria ?? actual.categoria},
        "descripcion" = ${d.descripcion !== undefined ? d.descripcion : actual.descripcion},
        "texto" = ${textoFinal},
        "visibleCustodios" = ${d.visibleCustodios ?? actual.visibleCustodios},
        "visibleClientes" = ${d.visibleClientes ?? actual.visibleClientes},
        "venceEl" = ${d.venceEl !== undefined ? d.venceEl : actual.venceEl}::date,
        "notificadoHitos" = CASE WHEN ${cambiaFecha} THEN '{}'::text[] ELSE "notificadoHitos" END,
        "updatedAt" = now()
      WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return this.aOficina(await this.fila(companyId, id));
  }

  /** El archivo anterior pasa al historial con su número de versión y el documento sube a la siguiente. */
  async reemplazarArchivo(
    companyId: number,
    userId: number,
    id: number,
    archivo: ArchivoSubido | undefined,
  ) {
    if (!archivo) throw new BadRequestException('Elige el archivo nuevo.');
    const actual = await this.fila(companyId, id);
    const guardado = await this.guardarArchivo(companyId, archivo);
    try {
      await this.prisma.$transaction(async (tx) => {
        if (actual.archivoClave) {
          await tx.$executeRaw`
            INSERT INTO "CustodiaProcedimientoVersion"
              ("procedimientoId", "version", "archivoClave", "archivoNombre", "archivoTipo", "archivoTamano", "reemplazadoPor")
            VALUES (${id}, ${actual.version}, ${actual.archivoClave}, ${actual.archivoNombre}, ${actual.archivoTipo},
                    ${actual.archivoTamano}, ${userId})`;
        }
        await tx.$executeRaw`
          UPDATE "CustodiaProcedimiento" SET
            "archivoClave" = ${guardado.clave}, "archivoNombre" = ${guardado.nombre}, "archivoTipo" = ${guardado.tipo},
            "archivoTamano" = ${guardado.tamano}, "version" = "version" + 1, "updatedAt" = now()
          WHERE "id" = ${id} AND "companyId" = ${companyId}`;
      });
    } catch (err) {
      await this.borrarSilencioso(guardado.clave);
      throw err;
    }
    return this.aOficina(await this.fila(companyId, id));
  }

  async archivar(companyId: number, id: number, archivado: boolean) {
    await this.fila(companyId, id);
    await this.prisma.$executeRaw`
      UPDATE "CustodiaProcedimiento" SET "archivado" = ${archivado}, "updatedAt" = now()
      WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return this.aOficina(await this.fila(companyId, id));
  }

  async historial(companyId: number, id: number) {
    const actual = await this.fila(companyId, id);
    const filas = await this.prisma.$queryRaw<
      {
        version: number;
        archivoNombre: string | null;
        archivoTipo: string | null;
        archivoTamano: number | null;
        reemplazadoEn: Date;
        reemplazadoPor: string | null;
      }[]
    >`
      SELECT v."version", v."archivoNombre", v."archivoTipo", v."archivoTamano", v."reemplazadoEn",
             (SELECT u."fullName" FROM "User" u WHERE u."id" = v."reemplazadoPor") AS "reemplazadoPor"
      FROM "CustodiaProcedimientoVersion" v
      WHERE v."procedimientoId" = ${id}
      ORDER BY v."version" DESC`;
    return {
      actual: {
        version: actual.version,
        archivoNombre: actual.archivoNombre,
        archivoTamano: actual.archivoTamano,
      },
      versiones: filas.map((v) => ({
        version: v.version,
        archivoNombre: v.archivoNombre,
        archivoTipo: v.archivoTipo,
        archivoTamano: v.archivoTamano,
        reemplazadoEn: v.reemplazadoEn.toISOString(),
        reemplazadoPor: v.reemplazadoPor,
      })),
    };
  }

  /** El archivo actual de un documento, o el de una versión anterior si se indica `version`. */
  async archivo(
    companyId: number,
    id: number,
    version?: number,
  ): Promise<ArchivoDescargable> {
    const f = await this.fila(companyId, id);
    let clave = f.archivoClave;
    let nombre = f.archivoNombre;
    let mime = f.archivoTipo;
    let num = f.version;
    if (version !== undefined && version !== f.version) {
      const v = await this.prisma.$queryRaw<
        {
          archivoClave: string | null;
          archivoNombre: string | null;
          archivoTipo: string | null;
        }[]
      >`
        SELECT "archivoClave", "archivoNombre", "archivoTipo" FROM "CustodiaProcedimientoVersion"
        WHERE "procedimientoId" = ${id} AND "version" = ${version} ORDER BY "id" DESC LIMIT 1`;
      if (!v[0])
        throw new NotFoundException(
          'No se encontró esa versión del documento.',
        );
      clave = v[0].archivoClave;
      nombre = v[0].archivoNombre;
      mime = v[0].archivoTipo;
      num = version;
    }
    return this.leerArchivo(clave, nombre, mime, num);
  }

  private async leerArchivo(
    clave: string | null,
    nombre: string | null,
    mime: string | null,
    version: number,
  ): Promise<ArchivoDescargable> {
    if (!clave) throw new NotFoundException('Este documento no tiene archivo.');
    let buffer: Buffer | null = null;
    try {
      buffer = await this.archivos.leer(
        clave,
        mime ?? 'application/octet-stream',
      );
    } catch (err) {
      this.logger.error(
        `No se pudo leer el documento ${clave}: ${(err as Error).message}`,
      );
      throw new BadRequestException(
        'No se pudo abrir el archivo ahora. Inténtalo de nuevo en un momento.',
      );
    }
    if (!buffer)
      throw new NotFoundException('El archivo ya no está disponible.');
    return {
      buffer,
      nombre: nombre ?? 'documento',
      mime: mime ?? 'application/octet-stream',
      version,
    };
  }

  // ───────────────────────────── Celular del custodio ─────────────────────────────

  /** Solo lo visible para custodios y no archivado. */
  async listarParaCampo(companyId: number): Promise<ProcedimientoCampo[]> {
    const f = await this.prisma.$queryRawUnsafe<FilaProcedimiento[]>(
      `SELECT ${this.columnas} FROM "CustodiaProcedimiento" p
       WHERE p."companyId" = $1 AND p."visibleCustodios" = true AND p."archivado" = false
       ORDER BY lower(p."categoria") ASC, lower(p."titulo") ASC, p."id" ASC`,
      companyId,
    );
    return f.map((x) => ({
      id: x.id,
      titulo: x.titulo,
      categoria: x.categoria,
      descripcion: x.descripcion,
      texto: x.texto,
      tieneArchivo: !!x.archivoClave,
      archivoNombre: x.archivoNombre,
      archivoTipo: x.archivoTipo,
      archivoTamano: x.archivoTamano,
      venceEl: x.venceEl,
      version: x.version,
      actualizadoEn: x.updatedAt.toISOString(),
    }));
  }

  async archivoParaCampo(
    companyId: number,
    id: number,
  ): Promise<ArchivoDescargable> {
    const f = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "CustodiaProcedimiento"
      WHERE "id" = ${id} AND "companyId" = ${companyId} AND "visibleCustodios" = true AND "archivado" = false`;
    if (!f[0])
      throw new NotFoundException('Ese documento ya no está disponible.');
    return this.archivo(companyId, id);
  }

  // ───────────────────────────── Avisos de vencimiento (Cloud Scheduler) ─────────────────────────────

  /**
   * Revisa los documentos no archivados con fecha de vencimiento y avisa en la app a quienes pueden escribir en
   * Operaciones, UNA vez por documento y hito (a 30 días o menos, a 7 o menos, hoy y vencido). Con `dryRun` solo calcula.
   */
  async procesarVencimientos(opciones: { dryRun: boolean }) {
    const filas = await this.prisma.$queryRaw<
      {
        id: number;
        companyId: number;
        titulo: string;
        venceEl: string;
        dias: number;
        notificadoHitos: string[];
      }[]
    >`
      SELECT p."id", p."companyId", p."titulo", to_char(p."venceEl", 'YYYY-MM-DD') AS "venceEl",
             (p."venceEl" - (now() AT TIME ZONE 'America/Guayaquil')::date)::int AS "dias",
             p."notificadoHitos"
      FROM "CustodiaProcedimiento" p
      WHERE p."archivado" = false AND p."venceEl" IS NOT NULL
        AND p."venceEl" <= (now() AT TIME ZONE 'America/Guayaquil')::date + 30`;

    const pendientes: {
      id: number;
      companyId: number;
      titulo: string;
      venceEl: string;
      hito: HitoVencimiento;
    }[] = [];
    for (const f of filas) {
      const hito = hitoDeVencimiento(f.dias);
      if (hito && !(f.notificadoHitos ?? []).includes(hito)) {
        pendientes.push({
          id: f.id,
          companyId: f.companyId,
          titulo: f.titulo,
          venceEl: f.venceEl,
          hito,
        });
      }
    }

    let avisos = 0;
    let errores = 0;
    const destinosPorEmpresa = new Map<number, number[]>();
    for (const p of pendientes) {
      if (opciones.dryRun) continue;
      try {
        if (!destinosPorEmpresa.has(p.companyId)) {
          destinosPorEmpresa.set(
            p.companyId,
            await this.permissions.getCompanyUserIdsWithWriteAccess(
              p.companyId,
              'OPERACIONES',
            ),
          );
        }
        const { title, message } = textoAvisoVencimiento(
          p.titulo,
          p.venceEl,
          p.hito,
        );
        for (const userId of destinosPorEmpresa.get(p.companyId) ?? []) {
          await this.notificaciones.create({
            userId,
            companyId: p.companyId,
            title,
            message: message.slice(0, 600),
            link: ENLACE_PROCEDIMIENTOS,
          });
          avisos++;
        }
        // Se anota después de avisar: si algo falló a medias, el próximo proceso lo reintenta.
        await this.prisma.$executeRaw`
          UPDATE "CustodiaProcedimiento" SET "notificadoHitos" = array_append("notificadoHitos", ${p.hito}::text)
          WHERE "id" = ${p.id} AND NOT (${p.hito}::text = ANY("notificadoHitos"))`;
      } catch (err) {
        errores++;
        this.logger.warn(
          `No se pudo avisar del vencimiento del documento ${p.id}: ${(err as Error).message}`,
        );
      }
    }

    return {
      dryRun: opciones.dryRun,
      revisados: filas.length,
      pendientes: pendientes.map((p) => ({
        id: p.id,
        empresa: p.companyId,
        titulo: p.titulo,
        venceEl: p.venceEl,
        hito: p.hito,
      })),
      avisosEnviados: avisos,
      errores,
    };
  }
}
