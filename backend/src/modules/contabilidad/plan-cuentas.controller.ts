import {
  BadRequestException, Body, Controller, Get, Logger, Param, ParseIntPipe, Post, Put, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { PlanCuentasService, type CuentaDto } from './plan-cuentas.service';
import { MAX_BYTES_PLAN } from './plan-cuentas.util';

type Archivo = { buffer: Buffer; originalname?: string };
const SUBIDA = { storage: memoryStorage(), limits: { fileSize: MAX_BYTES_PLAN } };

/** Plan de cuentas por empresa (M-060). Sección CONTABILIDAD: leer = `view`, todo lo demás = `write`; todo por companyId. */
@Controller('contabilidad/plan-cuentas')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class PlanCuentasController {
  private readonly logger = new Logger(PlanCuentasController.name);

  constructor(private readonly service: PlanCuentasService) {}

  private empresa(req: any): number {
    if (!req.user.companyId) throw new BadRequestException('Entra con un usuario de una empresa para ver Contabilidad.');
    return req.user.companyId;
  }

  @Get()
  @Section('CONTABILIDAD', 'view')
  plan(@Req() req: any, @Query('emisorId') emisorId?: string) {
    return this.service.plan(this.empresa(req), emisorId);
  }

  @Get('excel')
  @Section('CONTABILIDAD', 'view')
  async excel(@Req() req: any, @Res() res: Response, @Query('emisorId') emisorId?: string) {
    try {
      const { buffer, nombre } = await this.service.excel(this.empresa(req), emisorId);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Length', buffer.length.toString());
      res.setHeader('Content-Disposition', `attachment; filename="${nombre}.xlsx"`);
      res.end(buffer);
    } catch (err: any) {
      this.logger.error(`Descarga del plan de cuentas: ${err?.message}`);
      const conocido = typeof err?.status === 'number' && err.status < 500;
      const msg = conocido ? err.message : 'No se pudo preparar la descarga. Inténtalo de nuevo.';
      res.status(conocido ? err.status : 400).json({ error: msg, message: msg });
    }
  }

  @Get('categorias')
  @Section('CONTABILIDAD', 'view')
  categorias(@Req() req: any, @Query('emisorId') emisorId?: string) {
    return this.service.categorias(this.empresa(req), emisorId);
  }

  @Put('categorias')
  @Section('CONTABILIDAD', 'write')
  guardarCategorias(@Req() req: any, @Body() body: { emisorId?: unknown; asignaciones?: unknown }) {
    return this.service.guardarCategorias(this.empresa(req), req.user.userId, body?.emisorId, body?.asignaciones);
  }

  @Post('deshacer')
  @Section('CONTABILIDAD', 'write')
  deshacer(@Req() req: any, @Body() body: { emisorId?: unknown }) {
    return this.service.deshacer(this.empresa(req), body?.emisorId);
  }

  @Post('importar/vista-previa')
  @Section('CONTABILIDAD', 'write')
  @UseInterceptors(FileInterceptor('archivo', SUBIDA))
  vistaPrevia(@Req() req: any, @Body() body: { emisorId?: string }, @UploadedFile() archivo?: Archivo) {
    return this.service.vistaPreviaImportacion(this.empresa(req), body?.emisorId, archivo?.buffer);
  }

  @Post('importar')
  @Section('CONTABILIDAD', 'write')
  @UseInterceptors(FileInterceptor('archivo', SUBIDA))
  importar(@Req() req: any, @Body() body: { emisorId?: string }, @UploadedFile() archivo?: Archivo) {
    return this.service.importar(this.empresa(req), req.user.userId, body?.emisorId, archivo?.buffer);
  }

  @Post()
  @Section('CONTABILIDAD', 'write')
  crear(@Req() req: any, @Body() dto: CuentaDto) {
    return this.service.crear(this.empresa(req), req.user.userId, dto ?? {});
  }

  @Put(':id')
  @Section('CONTABILIDAD', 'write')
  editar(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: CuentaDto) {
    return this.service.editar(this.empresa(req), req.user.userId, id, dto ?? {});
  }

  @Post(':id/desactivar')
  @Section('CONTABILIDAD', 'write')
  desactivar(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { emisorId?: unknown }) {
    return this.service.cambiarActiva(this.empresa(req), req.user.userId, id, false, body?.emisorId);
  }

  @Post(':id/activar')
  @Section('CONTABILIDAD', 'write')
  activar(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { emisorId?: unknown }) {
    return this.service.cambiarActiva(this.empresa(req), req.user.userId, id, true, body?.emisorId);
  }
}
