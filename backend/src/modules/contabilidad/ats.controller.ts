import { BadRequestException, Controller, Get, Logger, Query, Req, Res, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { AtsService } from './ats.service';

/** Etapa 2 · ATS en XML. Sección CONTABILIDAD: solo lectura (`view`), todo por companyId. */
@Controller('contabilidad')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class AtsController {
  private readonly logger = new Logger(AtsController.name);

  constructor(private readonly service: AtsService) {}

  private empresa(req: any): number {
    if (!req.user.companyId) throw new BadRequestException('Entra con un usuario de una empresa para ver Contabilidad.');
    return req.user.companyId;
  }

  @Get('ats/validar')
  @Section('CONTABILIDAD', 'view')
  validar(@Req() req: any, @Query('mes') mes?: string) {
    return this.service.validar(this.empresa(req), mes);
  }

  @Get('ats/xml')
  @Section('CONTABILIDAD', 'view')
  async xml(@Req() req: any, @Res() res: Response, @Query('mes') mes?: string) {
    try {
      const { nombre, xml } = await this.service.generarXml(this.empresa(req), mes);
      const buffer = Buffer.from(xml, 'utf8');
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Content-Length', buffer.length.toString());
      res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
      res.end(buffer);
    } catch (err: any) {
      this.logger.error(`No se pudo generar el ATS: ${err?.message}`);
      const conocido = typeof err?.status === 'number' && err.status < 500;
      const msg = conocido ? err.message : 'No se pudo generar el ATS. Inténtalo de nuevo.';
      res.status(conocido ? err.status : 400).json({ error: msg, message: msg });
    }
  }
}
