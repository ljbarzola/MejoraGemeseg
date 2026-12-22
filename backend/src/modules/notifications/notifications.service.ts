import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { agruparNotificaciones } from './notifications-agrupar.util';

export interface CreateNotificationInput {
  userId: number;
  companyId: number;
  title: string;
  message: string;
  link?: string | null;
}

// Bandeja de notificaciones in-app genérica: por ahora la usa Referidos, pero
// no depende de él — cualquier módulo puede llamar a create() para avisarle
// algo a un usuario concreto dentro de la app.
@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: CreateNotificationInput) {
    return this.prisma.notification.create({
      data: {
        userId: input.userId,
        companyId: input.companyId,
        title: input.title,
        message: input.message,
        link: input.link ?? null,
      },
    });
  }

  /**
   * Los avisos idénticos (mismo título, texto y enlace) salen como UNO con su contador (`cantidad`) y la lista de
   * filas que lo forman (`ids`): la campana no repite el mismo aviso una vez por cada reaviso (2026-12-22).
   */
  async listForUser(userId: number) {
    const filas = await this.prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
    return agruparNotificaciones(filas).slice(0, 100);
  }

  /** Cuenta avisos distintos sin leer (los repetidos cuentan una vez), igual que la lista agrupada. */
  async unreadCount(userId: number) {
    const grupos = await this.prisma.notification.groupBy({
      by: ['title', 'message', 'link'],
      where: { userId, leida: false },
    });
    return { count: grupos.length };
  }

  /** Marca leídas varias filas a la vez (las de un aviso agrupado). Solo las del propio usuario. */
  async markManyRead(ids: number[], userId: number) {
    const limpios = [...new Set(ids.filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500);
    if (limpios.length === 0) return { ok: true };
    await this.prisma.notification.updateMany({
      where: { id: { in: limpios }, userId },
      data: { leida: true },
    });
    return { ok: true };
  }

  async markRead(id: number, userId: number) {
    const notification = await this.prisma.notification.findFirst({
      where: { id, userId },
    });
    if (!notification)
      throw new NotFoundException('Notificación no encontrada');
    return this.prisma.notification.update({
      where: { id },
      data: { leida: true },
    });
  }

  async markAllRead(userId: number) {
    await this.prisma.notification.updateMany({
      where: { userId, leida: false },
      data: { leida: true },
    });
    return { ok: true };
  }
}
