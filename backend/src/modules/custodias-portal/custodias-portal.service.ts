import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CustodiaArchivosService } from '../custodias/custodia-archivos.storage';
import { CustodiasEnvioService } from '../custodias/custodias-envio.service';
import {
  CustodiasProcedimientosService,
  type ArchivoDescargable,
} from '../custodias/custodias-procedimientos.service';
import { CustodiasSeguimientoService } from '../custodias/custodias-seguimiento.service';
import {
  ETIQUETA_ROL,
  inicioDiaEcuador,
} from '../custodias/custodias-campo-seguridad.util';
import { leerJson } from '../custodias/custodias-campo.util';
import { personasDelViaje } from '../custodias/custodias-dispositivos.service';
import type { GuiaCustodia } from '../custodias/custodia-guia.types';
import {
  alcanceDelCliente,
  esEstadoViaje,
  etiquetaEventoPortal,
  mapaParaCliente,
  textoRuta,
  type ClientePortal,
} from './custodias-portal.util';

const MAX_LIMITE = 200;
const HOY_ECUADOR = `(now() AT TIME ZONE 'America/Guayaquil')::date`;

const SELECT_LISTA = {
  id: true,
  numeroGuia: true,
  tipoCustodia: true,
  estado: true,
  placa: true,
  fechaHoraSalida: true,
  fechaHoraLlegada: true,
  ciudadSalida: true,
  ciudadLlegada: true,
  direccionSalida: true,
  direccionLlegada: true,
  rutaId: true,
  guia: true,
  createdAt: true,
} satisfies Prisma.CustodiaSelect;

type FilaLista = Prisma.CustodiaGetPayload<{ select: typeof SELECT_LISTA }>;

/** Una fila de «Mis viajes». Solo lo que el cliente puede ver. */
export interface ViajePortalLista {
  id: number;
  numeroGuia: string;
  /** El número de guía o pedido del propio cliente (si lo anotó la oficina). */
  numeroGuiaCliente: string | null;
  tipo: string;
  estado: string;
  fechaHoraSalida: string | null;
  fechaHoraLlegada: string | null;
  origen: string;
  destino: string;
  /** «Guayaquil → Machala», o el nombre de la ruta; vacío si no hay dato. */
  ruta: string;
  placa: string;
  /** Cuántas fotos tiene el recorrido. */
  fotos: number;
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

const textoGuiaCliente = (guia: unknown): string | null => {
  const g =
    guia && typeof guia === 'object' && !Array.isArray(guia)
      ? (guia as GuiaCustodia)
      : null;
  const t =
    typeof g?.numeroGuiaCliente === 'string' ? g.numeroGuiaCliente.trim() : '';
  return t || null;
};

/**
 * Lo que el cliente ve de SUS viajes (2026-12-04). Toda consulta lleva `alcanceDelCliente` (empresa + cliente de la
 * sesión): un viaje que no es suyo es «no encontrado» (404), nunca «prohibido». Los datos salen con `select` explícito:
 * nada de cédulas, teléfonos, PIN, observaciones internas ni costos.
 */
@Injectable()
export class CustodiasPortalService {
  private readonly logger = new Logger(CustodiasPortalService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly envio: CustodiasEnvioService,
    private readonly seguimiento: CustodiasSeguimientoService,
    private readonly procedimientos: CustodiasProcedimientosService,
    private readonly archivos: CustodiaArchivosService,
  ) {}

  // ───────────────────────────── Alcance ─────────────────────────────

  /** El id de un viaje del cliente, o 404. Es la puerta de TODAS las rutas `viajes/:id/...`. */
  private async exigirViaje(
    c: ClientePortal,
    id: number,
  ): Promise<{ id: number; numeroGuia: string }> {
    const v = await this.prisma.custodia.findFirst({
      where: { id, ...alcanceDelCliente(c) },
      select: { id: true, numeroGuia: true },
    });
    if (!v) throw new NotFoundException('Viaje no encontrado.');
    return v;
  }

