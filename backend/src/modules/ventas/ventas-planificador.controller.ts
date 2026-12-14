import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { VentasPlanificadorService } from './ventas-planificador.service';

// Agente Planificador de Visitas (2026-11-27). Cada vendedor ve y decide SUS propuestas; gerencia (ADMIN/MANAGER)
// mira las de todos los vendedores de su empresa (por defecto) o las de uno con ?userId=. Un vendedor que mande
// ?userId= ajeno no cambia nada: el servidor lo ignora. Nada se agenda solo: aceptar crea la visita, rechazar pide un motivo.
@Controller('ventas/planificador')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class VentasPlanificadorController {
  constructor(private readonly planificador: VentasPlanificadorService) {}

  private esGerencia(req: any): boolean {
    return req.user.role === 'ADMIN' || req.user.role === 'MANAGER';
  }

  @Get()
  @Section('VENTAS', 'view')
  listar(@Req() req: any, @Query('semana') semana?: string, @Query('userId') userId?: string) {
    // Vendedor: siempre lo suyo. Gerencia: sin `userId` (o «todos») las de todo el equipo; con `userId`, las de esa persona.
    if (!this.esGerencia(req)) return this.planificador.listar(req.user.companyId, req.user.userId, semana);
    if (!userId || userId === 'todos') return this.planificador.listar(req.user.companyId, null, semana);
    const otro = Number(userId);
    return this.planificador.listar(req.user.companyId, Number.isInteger(otro) ? otro : req.user.userId, semana);
  }

  // Lo que quedó fuera de la semana por la zona (lejos o sin ubicación), para que la persona decida si lo agrega.
  @Get('fuera')
  @Section('VENTAS', 'view')
  fuera(@Req() req: any) {
    return this.planificador.listarFuera(req.user.companyId, req.user.userId);
  }

  @Post('incluir')
  @Section('VENTAS', 'write')
  incluir(@Req() req: any, @Body() body: { salesClientId?: number }) {
    return this.planificador.incluirFuera(req.user.companyId, req.user.userId, Number(body?.salesClientId));
  }

  @Post('generar')
  @Section('VENTAS', 'write')
  generar(@Req() req: any, @Body() body: { regenerar?: boolean; ajuste?: string }) {
    return this.planificador.generarParaUsuario(req.user.companyId, req.user.userId, {
      regenerar: !!body?.regenerar,
      ajuste: typeof body?.ajuste === 'string' && body.ajuste.trim() ? body.ajuste.trim() : undefined,
      pedidoPorId: req.user.userId,
    });
  }

  @Post(':id/aceptar')
  @Section('VENTAS', 'write')
  aceptar(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { dia?: string }) {
    return this.planificador.aceptar(id, req.user.companyId, { userId: req.user.userId, role: req.user.role }, body?.dia);
  }

  @Post(':id/rechazar')
  @Section('VENTAS', 'write')
  rechazar(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { motivo?: string }) {
    return this.planificador.rechazar(id, req.user.companyId, { userId: req.user.userId, role: req.user.role }, body?.motivo ?? '');
  }

  @Post(':id/eliminar')
  @Section('VENTAS', 'write')
  eliminar(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.planificador.eliminar(id, req.user.companyId, { userId: req.user.userId, role: req.user.role });
  }
}
