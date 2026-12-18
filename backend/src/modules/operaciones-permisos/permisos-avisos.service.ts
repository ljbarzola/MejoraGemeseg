import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PermissionsService } from '../permissions/permissions.service';
import { GmailMailService } from '../mail/gmail-mail.service';
import { AVISOS_CLAVES, personasConCorreo } from '../../common/utils/avisos-correo.util';
import { hoyEcuador } from '../bitacora/bitacora-fecha.util';
import { FROM_PERMISO, SELECT_PERMISO, nombreDePermiso, type FilaPermiso } from './permisos.service';
import { diasHasta, hitoDeAviso, leerDiasAviso, textoAviso } from './permisos.util';

const ENLACE_OPERACIONES = '/operaciones/permisos';
const ENLACE_CP = '/contratacion-publica/permisos';
const PREFIJO_ASUNTO = '[Operaciones GEMESEG · Permisos]';
const CORREO_REMITENTE = 'sistemas@gemeseg.com';
const NOMBRE_REMITENTE = 'Operaciones GEMESEG';

interface Pendiente {
  id: number;
  companyId: number;
  responsableId: number | null;
  nombre: string;
  hito: string;
  dias: number;
  venceEl: string;
}

/**
 * Avisos de vencimiento de permisos. Para cada permiso no archivado y con fecha de vencimiento, avisa en la campana UNA
 * vez por hito (90, 60, 30, el día y vencido; el convenio marco también a 180). Quién recibe: quien lo tramita
 * (el responsable) y quienes pueden escribir en Contratación Pública. El correo solo
 * sale para quien lo pidió en su Perfil (apagado por defecto). Lo llama Cloud Scheduler (endpoint con clave) y,
 * mientras ese job no exista, también se revisa solo, una vez al día por empresa, cuando alguien abre la lista.
 */