  private async contarFotos(ids: number[]): Promise<Map<number, number>> {
    if (ids.length === 0) return new Map();
    const filas = await this.prisma.$queryRaw<
      { custodiaId: number; n: number }[]
    >`
      SELECT "custodiaId", COUNT(*)::int AS "n" FROM "CustodiaFoto"
      WHERE "custodiaId" = ANY(${ids}::int[]) AND "borradaEn" IS NULL GROUP BY "custodiaId"`;
    return new Map(filas.map((f) => [f.custodiaId, f.n]));
  }

  private async nombresDeRutas(
    ids: (number | null)[],
  ): Promise<Map<number, string>> {
    const limpios = [
      ...new Set(ids.filter((i): i is number => typeof i === 'number')),
    ];
    if (limpios.length === 0) return new Map();
    const filas = await this.prisma.$queryRaw<{ id: number; nombre: string }[]>`
      SELECT "id", "nombre" FROM "CustodiaRuta" WHERE "id" = ANY(${limpios}::int[])`;
    return new Map(filas.map((f) => [f.id, f.nombre]));
  }

  private aLista(
    v: FilaLista,
    fotos: Map<number, number>,
    rutas: Map<number, string>,
  ): ViajePortalLista {
    const origen = (v.ciudadSalida || v.direccionSalida || '').trim();
    const destino = (v.ciudadLlegada || v.direccionLlegada || '').trim();
    return {
      id: v.id,
      numeroGuia: v.numeroGuia,
      numeroGuiaCliente: textoGuiaCliente(v.guia),
      tipo: String(v.tipoCustodia),
      estado: String(v.estado),
      fechaHoraSalida: iso(v.fechaHoraSalida),
      fechaHoraLlegada: iso(v.fechaHoraLlegada),
      origen,
      destino,
      ruta: textoRuta({
        rutaNombre: v.rutaId ? rutas.get(v.rutaId) : null,
        ciudadSalida: v.ciudadSalida,
        ciudadLlegada: v.ciudadLlegada,
        direccionSalida: v.direccionSalida,
        direccionLlegada: v.direccionLlegada,
      }),
      placa: (v.placa ?? '').trim(),
      fotos: fotos.get(v.id) ?? 0,
    };
  }

  // ───────────────────────────── Lista e historial ─────────────────────────────

  async listarViajes(
    c: ClientePortal,
    filtros: {
      estado?: string;
      desde?: string;
      hasta?: string;
      q?: string;
      pagina?: string;
      limite?: string;
    },
  ) {
    const where: Prisma.CustodiaWhereInput = { ...alcanceDelCliente(c) };

    if (filtros.estado) {
      if (!esEstadoViaje(filtros.estado))
        throw new BadRequestException('El estado no es válido.');
      where.estado = filtros.estado;
    }
    // Fechas de Ecuador (YYYY-MM-DD) sobre la salida (o la creación si aún no sale). `hasta` incluye todo ese día.
    const desde = filtros.desde ? inicioDiaEcuador(filtros.desde) : null;
    const hastaInicio = filtros.hasta ? inicioDiaEcuador(filtros.hasta) : null;
    if ((filtros.desde && !desde) || (filtros.hasta && !hastaInicio)) {
      throw new BadRequestException(
        'Las fechas deben tener el formato AAAA-MM-DD.',
      );
    }
    const and: Prisma.CustodiaWhereInput[] = [];
    if (desde) {
      and.push({
        OR: [
          { fechaHoraSalida: { gte: desde } },
          { fechaHoraSalida: null, createdAt: { gte: desde } },
        ],
      });
    }
    if (hastaInicio) {
      const fin = new Date(hastaInicio.getTime() + 24 * 3600_000);
      and.push({
        OR: [
          { fechaHoraSalida: { lt: fin } },
          { fechaHoraSalida: null, createdAt: { lt: fin } },
        ],
      });
    }
    const q = (filtros.q ?? '').trim().slice(0, 80);
    if (q) {
      and.push({
        OR: [
          { numeroGuia: { contains: q, mode: 'insensitive' } },
          { placa: { contains: q, mode: 'insensitive' } },
          { guia: { path: ['numeroGuiaCliente'], string_contains: q } },
        ],
      });
    }
    if (and.length) where.AND = and;

    const limite = Math.min(
      MAX_LIMITE,
      Math.max(1, Number.parseInt(filtros.limite ?? '', 10) || 50),
    );
    const pagina = Math.max(1, Number.parseInt(filtros.pagina ?? '', 10) || 1);
    const [total, filas] = await Promise.all([
      this.prisma.custodia.count({ where }),
      this.prisma.custodia.findMany({
        where,
        select: SELECT_LISTA,
        orderBy: [
          { fechaHoraSalida: { sort: 'desc', nulls: 'first' } },
          { id: 'desc' },
        ],
        skip: (pagina - 1) * limite,
        take: limite,
      }),
    ]);
    const [fotos, rutas] = await Promise.all([
      this.contarFotos(filas.map((f) => f.id)),
      this.nombresDeRutas(filas.map((f) => f.rutaId)),
    ]);
    return {
      total,
      pagina,
      limite,
      items: filas.map((f) => this.aLista(f, fotos, rutas)),
    };
  }

