import { Controller, Get, Patch, Body, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { NotificationConfigService } from './services/notification-config.service';

@Controller('personal/notification-config')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class NotificationConfigController {
  constructor(private readonly configService: NotificationConfigService) {}

  @Get()
  @Section('RRHH', 'view')
  get(@Req() req: any) {
    return this.configService.get(req.user.companyId);
  }

  // Correo de envío para toda la empresa (2026-12-09): lo mismo que la pestaña de RRHH, pero con el permiso de Mi Empresa,
  // porque la casilla la usan todos los módulos (Custodias, portal de clientes, RRHH…).
  @Get('empresa')
  @Section('COMPANY_SETTINGS', 'view')
  async getEmpresa(@Req() req: any) {
    const c = await this.configService.get(req.user.companyId);
    return { senderEmail: c?.senderEmail ?? null, senderName: c?.senderName ?? null };
  }

  @Patch('empresa')
  @Section('COMPANY_SETTINGS', 'write')
  async upsertEmpresa(@Body() body: any, @Req() req: any) {
    const c = await this.configService.upsert(req.user.companyId, {
      senderEmail: typeof body?.senderEmail === 'string' ? body.senderEmail : undefined,
      senderName: typeof body?.senderName === 'string' ? body.senderName : undefined,
    });
    return { senderEmail: c.senderEmail ?? null, senderName: c.senderName ?? null };
  }

  @Patch()
  @Section('RRHH', 'write')
  upsert(@Body() body: any, @Req() req: any) {
    return this.configService.upsert(req.user.companyId, body);
  }
}
