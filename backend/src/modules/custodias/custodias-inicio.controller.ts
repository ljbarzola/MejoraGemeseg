import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, Req, UseGuards, BadRequestException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Section } from '../../common/decorators/section.decorator';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { CustodiasInicioService } from './custodias-inicio.service';
import { CustodiasCobroHechosService } from './custodias-cobro-hechos.service';

/**
 * Fase 2 (2026-12-15): inicio de custodia («Por salir» y aviso «sin iniciar») y hechos para el cobro. Va declarado ANTES
 * que CustodiasController en el módulo (rutas fijas `inicio/*` no deben caer en `:id`). Permisos: ver para mirar, escribir
 * para guardar. Operaciones nunca ve ni escribe dinero aquí.
 */
@Controller('custodias')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CustodiasInicioController {
  constructor(
    private readonly inicio: CustodiasInicioService,
    private readonly hechos: CustodiasCobroHechosService,
  ) {}

  private empresa(req: { user: { companyId: number | null } }): number {
    if (!req.user.companyId) throw new BadRequestException('Tu usuario no tiene una empresa asignada.');
    return req.user.companyId;
  }

  @Get('inicio/config')
  @Section('CUSTODIAS', 'view')
  config(@Req() req: any) {
    return this.inicio.config(this.empresa(req));
  }

  @Put('inicio/config')
  @Section('CUSTODIAS', 'write')
  guardarConfig(@Body() body: { sinIniciarMin?: unknown; porSalirMin?: unknown } | undefined, @Req() req: any) {
    return this.inicio.guardarConfig(this.empresa(req), body);
  }

  @Get('inicio/por-salir')
  @Section('CUSTODIAS', 'view')
  porSalir(@Req() req: any) {
    return this.inicio.porIniciar(this.empresa(req));
  }

  @Get(':id/cobro-hechos')
  @Section('CUSTODIAS', 'view')
  hechosDe(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.hechos.obtener(this.empresa(req), id);
  }

  @Put(':id/cobro-hechos')
  @Section('CUSTODIAS', 'write')
  guardarHechos(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @Req() req: any) {
    return this.hechos.guardar(this.empresa(req), id, req.user.userId, body);
  }

  /** Novedad para cobrar (espera extra, km adicionales, gasto…), en cualquier estado del viaje. Avisa a Contabilidad. */
  @Post(':id/cobro-novedades')
  @Section('CUSTODIAS', 'write')
  agregarNovedad(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @Req() req: any) {
    return this.hechos.agregarNovedad(this.empresa(req), id, req.user.userId, body);
  }

  @Delete(':id/cobro-novedades/:novedadId')
  @Section('CUSTODIAS', 'write')
  quitarNovedad(@Param('id', ParseIntPipe) id: number, @Param('novedadId') novedadId: string, @Req() req: any) {
    return this.hechos.quitarNovedad(this.empresa(req), id, req.user.userId, String(novedadId).slice(0, 60));
  }
}