  // ───────────────────────────── Detalle ─────────────────────────────

  /**
   * El viaje completo para el cliente: datos del servicio, personal por nombre (SIN cédulas ni teléfonos), carga, sellos,
   * ruta y recorrido. No incluye observaciones internas, costos, celular, PIN ni alertas.
   */
  async detalleViaje(c: ClientePortal, id: number) {
    const v = await this.prisma.custodia.findFirst({
      where: { id, ...alcanceDelCliente(c) },
      select: {
        ...SELECT_LISTA,
        choferName: true,
        custodio1Name: true,
        custodio2Name: true,
        custodio3Name: true,
        custodio4Name: true,
        nombreHacienda: true,
        cantidadSacos: true,
        contenedores: true,
      },
    });
    if (!v) throw new NotFoundException('Viaje no encontrado.');

    const [fotos, rutas, eventos, rutaPuntos] = await Promise.all([
      this.contarFotos([v.id]),
      this.nombresDeRutas([v.rutaId]),
      this.prisma.$queryRaw<
        {
          tipo: string;
          novedadTipo: string | null;
          puntoNombre: string | null;
          ocurridoEn: Date;
        }[]
      >`
        SELECT "tipo", "novedadTipo", "puntoNombre", "ocurridoEn" FROM "CustodiaEvento"
        WHERE "custodiaId" = ${v.id} AND "companyId" = ${c.companyId} AND "tipo" <> 'OBSERVACION'
        ORDER BY "ocurridoEn" ASC, "id" ASC LIMIT 500`,
      v.rutaId
        ? this.prisma.$queryRaw<{ nombre: string }[]>`
            SELECT "nombre" FROM "CustodiaRutaPunto" WHERE "rutaId" = ${v.rutaId} ORDER BY "orden" ASC`
        : Promise.resolve([] as { nombre: string }[]),
    ]);

    const guia = leerJson<GuiaCustodia | null>(v.guia, null) ?? {};
    // Solo nombres: las cédulas ni siquiera se leen de la base (no están en el `select`).
    const personal = personasDelViaje(v).map((p) => ({
      rol: p.rol,
      etiqueta: ETIQUETA_ROL[p.rol],
      nombre: p.nombre,
    }));

    const recorrido = eventos
      .map((e) => ({
        tipo: e.tipo,
        etiqueta: etiquetaEventoPortal(e),
        en: e.ocurridoEn.toISOString(),
      }))
      .filter(
        (e): e is { tipo: string; etiqueta: string; en: string } =>
          !!e.etiqueta,
      );

    return {
      ...this.aLista(v, fotos, rutas),
      direccionSalida: (v.direccionSalida ?? '').trim(),
      direccionLlegada: (v.direccionLlegada ?? '').trim(),
      ciudadSalida: (v.ciudadSalida ?? '').trim(),
      ciudadLlegada: (v.ciudadLlegada ?? '').trim(),
      personal,
      carga: {
        nombreHacienda: (v.nombreHacienda ?? '').trim() || null,
        cantidadSacos: v.cantidadSacos ?? null,
        contenedores: (guia.contenedores ?? []).map((k) => ({
          numero: k.numero ?? '',
          placaCabezal: k.placaCabezal ?? '',
          choferNombre: k.choferNombre ?? '',
          guia: k.guia ?? '',
          lote: k.lote ?? '',
        })),
        haciendas: (guia.haciendas ?? []).map((h) => ({
          nombre: h.nombre ?? '',
          guia: h.guia ?? '',
          sacos: h.sacos ?? null,
        })),
        furgon: guia.furgon
          ? {
              placa: guia.furgon.placa ?? '',
              choferNombre: guia.furgon.choferNombre ?? '',
            }
          : null,
        sellos: (guia.sellos ?? [])
          .filter((s) => !s.eliminado && (s.numero ?? '').trim())
          .map((s) => ({
            tipo: s.tipo ?? '',
            numero: s.numero,
            contenedor: s.contenedor ?? null,
          })),
      },
      rutaPlaneada: v.rutaId
        ? {
            nombre: rutas.get(v.rutaId) ?? '',
            puntos: rutaPuntos.map((p) => p.nombre),
          }
        : null,
      recorrido,
    };
  }

