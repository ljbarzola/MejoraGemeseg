import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { Section } from '../../../common/decorators/section.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { UserRole } from '@prisma/client';
import { CacaoConfigService } from './cacao-config.service';
import { UpdateCacaoConfigDto } from './dto/cacao-config.dto';
import { UseInterceptors } from '@nestjs/common';
import { CacaoEmpresaInterceptor } from '../common/empresa.interceptor';
import { CacaoSinDineroInterceptor } from '../common/sin-dinero.interceptor';
import { PermissionsService } from '../../permissions/permissions.service';

@Controller('cacao/configuracion')
@UseInterceptors(CacaoEmpresaInterceptor, CacaoSinDineroInterceptor)
export class CacaoConfigController {
  constructor(
    private readonly service: CacaoConfigService,
    private readonly permisos: PermissionsService,
  ) {}

  @Get()
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO_PAGOS', 'view') // plazos, precio ICE y montos son dinero; calidades, unidades, puntos y motivos tienen su propio endpoint
  get(@Req() req: any) {
    return this.service.get(req.user.companyId);
  }

  @Put()
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO', 'write')
  async update(@Body() dto: UpdateCacaoConfigDto, @Req() req: any) {
    // El precio ICE, el monto de aprobación y la autorización de pagos son dinero: solo con Pagos y cobros.
    const conDinero = await this.permisos.hasSectionAccess(req.user, 'CACAO_PAGOS', 'write');
    if (!conDinero) {
      dto.precioIce = undefined;
      dto.montoAprobacionAdmin = undefined;
      dto.pagosRequierenAutorizacion = undefined;
    }
    return this.service.update(req.user.companyId, dto);
  }
}