@Injectable()
export class PermisosAvisosService {
  private readonly logger = new Logger(PermisosAvisosService.name);
  /** Último día (Ecuador) en que se revisó cada empresa al abrir la lista: evita repetir la revisión en cada clic. */
  private readonly revisadoHoy = new Map<number, string>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificaciones: NotificationsService,
    private readonly permissions: PermissionsService,
    private readonly mail: GmailMailService,
  ) {}

  /** Revisión «oportunista» al abrir la lista: una vez al día por empresa, sin esperar y sin romper la lista si falla. */
  revisarSiToca(companyId: number): void {
    const hoy = hoyEcuador();
    if (this.revisadoHoy.get(companyId) === hoy) return;
    this.revisadoHoy.set(companyId, hoy);
    this.procesar({ dryRun: false, companyId }).catch((err: unknown) => {
      this.revisadoHoy.delete(companyId);
      this.logger.warn(`No se pudieron revisar los permisos de la empresa ${companyId}: ${(err as Error).message}`);
    });
  }

  async procesar(opciones: { dryRun: boolean; companyId?: number }) {
    const hoy = hoyEcuador();
    const filtroEmpresa = opciones.companyId ? 'AND p."companyId" = $1' : '';
    const filas = await this.prisma.$queryRawUnsafe<(FilaPermiso & { companyId: number; hitosAvisados: string[] })[]>(
      `SELECT ${SELECT_PERMISO}, p."companyId", p."hitosAvisados" ${FROM_PERMISO}
       WHERE p."archivado" = false AND p."venceEl" IS NOT NULL AND t."vence" = true AND t."activo" = true
         ${filtroEmpresa}`,
      ...(opciones.companyId ? [opciones.companyId] : []),
    );

    const pendientes: Pendiente[] = [];
    for (const f of filas) {
      const dias = diasHasta(f.venceEl, hoy);
      if (dias === null || !f.venceEl) continue;
      const hito = hitoDeAviso(dias, leerDiasAviso(f.diasAviso));
      if (!hito || (f.hitosAvisados ?? []).includes(hito)) continue;
      pendientes.push({
        id: f.id,
        companyId: f.companyId,
        responsableId: f.responsableId,
        nombre: nombreDePermiso(f),
        hito,
        dias,
        venceEl: f.venceEl,
      });
    }

    let avisos = 0;
    let correos = 0;
    let errores = 0;
    if (!opciones.dryRun) {
      const escriben = new Map<number, number[]>();
      for (const p of pendientes) {
        try {
          if (!escriben.has(p.companyId)) {
            escriben.set(p.companyId, await this.permissions.getCompanyUserIdsWithWriteAccess(p.companyId, 'CONTRATACION_PUBLICA'));
          }
          // Quienes escriben en CP reciben el enlace de CP; quien tramita el permiso, el del módulo al que tenga acceso.
          const destinos = new Map<number, string>();
          for (const id of escriben.get(p.companyId) ?? []) destinos.set(id, ENLACE_CP);
          if (p.responsableId && !destinos.has(p.responsableId)) {
            const u = await this.prisma.user.findFirst({
              where: { id: p.responsableId, companyId: p.companyId, isActive: true },
              select: { id: true, role: true },
            });
            if (u) {
              const veOps = await this.permissions.hasSectionAccess({ userId: u.id, role: u.role, companyId: p.companyId }, 'OPERACIONES', 'view');
              destinos.set(u.id, veOps ? ENLACE_OPERACIONES : ENLACE_CP);
            }
          }
          const { title, message } = textoAviso(p.nombre, p.hito, p.dias, p.venceEl);
          const avisados: number[] = [];
          for (const [userId, enlace] of destinos) {
            await this.notificaciones.create({
              userId,
              companyId: p.companyId,
              title,
              message: message.slice(0, 600),
              link: `${enlace}?permiso=${p.id}`,
            });
            avisados.push(userId);
            avisos++;
          }
          correos += await this.enviarCorreos(avisados, title, message);
          // Se anota después de avisar: si algo falló a medias, la próxima revisión lo reintenta.
          await this.prisma.$executeRaw`
            UPDATE "OpPermiso" SET "hitosAvisados" = array_append("hitosAvisados", ${p.hito}::text)
            WHERE "id" = ${p.id} AND NOT (${p.hito}::text = ANY("hitosAvisados"))`;
        } catch (err) {
          errores++;
          this.logger.warn(`No se pudo avisar del permiso ${p.id}: ${(err as Error).message}`);
        }
      }
    }

    return {
      dryRun: opciones.dryRun,
      revisados: filas.length,
      pendientes: pendientes.map((p) => ({ id: p.id, empresa: p.companyId, permiso: p.nombre, hito: p.hito, dias: p.dias })),
      avisosEnviados: avisos,
      correosEnviados: correos,
      errores,
    };
  }

  /** Correo SOLO a quien lo pidió en su Perfil. Si nadie lo pidió, no se toca el servicio de correo. */
  private async enviarCorreos(userIds: number[], title: string, mensaje: string): Promise<number> {
    const conCorreo = await personasConCorreo(this.prisma, userIds, AVISOS_CLAVES.PERMISOS);
    if (conCorreo.size === 0) return 0;
    const usuarios = await this.prisma.user.findMany({
      where: { id: { in: [...conCorreo] } },
      select: { email: true, fullName: true },
    });
    const base = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
    let enviados = 0;
    for (const u of usuarios) {
      try {
        await this.mail.sendMail({
          to: u.email,
          subject: `${PREFIJO_ASUNTO} ${title}`,
          bodyText: `Hola ${u.fullName},\n\n${mensaje}\n\nPuedes verlo aquí: ${base}${ENLACE_OPERACIONES}\n\nEste es un aviso automático del sistema de Gemeseg. Si prefieres recibirlo solo en las notificaciones de la app (sin correo), cámbialo en tu Perfil: ${base}/profile`,
          from: CORREO_REMITENTE,
          fromName: NOMBRE_REMITENTE,
        });
        enviados++;
      } catch (err) {
        this.logger.warn(`No se pudo enviar el correo a ${u.email}: ${(err as Error).message}`);
      }
    }
    return enviados;
  }
}