  /** El mapa del recorrido, ya pasado por `mapaParaCliente` (sin alertas ni lectura interna). */
  async mapaViaje(c: ClientePortal, id: number) {
    await this.exigirViaje(c, id);
    const mapa = await this.seguimiento.mapa(c.companyId, id);
    return mapaParaCliente(mapa);
  }

  // ───────────────────────────── En curso ─────────────────────────────

  /**
   * Los viajes del cliente que van en camino, con su última ubicación y marcación y cuándo toca la próxima. Solo LECTURA:
   * a diferencia del monitoreo de la oficina, no genera alertas ni avisos.
   */
  async enCurso(c: ClientePortal) {
    const viajes = await this.prisma.custodia.findMany({
      where: { ...alcanceDelCliente(c), estado: 'EN_CAMINO' },
      select: SELECT_LISTA,
      orderBy: [
        { fechaHoraSalida: { sort: 'desc', nulls: 'first' } },
        { id: 'desc' },
      ],
      take: 100,
    });
    const ids = viajes.map((v) => v.id);
    const [fotos, rutas, segs, marcaciones] = await Promise.all([
      this.contarFotos(ids),
      this.nombresDeRutas(viajes.map((v) => v.rutaId)),
      ids.length
        ? this.prisma.$queryRaw<
            {
              custodiaId: number;
              proximaMarcacionEn: Date;
              ultimaLat: number | null;
              ultimaLng: number | null;
              ultimaPrecisionM: number | null;
              ultimaUbicacionEn: Date | null;
              cerradoEn: Date | null;
            }[]
          >`
            SELECT "custodiaId", "proximaMarcacionEn", "ultimaLat", "ultimaLng", "ultimaPrecisionM", "ultimaUbicacionEn", "cerradoEn"
            FROM "CustodiaSeguimiento" WHERE "custodiaId" = ANY(${ids}::int[]) AND "companyId" = ${c.companyId}`
        : Promise.resolve([]),
      ids.length
        ? this.prisma.$queryRaw<{ custodiaId: number; ocurridoEn: Date }[]>`
            SELECT DISTINCT ON ("custodiaId") "custodiaId", "ocurridoEn" FROM "CustodiaEvento"
            WHERE "custodiaId" = ANY(${ids}::int[]) AND "companyId" = ${c.companyId} AND "tipo" = 'MARCACION'
            ORDER BY "custodiaId", "ocurridoEn" DESC, "id" DESC`
        : Promise.resolve([]),
    ]);
    const segDe = new Map(segs.map((s) => [s.custodiaId, s]));
    const marcacionDe = new Map(marcaciones.map((m) => [m.custodiaId, m]));
    return {
      ahora: new Date().toISOString(),
      viajes: viajes.map((v) => {
        const s = segDe.get(v.id);
        const m = marcacionDe.get(v.id);
        return {
          ...this.aLista(v, fotos, rutas),
          ubicacion:
            s &&
            s.ultimaLat !== null &&
            s.ultimaLng !== null &&
            s.ultimaUbicacionEn
              ? {
                  lat: s.ultimaLat,
                  lng: s.ultimaLng,
                  precisionM: s.ultimaPrecisionM,
                  tomadaEn: s.ultimaUbicacionEn.toISOString(),
                }
              : null,
          ultimaMarcacionEn: m ? m.ocurridoEn.toISOString() : null,
          // Con el seguimiento cerrado no hay «próxima».
          proximaMarcacionEn:
            s && !s.cerradoEn ? s.proximaMarcacionEn.toISOString() : null,
        };
      }),
    };
  }

