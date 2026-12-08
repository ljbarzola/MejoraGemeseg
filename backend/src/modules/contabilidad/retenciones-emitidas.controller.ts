import { BadRequestException, Body, Controller, Get, Logger, Param, ParseIntPipe, Patch, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { RetencionesEmitidasService, type EmitirRetencionDto } from './retenciones-emitidas.service';
import { RetencionPdfService } from './retencion-pdf.service';

/** Etapa 2 · Retenciones emitidas a proveedores. Sección CONTABILIDAD: lectura `view`, escritura `write`; todo por companyId. */
@Controller('contabilidad')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class RetencionesEmitidasController {
  private readonly logger = new Logger(RetencionesEmitidasController.name);

  constructor(
    private readonly service: RetencionesEmitidasService,
    private readonly pdf: RetencionPdfService,
  ) {}

  private empresa(req: any): number {
    if (!req.user.companyId) throw new BadRequestException('Entra con un usuario de una empresa para ver Contabilidad.');
    return req.user.companyId;
  }

  private fallo(res: Response, err: any, contexto: string, porDefecto: string) {
    this.logger.error(`${contexto}: ${err?.message}`);
    const conocido = typeof err?.status === 'number' && err.status < 500;
    const msg = conocido ? err.message : porDefecto;
    res.status(conocido ? err.status : 400).json({ error: msg, message: msg });
  }

  // ───────── Configuración (rutas fijas antes que `:id`) ─────────
  @Get('retenciones-emitidas/config')
  @Section('CONTABILIDAD', 'view')
  config(@Req() req: any) {
    return this.service.config(this.empresa(req));
  }

  @Put('retenciones-emitidas/serie')
  @Section('CONTABILIDAD', 'write')
  serie(@Req() req: any, @Body() dto: { establecimiento?: string; puntoEmision?: string; siguiente?: number }) {
    return this.service.guardarSerie(this.empresa(req), dto ?? {});
  }

  @Post('retenciones-emitidas/codigos')
  @Section('CONTABILIDAD', 'write')
  crearCodigo(@Req() req: any, @Body() dto: { impuesto?: string; codigo?: string; descripcion?: string; porcentaje?: number }) {
    return this.service.crearCodigo(this.empresa(req), dto ?? {});
  }

  @Patch('retenciones-emitidas/codigos/:id')
  @Section('CONTABILIDAD', 'write')
  actualizarCodigo(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: { descripcion?: string; porcentaje?: number; activo?: boolean }) {
    return this.service.actualizarCodigo(this.empresa(req), id, dto ?? {});
  }

  // ───────── Desde un gasto ─────────
  @Get('gastos/:id/retencion/propuesta')
  @Section('CONTABILIDAD', 'view')
  propuesta(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.propuesta(this.empresa(req), id);
  }

  @Post('gastos/:id/retencion')
  @Section('CONTABILIDAD', 'write')
  emitir(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: EmitirRetencionDto) {
    return this.service.emitir(this.empresa(req), req.user.userId, id, dto ?? {});
  }

  // ───────── Retenciones ─────────
  @Get('retenciones-emitidas')
  @Section('CONTABILIDAD', 'view')
  listar(@Req() req: any, @Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    return this.service.listar(this.empresa(req), desde || undefined, hasta || undefined);
  }

  @Get('retenciones-emitidas/:id')
  @Section('CONTABILIDAD', 'view')
  detalle(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.detalle(this.empresa(req), id);
  }

  @Get('retenciones-emitidas/:id/pdf')
  @Section('CONTABILIDAD', 'view')
  async verPdf(@Req() req: any, @Res() res: Response, @Param('id', ParseIntPipe) id: number) {
    try {
      const empresa = this.empresa(req);
      const ret = await this.service.detalle(empresa, id);
      const emisor = await this.service.datosEmisor(empresa);
      const buffer = await this.pdf.generar(ret, emisor, this.service.nombreTipoComprobante(ret.gasto.tipoComprobante));
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Length', buffer.length.toString());
      res.setHeader('Content-Disposition', `attachment; filename="retencion-${ret.numero}.pdf"`);
      res.end(buffer);
    } catch (err) {
      this.fallo(res, err, `No se pudo generar el PDF de la retención ${id}`, 'No se pudo generar el PDF. Inténtalo de nuevo.');
    }
  }

  @Post('retenciones-emitidas/:id/anular')
  @Section('CONTABILIDAD', 'write')
  anular(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { motivo?: string }) {
    return this.service.anular(this.empresa(req), id, body?.motivo);
  }

  @Patch('retenciones-emitidas/:id')
  @Section('CONTABILIDAD', 'write')
  autorizacion(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: { autorizacion?: string }) {
    return this.service.actualizarAutorizacion(this.empresa(req), id, dto ?? {});
  }
}
