import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { CotizadorFichasService } from './cotizador-fichas.service';
import {
  CreateCotFichaDto,
  EstadoCotFichaDto,
  GenerarCotFichaDto,
  GenerarPendientesDto,
  UpdateCotFichaDto,
} from './dto/cotizador-fichas.dto';

// Fichas comerciales del Cotizador (Ventas y CRM). Rutas fijas antes que las de `:id`.
// Verlas: quien usa Ventas. Crear, editar, aprobar y pedir borradores a la IA: quien tiene «Escribir» en Ventas.
@Controller('ventas/cotizador/fichas')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CotizadorFichasController {
  constructor(private readonly fichas: CotizadorFichasService) {}

  @Get()
  @Section('VENTAS', 'view')
  listar(@Req() req: any) {
    return this.fichas.listar(req.user.companyId);
  }

  @Get('pendientes')
  @Section('VENTAS', 'view')
  pendientes(@Req() req: any) {
    return this.fichas.pendientes(req.user.companyId);
  }

  @Post('generar')
  @Section('VENTAS', 'write')
  generar(@Req() req: any, @Body() dto: GenerarCotFichaDto) {
    return this.fichas.generarBorrador(req.user.companyId, req.user.userId, dto);
  }

  @Post('generar-pendientes')
  @Section('VENTAS', 'write')
  generarPendientes(@Req() req: any, @Body() dto: GenerarPendientesDto) {
    return this.fichas.generarPendientes(req.user.companyId, req.user.userId, dto.limite);
  }

  @Post()
  @Section('VENTAS', 'write')
  crear(@Req() req: any, @Body() dto: CreateCotFichaDto) {
    return this.fichas.crear(req.user.companyId, req.user.userId, dto);
  }

  @Put(':id')
  @Section('VENTAS', 'write')
  actualizar(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateCotFichaDto) {
    return this.fichas.actualizar(req.user.companyId, id, dto);
  }

  @Patch(':id/estado')
  @Section('VENTAS', 'write')
  estado(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: EstadoCotFichaDto) {
    return this.fichas.cambiarEstado(req.user.companyId, req.user.userId, id, dto.estado);
  }

  @Delete(':id')
  @Section('VENTAS', 'write')
  eliminar(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.fichas.eliminar(req.user.companyId, id);
  }
}