  // ───────────────────────────── PDF ─────────────────────────────

  /** La guía del viaje en PDF (la misma que se descarga en la oficina). */
  async guiaPdf(
    c: ClientePortal,
    id: number,
  ): Promise<{ buffer: Buffer; nombre: string }> {
    const v = await this.exigirViaje(c, id);
    try {
      const { buffer } = await this.envio.pdfDeViaje(v.id, c.companyId);
      return {
        buffer,
        nombre: `Guia-${v.numeroGuia.replace(/[^a-zA-Z0-9_.-]/g, '_')}.pdf`,
      };
    } catch (err) {
      this.logger.error(
        `No se pudo generar la guía ${v.numeroGuia} para el portal: ${(err as Error).message}`,
      );
      throw new InternalServerErrorException(
        'No se pudo generar el documento. Inténtalo de nuevo en un momento.',
      );
    }
  }

  /** El reporte de trazabilidad en PDF, sin las marcaciones no realizadas (como el envío automático). */
  async trazabilidadPdf(
    c: ClientePortal,
    id: number,
  ): Promise<{ buffer: Buffer; nombre: string }> {
    const v = await this.exigirViaje(c, id);
    try {
      const { buffer, nombreArchivo } = await this.envio.pdfDeTrazabilidad(
        v.id,
        c.companyId,
        false,
      );
      return { buffer, nombre: nombreArchivo };
    } catch (err) {
      this.logger.error(
        `No se pudo generar la trazabilidad ${v.numeroGuia} para el portal: ${(err as Error).message}`,
      );
      throw new InternalServerErrorException(
        'No se pudo generar el documento. Inténtalo de nuevo en un momento.',
      );
    }
  }

  // ───────────────────────────── Fotos ─────────────────────────────

  async fotos(c: ClientePortal, id: number) {
    await this.exigirViaje(c, id);
    const filas = await this.prisma.$queryRaw<
      {
        id: number;
        momento: string;
        puntoNombre: string | null;
        etiqueta: string | null;
        comentario: string | null;
        tomadaEn: Date;
      }[]
    >`
      SELECT f."id", f."momento", COALESCE(p."nombre", e."puntoNombre") AS "puntoNombre", f."etiqueta", f."comentario", f."tomadaEn"
      FROM "CustodiaFoto" f
      LEFT JOIN "CustodiaRutaPunto" p ON p."id" = f."puntoId"
      LEFT JOIN "CustodiaEvento" e ON e."clientUuid" = f."eventoUuid" AND e."custodiaId" = f."custodiaId"
      WHERE f."custodiaId" = ${id} AND f."companyId" = ${c.companyId} AND f."borradaEn" IS NULL
      ORDER BY f."tomadaEn" ASC, f."id" ASC LIMIT 500`;
    return filas.map((f) => ({
      id: f.id,
      momento: f.momento,
      puntoNombre: f.puntoNombre,
      etiqueta: f.etiqueta,
      comentario: f.comentario,
      tomadaEn: f.tomadaEn.toISOString(),
    }));
  }

