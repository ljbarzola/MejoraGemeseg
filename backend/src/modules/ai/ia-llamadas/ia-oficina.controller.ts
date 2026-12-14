import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { NoSectionCheck } from '../../../common/decorators/section.decorator';
import { IaOficinaService } from './ia-oficina.service';

/**
 * «Oficina de agentes». Sin @Section fija: la ven Sistemas (ver), el ADMIN de empresa y el MANAGER
 * (Gerencia), así que la comprobación es manual en el servicio (ver IaOficinaService.acceso).
 * Prefijo propio para no chocar con las rutas de AgentsController (`admin/agents`).
 */
@Controller('admin/agents/oficina')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class IaOficinaController {
  constructor(private readonly oficina: IaOficinaService) {}

  @Get()
  @NoSectionCheck()
  ver(@Req() req: any) {
    return this.oficina.oficina(req.user);
  }

  @Get('precios')
  @NoSectionCheck()
  precios(@Req() req: any) {
    return this.oficina.precios(req.user);
  }

  @Put('precios')
  @NoSectionCheck()
  guardarPrecios(@Req() req: any, @Body() body: unknown) {
    return this.oficina.guardarPrecios(req.user, body);
  }
}
