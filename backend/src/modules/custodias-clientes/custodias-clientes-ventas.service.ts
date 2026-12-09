import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PermissionsService } from '../permissions/permissions.service';
import {
  ENLACE_CLIENTES_CUSTODIAS,
  NOMBRES_SERVICIOS_A_CUSTODIAS,
} from './custodias-clientes.util';

/**
 * Lo que Ventas le avisa a Custodias (2026-12-03; Seguridad VIP desde 2026-12-09): cuando una oportunidad que incluye «Custodia de
 * Mercadería en Movimiento» pasa a Aceptada (etapa ACEPTADO, resultado GANADA), o cuando se registra un contrato con
 * ese servicio, el cliente entra a la lista «Custodias › Clientes» con origen «Llegó de Ventas» y se avisa en la
 * app a quienes pueden escribir en Operaciones (la sección que gobierna Custodias).
 *
 * REGLA DE ORO: esto NUNCA puede romper Ventas. Se llama DESPUÉS de que el cambio de Ventas ya se guardó, y cada
 * método atrapa y registra sus propios errores (no lanza nunca). Vive en su propio módulo, sin depender de Ventas,
 * para que VentasModule pueda importarlo sin dependencias circulares.
 */
@Injectable()
export class CustodiasClientesVentasService {
  private readonly logger = new Logger(CustodiasClientesVentasService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly notificaciones: NotificationsService,
  ) {}

  /** Una oportunidad acaba de quedar GANADA: si incluye la custodia, su cliente llega a Custodias. */
  async alGanarOportunidad(
    companyId: number,
    oportunidadId: number,
    userId: number | null,
  ): Promise<void> {
    try {
      const filas = await this.prisma.$queryRaw<{ salesClientId: number; servicio: string }[]>`
        SELECT o."salesClientId", s."name" AS "servicio"
          FROM "SalesOpportunity" o
          JOIN "SalesOpportunityService" os ON os."opportunityId" = o."id"
          JOIN "SalesService" s ON s."id" = os."serviceId"
         WHERE o."id" = ${oportunidadId}
           AND o."companyId" = ${companyId}
           AND lower(s."name") = ANY(${NOMBRES_SERVICIOS_A_CUSTODIAS}::text[])
         LIMIT 1`;
      if (filas.length === 0) return;
      await this.incorporar(companyId, filas[0].salesClientId, userId, filas[0].servicio);
    } catch (err) {
      this.logger.warn(
        `No se pudo avisar a Custodias de la oportunidad ${oportunidadId}: ${(err as Error).message}`,
      );
    }
  }

  /** Se registró un contrato: si incluye la custodia, su cliente llega a Custodias. */
  async alRegistrarContrato(
    companyId: number,
    contratoId: number,
    userId: number | null,
  ): Promise<void> {
    try {
      const filas = await this.prisma.$queryRaw<{ salesClientId: number; servicio: string }[]>`
        SELECT a."salesClientId", s."name" AS "servicio"
          FROM "SalesAgreement" a
          JOIN "SalesAgreementService" ags ON ags."agreementId" = a."id"
          JOIN "SalesService" s ON s."id" = ags."serviceId"
         WHERE a."id" = ${contratoId}
           AND a."companyId" = ${companyId}
           AND lower(s."name") = ANY(${NOMBRES_SERVICIOS_A_CUSTODIAS}::text[])
         LIMIT 1`;
      if (filas.length === 0) return;
      await this.incorporar(companyId, filas[0].salesClientId, userId, filas[0].servicio);
    } catch (err) {
      this.logger.warn(
        `No se pudo avisar a Custodias del contrato ${contratoId}: ${(err as Error).message}`,
      );
    }
  }

  /**
   * Deja al cliente en la lista con origen «Llegó de Ventas». Si ya estaba en la lista (fila activa) no hace nada y
   * no avisa; si no tenía fila, o Custodias lo había quitado, la crea o la restaura y avisa. Los clientes que ya
   * aparecían solo porque tienen viajes o una custodia ganada antes (sin fila) pasan a tener fila la primera vez.
   */
  private async incorporar(
    companyId: number,
    salesClientId: number,
    userId: number | null,
    servicio: string,
  ): Promise<void> {
    const nuevo = await this.prisma.$queryRaw<{ id: number }[]>`
      INSERT INTO "CustodiaCliente" ("companyId", "salesClientId", "origen", "quitado", "agregadoPor", "agregadoEn")
      VALUES (${companyId}, ${salesClientId}, 'VENTAS', false, ${userId}, now())
      ON CONFLICT ("companyId", "salesClientId") DO UPDATE
        SET "origen" = 'VENTAS', "quitado" = false, "quitadoPor" = NULL, "quitadoEn" = NULL,
            "agregadoPor" = ${userId}, "agregadoEn" = now()
        WHERE "CustodiaCliente"."quitado" = true
      RETURNING "id"`;
    if (nuevo.length === 0) return;

    const cliente = await this.prisma.salesClient.findFirst({
      where: { id: salesClientId, companyId },
      select: { name: true },
    });
    const destinos = await this.permissions.getCompanyUserIdsWithWriteAccess(
      companyId,
      'CUSTODIAS',
    );
    for (const destino of destinos) {
      try {
        await this.notificaciones.create({
          userId: destino,
          companyId,
          title: 'Cliente nuevo desde Ventas',
          message: `${cliente?.name ?? 'Un cliente'} contrató «${servicio}». Ya está en la lista de clientes de Custodias.`,
          link: ENLACE_CLIENTES_CUSTODIAS,
        });
      } catch (err) {
        this.logger.warn(
          `No se pudo crear el aviso para el usuario ${destino}: ${(err as Error).message}`,
        );
      }
    }
  }
}
