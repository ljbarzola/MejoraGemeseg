import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Section } from '../../common/decorators/section.decorator';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { VentasUbicacionesService } from '../ventas/ventas-ubicaciones.service';
import { CustodiasDireccionesService } from './custodias-direcciones.service';
import { DireccionSalidaDto, OrdenDireccionesDto } from './dto/custodias-direcciones.dto';

interface AuthedRequest {
  user: { userId: number; companyId: number | null };
}

/** Direcciones de salida por cliente. Ver: quien ve Custodias; cambiar: quien escribe en Custodias. */
@Controller('custodias-direcciones')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CustodiasDireccionesController {
  constructor(
    private readonly service: CustodiasDireccionesService,
    private readonly ubicaciones: VentasUbicacionesService,
  ) {}

  // El buscador de lugares de Ventas pide permiso de Ventas; quien solo usa Custodias busca por aquí.
  @Get('buscar-lugar')
  @Section('CUSTODIAS', 'view')
  buscarLugar(@Query('q') q?: string) {
    return this.ubicaciones.buscar(q);
  }

  @Get('viaje/:custodiaId')
  @Section('CUSTODIAS', 'view')
  deViaje(@Req() req: AuthedRequest, @Param('custodiaId', ParseIntPipe) custodiaId: number) {
    return this.service.deViaje(req.user.companyId, custodiaId);
  }

  @Get('cliente/:clienteId')
  @Section('CUSTODIAS', 'view')
  listar(@Req() req: AuthedRequest, @Param('clienteId', ParseIntPipe) clienteId: number) {
    return this.service.listar(req.user.companyId, clienteId);
  }

  @Post('cliente/:clienteId')
  @Section('CUSTODIAS', 'write')
  crear(@Req() req: AuthedRequest, @Param('clienteId', ParseIntPipe) clienteId: number, @Body() dto: DireccionSalidaDto) {
    return this.service.crear(req.user.companyId, req.user.userId, clienteId, dto);
  }

  @Put('cliente/:clienteId/orden')
  @Section('CUSTODIAS', 'write')
  ordenar(@Req() req: AuthedRequest, @Param('clienteId', ParseIntPipe) clienteId: number, @Body() dto: OrdenDireccionesDto) {
    return this.service.ordenar(req.user.companyId, clienteId, dto.ids);
  }

  @Patch(':id')
  @Section('CUSTODIAS', 'write')
  editar(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() dto: DireccionSalidaDto) {
    return this.service.editar(req.user.companyId, req.user.userId, id, dto);
  }

  @Post(':id/por-defecto')
  @Section('CUSTODIAS', 'write')
  porDefecto(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.service.porDefecto(req.user.companyId, id);
  }

  @Post(':id/quitar')
  @Section('CUSTODIAS', 'write')
  quitar(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.service.quitar(req.user.companyId, req.user.userId, id);
  }

  @Post(':id/restaurar')
  @Section('CUSTODIAS', 'write')
  restaurar(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Query('defecto') defecto?: string) {
    return this.service.restaurar(req.user.companyId, id, defecto === '1');
  }
}
