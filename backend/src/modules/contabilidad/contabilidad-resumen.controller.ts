import { BadRequestException, Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { resolverPeriodo } from '../../common/utils/viaje-fechas.util';
import { ContabilidadResumenService } from './contabilidad-resumen.service';
import { EmisoresService } from './emisores.service';

/** Indicadores de resumen de Contabilidad (2026-12-15): días de cobro, balance aproximado y pendientes. Solo lectura, sección CONTABILIDAD. */
@Controller('contabilidad')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class ContabilidadResumenController {
  constructor(private readonly service: ContabilidadResumenService, private readonly emisores: EmisoresService) {}

  private empresa(req: any): number {
    if (!req.user.companyId) throw new BadRequestException('Entra con un usuario de una empresa para ver Contabilidad.');
    return req.user.companyId;
  }

  @Get('resumen/dias')
  @Section('CONTABILIDAD', 'view')
  async dias(@Req() req: any, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('emisores') emisores?: string) {
    const companyId = this.empresa(req);
    const p = resolverPeriodo(undefined, desde, hasta);
    return this.service.dias(companyId, p.desde, p.hasta, await this.emisores.resolver(companyId, emisores));
  }

  @Get('resumen/balance')
  @Section('CONTABILIDAD', 'view')
  async balance(@Req() req: any, @Query('emisores') emisores?: string) {
    const companyId = this.empresa(req);
    return this.service.balanceAproximado(companyId, await this.emisores.resolver(companyId, emisores));
  }

  @Get('pendientes')
  @Section('CONTABILIDAD', 'view')
  async pendientes(@Req() req: any, @Query('emisores') emisores?: string) {
    const companyId = this.empresa(req);
    return this.service.pendientes(companyId, await this.emisores.resolver(companyId, emisores));
  }
}
