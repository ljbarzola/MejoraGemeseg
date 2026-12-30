import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Section } from '../../common/decorators/section.decorator';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { CotizadorCustodiaService } from '../ventas/cotizador-custodia.service';

/**
 * Las tarifas del cotizador de custodia móvil editadas desde Contabilidad (2026-12-30): la misma fila que Ventas →
 * Configuración, con su propio permiso (escritura de Contabilidad) y el mismo historial.
 */
@Controller('contabilidad/tarifas-cotizador')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class TarifasCotizadorContaController {
  constructor(private readonly custodia: CotizadorCustodiaService) {}

  @Get()
  @Section('CONTABILIDAD', 'view')
  tarifas(@Req() req: any) {
    return this.custodia.tarifas(req.user.companyId);
  }

  @Get('historial')
  @Section('CONTABILIDAD', 'view')
  historial(@Req() req: any) {
    return this.custodia.historial(req.user.companyId);
  }

  @Put()
  @Section('CONTABILIDAD', 'write')
  guardar(@Req() req: any, @Body() body: unknown) {
    return this.custodia.guardarTarifas(req.user.companyId, req.user.userId, body, 'Contabilidad');
  }
}
