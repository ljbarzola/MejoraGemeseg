import { BadRequestException, Controller, Get, InternalServerErrorException, Logger, Module, NotFoundException, Param, ParseIntPipe, Req, Res, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { PrismaModule } from '../../prisma/prisma.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { CustodiasModule } from '../custodias/custodias.module';
import { CustodiasEnvioService } from '../custodias/custodias-envio.service';

/**
 * La guía de un viaje vista desde Contabilidad (2026-12-29): el MISMO PDF de Custodias, de solo lectura y con el permiso de
 * CONTABILIDAD (quien paga o factura no necesita permiso de Custodias). Solo viajes de la empresa de la sesión.
 */
@Controller('contabilidad/guias')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class GuiasContabilidadController {
  private readonly logger = new Logger(GuiasContabilidadController.name);

  constructor(private readonly envio: CustodiasEnvioService) {}

  @Get(':custodiaId/pdf')
  @Section('CONTABILIDAD', 'view')
  async pdf(@Req() req: any, @Param('custodiaId', ParseIntPipe) custodiaId: number, @Res() res: Response) {
    const companyId: number | undefined = req.user.companyId;
    if (!companyId) throw new BadRequestException('Entra con un usuario de una empresa para ver Contabilidad.');
    let guia: Awaited<ReturnType<CustodiasEnvioService['pdfDeViaje']>>;
    try {
      // `pdfDeViaje` busca el viaje con el companyId: el de otra empresa responde «no encontrado».
      guia = await this.envio.pdfDeViaje(custodiaId, companyId);
    } catch (err) {
      if (err instanceof NotFoundException) throw new NotFoundException('No se encontró ese viaje.');
      this.logger.error(`No se pudo generar la guía del viaje ${custodiaId} para Contabilidad: ${(err as Error).message}`);
      throw new InternalServerErrorException('No se pudo generar la guía. Inténtalo de nuevo en un momento.');
    }
    const nombre = `Guia-${String(guia.viaje.numeroGuia).replace(/[^a-zA-Z0-9_.-]/g, '_')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', guia.buffer.length.toString());
    res.setHeader('Content-Disposition', `inline; filename="${nombre}"`);
    res.end(guia.buffer);
  }
}

/**
 * Va en un módulo aparte (y no en ContabilidadModule) porque Custodias importa Ventas y Ventas importa Contabilidad:
 * meter Custodias dentro de Contabilidad cerraría un círculo.
 */
@Module({
  imports: [PrismaModule, PermissionsModule, CustodiasModule],
  controllers: [GuiasContabilidadController],
})
export class GuiasContabilidadModule {}
