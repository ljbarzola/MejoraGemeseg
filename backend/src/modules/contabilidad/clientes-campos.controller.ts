import { BadRequestException, Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { ClientesCamposService } from './clientes-campos.service';

/** Campos propios de Contabilidad para los clientes. Ventas no tiene acceso: la sección es CONTABILIDAD. */
@Controller('contabilidad/clientes-campos')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class ClientesCamposController {
  constructor(private readonly service: ClientesCamposService) {}

  private empresa(req: any): number {
    if (!req.user.companyId) throw new BadRequestException('Entra con un usuario de una empresa para ver Contabilidad.');
    return req.user.companyId;
  }

  @Get()
  @Section('CONTABILIDAD', 'view')
  todo(@Req() req: any) {
    return this.service.todo(this.empresa(req));
  }

  @Post()
  @Section('CONTABILIDAD', 'write')
  crear(@Req() req: any, @Body() dto: Record<string, unknown>) {
    return this.service.crear(this.empresa(req), dto ?? {});
  }

  @Put('orden')
  @Section('CONTABILIDAD', 'write')
  ordenar(@Req() req: any, @Body() body: { ids?: number[] }) {
    return this.service.ordenar(this.empresa(req), body?.ids);
  }

  @Put('cliente/:salesClientId')
  @Section('CONTABILIDAD', 'write')
  guardarValores(@Req() req: any, @Param('salesClientId', ParseIntPipe) id: number, @Body() body: { valores?: Record<string, unknown> }) {
    return this.service.guardarValores(this.empresa(req), id, body?.valores);
  }

  @Patch(':id')
  @Section('CONTABILIDAD', 'write')
  editar(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: Record<string, unknown>) {
    return this.service.editar(this.empresa(req), id, dto ?? {});
  }

  @Delete(':id')
  @Section('CONTABILIDAD', 'write')
  quitar(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.quitar(this.empresa(req), id);
  }

  @Post(':id/restaurar')
  @Section('CONTABILIDAD', 'write')
  restaurar(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.quitar(this.empresa(req), id, true);
  }
}
