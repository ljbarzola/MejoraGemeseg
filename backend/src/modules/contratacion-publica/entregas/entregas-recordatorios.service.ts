import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { EntregasService } from './entregas.service';
import {
  nombreDeSolicitud,
  RUTA_MIS_DOCUMENTOS,
  RUTA_PEDIDOS_CP,
  borradorTocaRecordatorio,
  textoPara,
  esFinDeSemana,
  limitesARecordar,
  diasEntre,
  formatoFecha,
  hoyEcuador,
  nombreMes,
} from './entregas.util';
import { AVISOS_CLAVES, personasConCorreo } from '../../../common/utils/avisos-correo.util';

export interface ResultadoRecordatorios {
  documentos: number;
  personas: number;
  /** Pedidos en borrador sin enviar de los que se avisó a quien los creó. */
  borradores: number;
  /** Pedidos que se atrasaron hoy: se avisó a quien lo debe y a quien lo pidió. */
  atrasados: number;
  /** Solo con `dryRun`: a quién se le avisaría y qué. Nada se envía ni se marca. */
  avisos?: AvisoPrevisto[];
}

export interface AvisoPrevisto {
  usuario: string;
  titulo: string;
  mensaje: string;
  /** true = además de la app, esa persona pidió este aviso por correo en su Perfil. */
  porCorreo: boolean;
}

/**
 * Recordatorios de documentos pendientes o rechazados, de lunes a viernes: a
 * DIAS_AVISO_PREVIO días del límite y el mismo día del vencimiento. Lo dispara
 * Cloud Scheduler (ver EntregasCronController): el servidor se apaga cuando
 * nadie lo usa, así que un temporizador interno no es confiable.
 */
@Injectable()
export class EntregasRecordatoriosService {
  private readonly logger = new Logger(EntregasRecordatoriosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly entregas: EntregasService,
  ) {}

