import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { IsInt, Max, Min } from 'class-validator';
import { SectionPermissionGuard } from '../../../../common/guards/section-permission.guard';
import { Section } from '../../../../common/decorators/section.decorator';
import { CPConfigDashboardService } from './cp-config-dashboard.service';

export class ConfigDashboardDto {
  @IsInt({ message: 'Escribe un número entero entre 1 y 500.' })
  @Min(1, { message: 'Escribe un número entero entre 1 y 500.' })
  @Max(500, { message: 'Escribe un número entero entre 1 y 500.' })
  umbralContratosProvincia!: number;
}

/** Ajustes del Dashboard de Contratación Pública (Configuración → Alertas del Dashboard). */
@Controller('contratacion-publica/dashboard-config')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CPConfigDashboardController {
  constructor(private readonly service: CPConfigDashboardService) {}

  @Get()
  @Section('CONTRATACION_PUBLICA', 'view')
  obtener(@Req() req: any) {
    return this.service.obtener(req.user.companyId);
  }

  @Put()
  @Section('CONTRATACION_PUBLICA', 'write')
  guardar(@Body() dto: ConfigDashboardDto, @Req() req: any) {
    return this.service.guardar(req.user.companyId, dto.umbralContratosProvincia);
  }
}