  /** La foto (o su miniatura) en JPEG. La foto debe ser de ESE viaje y el viaje del cliente. */
  async imagenFoto(
    c: ClientePortal,
    id: number,
    fotoId: number,
    miniatura: boolean,
  ): Promise<Buffer> {
    await this.exigirViaje(c, id);
    const f = await this.prisma.$queryRaw<
      { claveArchivo: string; claveMiniatura: string }[]
    >`
      SELECT "claveArchivo", "claveMiniatura" FROM "CustodiaFoto"
      WHERE "id" = ${fotoId} AND "custodiaId" = ${id} AND "companyId" = ${c.companyId} AND "borradaEn" IS NULL`;
    if (!f[0]) throw new NotFoundException('Foto no encontrada.');
    const buffer = await this.archivos
      .leer(miniatura ? f[0].claveMiniatura : f[0].claveArchivo, 'image/jpeg')
      .catch((err) => {
        this.logger.error(
          `No se pudo leer la foto ${fotoId} para el portal: ${(err as Error).message}`,
        );
        return null;
      });
    if (!buffer) throw new NotFoundException('La foto no está disponible.');
    return buffer;
  }

  // ───────────────────────────── Procedimientos ─────────────────────────────

  /**
   * Los documentos de «Procedimientos» marcados «visible para clientes»: no archivados y no vencidos. Son de la empresa
   * (todos sus clientes ven los mismos).
   */
  async procedimientosVisibles(c: ClientePortal) {
    const filas = await this.prisma.$queryRawUnsafe<
      {
        id: number;
        titulo: string;
        categoria: string;
        descripcion: string | null;
        texto: string | null;
        archivoClave: string | null;
        archivoNombre: string | null;
        archivoTipo: string | null;
        archivoTamano: number | null;
        venceEl: string | null;
        version: number;
        updatedAt: Date;
      }[]
    >(
      `SELECT p."id", p."titulo", p."categoria", p."descripcion", p."texto", p."archivoClave", p."archivoNombre",
              p."archivoTipo", p."archivoTamano", to_char(p."venceEl", 'YYYY-MM-DD') AS "venceEl", p."version", p."updatedAt"
       FROM "CustodiaProcedimiento" p
       WHERE p."companyId" = $1 AND p."visibleClientes" = true AND p."archivado" = false
         AND (p."venceEl" IS NULL OR p."venceEl" >= ${HOY_ECUADOR})
       ORDER BY lower(p."categoria") ASC, lower(p."titulo") ASC, p."id" ASC`,
      c.companyId,
    );
    return filas.map((f) => ({
      id: f.id,
      titulo: f.titulo,
      categoria: f.categoria,
      descripcion: f.descripcion,
      texto: f.texto,
      tieneArchivo: !!f.archivoClave,
      archivoNombre: f.archivoNombre,
      archivoTipo: f.archivoTipo,
      archivoTamano: f.archivoTamano,
      venceEl: f.venceEl,
      version: f.version,
      actualizadoEn: f.updatedAt.toISOString(),
    }));
  }

  async archivoProcedimiento(
    c: ClientePortal,
    id: number,
  ): Promise<ArchivoDescargable> {
    const f = await this.prisma.$queryRawUnsafe<{ id: number }[]>(
      `SELECT p."id" FROM "CustodiaProcedimiento" p
       WHERE p."id" = $1 AND p."companyId" = $2 AND p."visibleClientes" = true AND p."archivado" = false
         AND (p."venceEl" IS NULL OR p."venceEl" >= ${HOY_ECUADOR})`,
      id,
      c.companyId,
    );
    if (!f[0])
      throw new NotFoundException('Ese documento ya no está disponible.');
    return this.procedimientos.archivo(c.companyId, id);
  }
}