  /** Avisa de verdad o, con `previstos` (dryRun), solo anota a quién se le avisaría. */
  private async avisar(
    previstos: AvisoPrevisto[] | null,
    userIds: number[],
    companyId: number,
    aviso: { titulo: string; mensaje: string; link: string; correo: boolean },
  ) {
    if (!previstos) return this.entregas.avisar(userIds, companyId, aviso);
    const ids = [...new Set(userIds)];
    const conCorreo = aviso.correo ? await personasConCorreo(this.prisma, ids, AVISOS_CLAVES.CONTRATACION_PUBLICA) : new Set<number>();
    const usuarios = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } });
    for (const u of usuarios) {
      previstos.push({ usuario: u.fullName, titulo: aviso.titulo, mensaje: aviso.mensaje, porCorreo: conCorreo.has(u.id) });
    }
  }

  async procesar(ahora: Date = new Date(), opciones: { dryRun?: boolean } = {}): Promise<ResultadoRecordatorios> {
    const previstos: AvisoPrevisto[] | null = opciones.dryRun ? [] : null;
    const hoy = hoyEcuador(ahora);
    // Sábado y domingo no sale ningún recordatorio (2026-12-28).
    if (esFinDeSemana(hoy)) {
      return { documentos: 0, personas: 0, borradores: 0, atrasados: 0, ...(previstos ? { avisos: previstos } : {}) };
    }

    const candidatas = await this.prisma.cPEntregaDocumento.findMany({
      where: {
        estado: { in: ['PENDIENTE', 'RECHAZADO'] },
        fechaLimite: { in: limitesARecordar(hoy) },
        solicitud: { estado: 'ENVIADA' },
      },
      include: {
        solicitud: {
          include: { entidad: { select: { id: true, nombre: true } } },
        },
        responsables: { select: { userId: true } },
      },
    });

    // Nunca dos veces el mismo día.
    const tocan = candidatas.filter(
      (e) => !e.ultimoRecordatorioAt || hoyEcuador(e.ultimoRecordatorioAt).getTime() !== hoy.getTime(),
    );

    // Una persona recibe un solo aviso con todos sus documentos de hoy.
    const porPersona = new Map<number, typeof tocan>();
    for (const e of tocan) {
      for (const r of e.responsables) {
        porPersona.set(r.userId, [...(porPersona.get(r.userId) ?? []), e]);
      }
    }

    for (const [userId, docs] of porPersona) {
      const lineas = docs.map((d) => {
        const dias = diasEntre(hoy, d.fechaLimite);
        const cuando =
          dias === 0
            ? 'vence HOY'
            : `vence en ${dias} ${dias === 1 ? 'día' : 'días'} (${formatoFecha(d.fechaLimite)})`;
        const rechazado =
          d.estado === 'RECHAZADO'
            ? ' [rechazado, hay que entregarlo de nuevo]'
            : '';
        return `• "${d.nombre}" — ${textoPara(d.solicitud)}, ${nombreMes(d.solicitud.mes)} de ${d.solicitud.anio}: ${cuando}${rechazado}`;
      });
      const primera = docs[0].solicitud;
      await this.avisar(previstos, [userId], primera.companyId, {
        titulo: 'Recordatorio de entregas',
        mensaje:
          docs.length === 1
            ? lineas[0].replace(/^• /, '')
            : `Tienes ${docs.length} documentos por entregar:\n${lineas.join('\n')}`,
        link: RUTA_MIS_DOCUMENTOS,
        correo: true,
      });
    }

    if (tocan.length > 0 && !previstos) {
      await this.prisma.cPEntregaDocumento.updateMany({
        where: { id: { in: tocan.map((e) => e.id) } },
        data: { ultimoRecordatorioAt: ahora },
      });
    }
    const borradores = await this.recordarBorradores(ahora, previstos);
    const atrasados = await this.avisarAtrasos(ahora, previstos);
    this.logger.log(
      `Recordatorios: ${tocan.length} documento(s), ${porPersona.size} persona(s), ${borradores} borrador(es), ${atrasados} atrasado(s).`,
    );
    return { documentos: tocan.length, personas: porPersona.size, borradores, atrasados, ...(previstos ? { avisos: previstos } : {}) };
  }

  /**
   * Un pedido que se armó pero no se envió no le llega a nadie: a quien lo creó se le recuerda cada 3 días desde que se
   * guardó, hasta que lo envíe o lo borre. Siempre en la app; por correo solo si lo pidió en su Perfil (2026-12-28).
   * Solo cuenta si ya tiene algún documento.
   */
  private async recordarBorradores(ahora: Date, previstos: AvisoPrevisto[] | null): Promise<number> {
    try {
      const filas = await this.prisma.$queryRaw<
        { id: number; createdBy: number; companyId: number; createdAt: Date; recordatorioBorradorAt: Date | null; documentos: number }[]
      >`
        SELECT s."id", s."createdBy", s."companyId", s."createdAt", s."recordatorioBorradorAt",
               (SELECT count(*)::int FROM "CPEntregaDocumento" e WHERE e."solicitudId" = s."id") AS "documentos"
        FROM "CPSolicitudMensual" s
        WHERE s."estado" = 'BORRADOR' AND s."areaPide" IS NULL`;
      let avisados = 0;
      for (const f of filas) {
        if (f.documentos === 0 || !borradorTocaRecordatorio(f.createdAt, f.recordatorioBorradorAt, ahora)) continue;
        const s = await this.prisma.cPSolicitudMensual.findUnique({
          where: { id: f.id },
          select: { id: true, anio: true, mes: true, entidadNombre: true, entidad: { select: { nombre: true } } },
        });
        if (!s) continue;
        const dias = diasEntre(hoyEcuador(f.createdAt), hoyEcuador(ahora));
        await this.avisar(previstos, [f.createdBy], f.companyId, {
          titulo: 'Pedido sin enviar',
          mensaje: `Tienes un pedido en borrador para ${textoPara(s)} (${nombreMes(s.mes)} de ${s.anio}) desde hace ${dias} días: ${f.documentos === 1 ? 'su documento' : `sus ${f.documentos} documentos`} no se ${f.documentos === 1 ? 'ha' : 'han'} enviado y nadie ${f.documentos === 1 ? 'lo' : 'los'} ha recibido. Ábrelo en «Por aprobar» y pulsa «Enviar ahora».`,
          link: RUTA_PEDIDOS_CP,
          correo: true,
        });
        if (!previstos) await this.prisma.$executeRaw`UPDATE "CPSolicitudMensual" SET "recordatorioBorradorAt" = ${ahora} WHERE "id" = ${f.id}`;
        avisados++;
      }
      return avisados;
    } catch (err) {
      // Un fallo aquí no debe frenar los recordatorios de entregas.
      this.logger.warn(`No se pudieron revisar los pedidos en borrador: ${(err as Error).message}`);
      return 0;
    }
  }

  /**
   * Un pedido que pasó su fecha límite sin entregarse (2026-12-18): aviso en la campana, una sola vez, a quien lo debe y a
   * quien lo pidió (sin correo). Solo los que se atrasaron en los últimos 3 días: al encenderlo no se avisa de lo viejo.
   */
  private async avisarAtrasos(ahora: Date, previstos: AvisoPrevisto[] | null): Promise<number> {
    try {
      const hoy = hoyEcuador(ahora);
      const desde = new Date(hoy.getTime() - 3 * 86_400_000);
      const ids = await this.prisma.$queryRaw<{ id: number }[]>`
        SELECT e."id" FROM "CPEntregaDocumento" e JOIN "CPSolicitudMensual" s ON s."id" = e."solicitudId"
        WHERE e."estado" IN ('PENDIENTE', 'RECHAZADO') AND s."estado" = 'ENVIADA' AND e."atrasoAvisadoAt" IS NULL
          AND e."fechaLimite" < ${hoy} AND e."fechaLimite" >= ${desde}`;
      let avisados = 0;
      for (const { id } of ids) {
        const e = await this.prisma.cPEntregaDocumento.findUnique({
          where: { id },
          include: {
            solicitud: { include: { entidad: { select: { id: true, nombre: true } } } },
            responsables: { include: { user: { select: { id: true, fullName: true } } } },
          },
        });
        if (!e) continue;
        const para = textoPara(e.solicitud);
        const quienes = e.responsables.map((r) => r.user.fullName).join(', ') || 'Nadie';
        await this.avisar(previstos, e.responsables.map((r) => r.userId), e.solicitud.companyId, {
          titulo: `Se atrasó: ${e.nombre}`,
          mensaje: `«${e.nombre}» para ${para} debía entregarse el ${formatoFecha(e.fechaLimite)}. Entrégalo desde Documentos.`,
          link: RUTA_MIS_DOCUMENTOS,
          correo: false,
        });
        const pidio = e.pedidoPorId ?? e.solicitud.createdBy;
        await this.avisar(previstos, [pidio], e.solicitud.companyId, {
          titulo: `Se atrasó: ${e.nombre}`,
          mensaje: `${quienes} debía entregar «${e.nombre}» para ${para} el ${formatoFecha(e.fechaLimite)}. Te avisamos porque tú lo pediste.`,
          link: RUTA_PEDIDOS_CP,
          correo: false,
        });
        if (!previstos) await this.prisma.$executeRaw`UPDATE "CPEntregaDocumento" SET "atrasoAvisadoAt" = ${ahora} WHERE "id" = ${id}`;
        avisados++;
      }
      return avisados;
    } catch (err) {
      this.logger.warn(`No se pudieron avisar los pedidos atrasados: ${(err as Error).message}`);
      return 0;
    }
  }
}
