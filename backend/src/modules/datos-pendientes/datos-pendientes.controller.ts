import { Body, Controller, Get, Param, ParseIntPipe, Patch, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { AreaPendiente, DatosPendientesService } from './datos-pendientes.service';

interface AuthedRequest {
  user: { userId: number; email: string; role: string; companyId: number };
}

/**
 * Avisos de datos pendientes por área (2026-12-16). Cada área ve y resuelve SOLO los suyos (OPERACIONES, RRHH y CONTRATACION_PUBLICA, cada una con su sección):
 * el permiso se valida aquí, no solo en la pantalla. Ver = leer; escribir = marcar como resuelto.
 */
@Controller('datos-pendientes')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class DatosPendientesController {
  constructor(private readonly servicio: DatosPendientesService) {}

  private listar(req: AuthedRequest, area: AreaPendiente, todos?: string) {
    return this.servicio.listar(req.user.companyId, area, todos === 'true');
  }
  private marcar(req: AuthedRequest, area: AreaPendiente, id: number, b: Record<string, unknown>) {
    return this.servicio.marcar(req.user.companyId, area, id, b?.resuelto !== false, req.user.userId);
  }

  @Get('operaciones') @Section('OPERACIONES', 'view')
  listarOperaciones(@Req() req: AuthedRequest, @Query('todos') todos?: string) {
    return this.listar(req, 'OPERACIONES', todos);
  }
  @Patch('operaciones/:id') @Section('OPERACIONES', 'write')
  marcarOperaciones(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() b: Record<string, unknown>) {
    return this.marcar(req, 'OPERACIONES', id, b);
  }

  @Get('contratacion-publica') @Section('CONTRATACION_PUBLICA', 'view')
  listarCp(@Req() req: AuthedRequest, @Query('todos') todos?: string) {
    return this.listar(req, 'CONTRATACION_PUBLICA', todos);
  }
  @Patch('contratacion-publica/:id') @Section('CONTRATACION_PUBLICA', 'write')
  marcarCp(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() b: Record<string, unknown>) {
    return this.marcar(req, 'CONTRATACION_PUBLICA', id, b);
  }

  @Get('rrhh') @Section('RRHH', 'view')
  listarRrhh(@Req() req: AuthedRequest, @Query('todos') todos?: string) {
    return this.listar(req, 'RRHH', todos);
  }
  @Patch('rrhh/:id') @Section('RRHH', 'write')
  marcarRrhh(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() b: Record<string, unknown>) {
    return this.marcar(req, 'RRHH', id, b);
  }
}
