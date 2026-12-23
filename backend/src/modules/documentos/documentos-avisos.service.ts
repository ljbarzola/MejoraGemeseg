import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PermissionsService } from '../permissions/permissions.service';
import { hoyEcuador } from '../bitacora/bitacora-fecha.util';
import { destinoDeDocumento } from './documentos.service';
import { diasHasta, hitoDeAviso, leerDiasAviso, nombreDeDocumento, textoAviso } from './documentos.util';

const ENLACE_DOCUMENTOS = '/documentos?pestana=documentos';

interface FilaAviso {
  id: number;
  companyId: number;
  responsableId: number | null;
  nombre: string | null;
  tipoNombre: string;
  alcance: string;
  provincia: string | null;
  entidadNombre: string | null;
  armaSerie: string | null;
  venceEl: string | null;
  diasAviso: string;
  hitosAvisados: string[] | null;
  /** «Renovar desde» del documento o, si no tiene, el calculado con los días del tipo. */
  desde: string | null;
}

/**
 * Avisos de vencimiento de documentos. Para cada documento no archivado con vencimiento, avisa en la campana UNA vez por
 * hito (90, 60, 30, el día que vence y vencido; el convenio marco también a 180). Quién recibe: el responsable y quienes
 * pueden escribir en Contratación Pública. Solo campana (no hay correo). Lo llama Cloud Scheduler (endpoint con clave) y,
 * mientras ese job no exista, también se revisa solo, una vez al día por empresa, cuando alguien abre la lista.
 */
@Injectable()
export class DocumentosAvisosService {
  private readonly logger = new Logger(DocumentosAvisosService.name);
  /** Último día (Ecuador) en que se revisó cada empresa al abrir la lista: evita repetir la revisión en cada clic. */
  private readonly revisadoHoy = new Map<number, string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificaciones: NotificationsService,
    private readonly permissions: PermissionsService,
  ) {}

  /** Revisión «oportunista» al abrir la lista: una vez al día por empresa, sin esperar y sin romper la lista si falla. */
  revisarSiToca(companyId: number): void {
    const hoy = hoyEcuador();
    if (this.revisadoHoy.get(companyId) === hoy) return;
    this.revisadoHoy.set(companyId, hoy);
    this.procesar({ dryRun: false, companyId }).catch((err: unknown) => {
      this.revisadoHoy.delete(companyId);
      this.logger.warn(`No se pudieron revisar los documentos de la empresa ${companyId}: ${(err as Error).message}`);
    });
  }

  async procesar(opciones: { dryRun: boolean; companyId?: number }) {
    const hoy = hoyEcuador();
    const filas = await this.prisma.$queryRawUnsafe<FilaAviso[]>(
      `SELECT d."id", d."companyId", d."responsableId", d."nombre", t."nombre" AS "tipoNombre", d."alcance", d."provincia",
              d."entidadNombre", d."armaSerie", d."venceEl"::text AS "venceEl", t."diasAviso", d."hitosAvisados",
              COALESCE(d."renovarDesde", d."venceEl" - t."diasRenovar")::text AS "desde"
       FROM "DocDocumento" d JOIN "DocTipo" t ON t."id" = d."tipoId"
       WHERE d."archivado" = false AND d."venceEl" IS NOT NULL
         ${opciones.companyId ? 'AND d."companyId" = $1' : ''}`,
      ...(opciones.companyId ? [opciones.companyId] : []),
    );

    const pendientes: { id: number; companyId: number; responsableId: number | null; nombre: string; hito: string; extra: string | null; dias: number; venceEl: string }[] = [];
    for (const f of filas) {
      const dias = diasHasta(f.venceEl, hoy);
      if (dias === null || !f.venceEl) continue;
      const avisados = f.hitosAvisados ?? [];
      // «Renovar desde» (2026-12-18): el primer aviso es «Ya puedes renovar», el día que llega esa fecha; después siguen los
      // hitos del tipo (60, 30…), el día que vence y vencido.
      const tocaRenovar = dias > 0 && !!f.desde && f.desde <= hoy && !avisados.includes('R');
      const hito = tocaRenovar ? 'R' : hitoDeAviso(dias, leerDiasAviso(f.diasAviso));
      if (!hito || avisados.includes(hito)) continue;
      const base = nombreDeDocumento({ tipoNombre: f.tipoNombre, nombre: f.nombre });
      const aplica = destinoDeDocumento(f);
      pendientes.push({
        id: f.id,
        companyId: f.companyId,
        responsableId: f.responsableId,
        nombre: f.alcance === 'GENERAL' ? base : `${base} · ${aplica}`,
        hito,
        // Con «Ya puedes renovar» se da por avisado también el hito del tipo de ese día (no llegan dos avisos seguidos).
        extra: tocaRenovar ? hitoDeAviso(dias, leerDiasAviso(f.diasAviso)) : null,
        dias,
        venceEl: f.venceEl,
      });
    }

    let avisos = 0;
    let errores = 0;
    if (!opciones.dryRun) {
      const escriben = new Map<number, number[]>();
      for (const p of pendientes) {
        try {
          if (!escriben.has(p.companyId)) {
            escriben.set(p.companyId, await this.permissions.getCompanyUserIdsWithWriteAccess(p.companyId, 'CONTRATACION_PUBLICA'));
          }
          const destinos = new Set<number>(escriben.get(p.companyId) ?? []);
          if (p.responsableId) {
            const u = await this.prisma.user.findFirst({ where: { id: p.responsableId, companyId: p.companyId, isActive: true }, select: { id: true } });
            if (u) destinos.add(u.id);
          }
          const { title, message } = textoAviso(p.nombre, p.hito, p.dias, p.venceEl);
          for (const userId of destinos) {
            await this.notificaciones.create({
              userId,
              companyId: p.companyId,
              title,
              message: message.slice(0, 600),
              link: `${ENLACE_DOCUMENTOS}&documento=${p.id}`,
            });
            avisos++;
          }
          // Se anota después de avisar: si algo falló a medias, la próxima revisión lo reintenta.
          await this.prisma.$executeRaw`
            UPDATE "DocDocumento" SET "hitosAvisados" = array_append("hitosAvisados", ${p.hito}::text)
            WHERE "id" = ${p.id} AND NOT (${p.hito}::text = ANY("hitosAvisados"))`;
          if (p.extra) {
            await this.prisma.$executeRaw`
              UPDATE "DocDocumento" SET "hitosAvisados" = array_append("hitosAvisados", ${p.extra}::text)
              WHERE "id" = ${p.id} AND NOT (${p.extra}::text = ANY("hitosAvisados"))`;
          }
        } catch (err) {
          errores++;
          this.logger.warn(`No se pudo avisar del documento ${p.id}: ${(err as Error).message}`);
        }
      }
    }

    return {
      dryRun: opciones.dryRun,
      revisados: filas.length,
      pendientes: pendientes.map((p) => ({ id: p.id, empresa: p.companyId, documento: p.nombre, hito: p.hito, dias: p.dias })),
      avisosEnviados: avisos,
      errores,
    };
  }
}
