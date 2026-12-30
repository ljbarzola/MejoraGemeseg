import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Section } from '../../common/decorators/section.decorator';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { CotizadorCustodiaService } from '../ventas/cotizador-custodia.service';
import { CobroViajesService } from './cobro-viajes.service';

/**
 * El cotizador de custodia de Ventas, para poner el precio de un viaje desde Contabilidad: solo tarifas y cálculo (la misma
 * lógica, sin copiar fórmulas). No crea cotizaciones ni cambia tarifas, y no pide permiso de Ventas.
 */
@Controller('contabilidad/cotizador-custodia')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CotizadorCustodiaContaController {
  constructor(
    private readonly custodia: CotizadorCustodiaService,
    private readonly cobro: CobroViajesService,
  ) {}

  @Get('tarifas')
  @Section('CONTABILIDAD', 'view')
  tarifas(@Req() req: any) {
    return this.custodia.tarifas(req.user.companyId);
  }

  @Post('calcular')
  @HttpCode(200)
  @Section('CONTABILIDAD', 'view')
  calcular(@Req() req: any, @Body() body: unknown) {
    return this.custodia.calcular(req.user.companyId, body);
  }

  /** Km reales del viaje (recorrido, marcas de campo o ruta planificada) para precargar el cotizador; null = sin datos. */
  @Get('viaje/:id/km')
  @Section('CONTABILIDAD', 'view')
  async km(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return { km: await this.cobro.kmDeViaje(req.user.companyId, id) };
  }
}
