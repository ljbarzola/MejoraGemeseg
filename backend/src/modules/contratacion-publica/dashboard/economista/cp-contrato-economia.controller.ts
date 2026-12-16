import { Body, Controller, Get, Param, ParseIntPipe, Put, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../../../common/guards/section-permission.guard';
import { SectionAny } from '../../../../common/decorators/section.decorator';
import { CPContratoEconomiaService } from './cp-contrato-economia.service';

/** Ficha económica de la orden (lugar, región, puestos contratados, horas, armamento, CUR) para el informe de Gerencia. */
@Controller('contratacion-publica/contratos/:id/economia')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CPContratoEconomiaController {
  constructor(private readonly service: CPContratoEconomiaService) {}

  @Get()
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'view')
  obtener(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.obtener(req.user.companyId, id);
  }

  @Put()
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'write')
  guardar(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>, @Req() req: any) {
    return this.service.guardar(req.user.companyId, id, body);
  }
}
