import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { Section } from '../../../common/decorators/section.decorator';
import { CacaoDashboardService } from './dashboard.service';
import { UseInterceptors } from '@nestjs/common';
import { CacaoEmpresaInterceptor } from '../common/empresa.interceptor';

@Controller('cacao/dashboard')
@UseInterceptors(CacaoEmpresaInterceptor)
export class CacaoDashboardController {
  constructor(private readonly service: CacaoDashboardService) {}

  /** Pestaña «Acopio»: inventario en kilos y primeros pasos. Sin dinero. */
  @Get()
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO', 'view')
  getDashboard(@Req() req: any) {
    return this.service.getDashboard(req.user.companyId);
  }

  /** Pestaña «Dinero» (permiso CACAO_PAGOS): por pagar, por cobrar, por aprobar, valor de inventario y por fijar. */
  @Get('dinero')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO_PAGOS', 'view')
  getDashboardDinero(@Req() req: any) {
    return this.service.getDashboardDinero(req.user.companyId);
  }

  /** Compras de un periodo SIN dinero: `?desde=AAAA-MM-DD&hasta=AAAA-MM-DD`. */
  @Get('compras')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO', 'view')
  getCompras(
    @Req() req: any,
    @Query('desde') desde: string,
    @Query('hasta') hasta: string,
  ) {
    return this.service.getComprasAcopio(req.user.companyId, desde, hasta);
  }

  /** Compras de un periodo CON dinero (compra, precio por quintal, % de la compra). */
  @Get('compras-dinero')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO_PAGOS', 'view')
  getComprasDinero(
    @Req() req: any,
    @Query('desde') desde: string,
    @Query('hasta') hasta: string,
  ) {
    return this.service.getCompras(req.user.companyId, desde, hasta);
  }
}
