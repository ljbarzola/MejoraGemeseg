import {
  BadRequestException, Body, Controller, Delete, Get, Logger, Param, ParseIntPipe, Patch, Post, Query, Req, Res, UploadedFile,
  UseGuards, UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { GastosService, type GastoDto, type PagoGastoDto, type ProveedorDto } from './gastos.service';
import { excelCuentasPorPagar, excelGastos } from './gastos-excel.util';
import { EmisoresService } from './emisores.service';

type Archivo = { buffer: Buffer; mimetype: string; originalname: string; size: number };

/** Lote 1 «Gastos y proveedores» (2026-12-07). Sección CONTABILIDAD: lectura `view`, escritura `write`; todo por companyId. */
@Controller('contabilidad')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class GastosController {
  private readonly logger = new Logger(GastosController.name);

  constructor(private readonly service: GastosService, private readonly emisores: EmisoresService) {}

  private empresa(req: any): number {
    if (!req.user.companyId) throw new BadRequestException('Entra con un usuario de una empresa para ver Contabilidad.');
    return req.user.companyId;
  }

  private enviarExcel(res: Response, buffer: Buffer, nombre: string) {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Length', buffer.length.toString());
    res.setHeader('Content-Disposition', `attachment; filename="${nombre}.xlsx"`);
    res.end(buffer);
  }

  private fallo(res: Response, err: any, contexto: string, porDefecto: string) {
    this.logger.error(`${contexto}: ${err?.message}`);
    const conocido = typeof err?.status === 'number' && err.status < 500;
    const msg = conocido ? err.message : porDefecto;
    res.status(conocido ? err.status : 400).json({ error: msg, message: msg });
  }

  // ───────── Proveedores ─────────
  @Get('proveedores')
  @Section('CONTABILIDAD', 'view')
  async proveedores(@Req() req: any, @Query('emisores') emisores?: string) {
    const companyId = this.empresa(req);
    return this.service.listarProveedores(companyId, await this.emisores.resolver(companyId, emisores));
  }

  @Post('proveedores')
  @Section('CONTABILIDAD', 'write')
  crearProveedor(@Req() req: any, @Body() dto: ProveedorDto) {
    return this.service.crearProveedor(this.empresa(req), req.user.userId, dto ?? {});
  }

  @Get('proveedores/:id')
  @Section('CONTABILIDAD', 'view')
  proveedor(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.getProveedor(this.empresa(req), id);
  }

  /** Categoría (y centro de costo y sustento, si coinciden) según el historial del proveedor, con el motivo. */
  @Get('proveedores/:id/sugerencia')
  @Section('CONTABILIDAD', 'view')
  sugerenciaProveedor(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.sugerenciaProveedor(this.empresa(req), id);
  }

  @Patch('proveedores/:id')
  @Section('CONTABILIDAD', 'write')
  actualizarProveedor(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: ProveedorDto) {
    return this.service.actualizarProveedor(this.empresa(req), id, dto ?? {});
  }

  // ───────── Gastos (las rutas fijas van antes que `gastos/:id`) ─────────
  @Get('gastos/catalogos')
  @Section('CONTABILIDAD', 'view')
  catalogos() {
    return this.service.catalogos();
  }

  @Post('gastos/importar-xml')
  @Section('CONTABILIDAD', 'write')
  @UseInterceptors(FileInterceptor('archivo', { storage: memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } }))
  importarXml(@Req() req: any, @UploadedFile() archivo?: Archivo, @Body('emisorId') emisorId?: string) {
    return this.service.vistaPreviaXml(this.empresa(req), archivo?.buffer, Number(emisorId) || undefined);
  }

  /** Aviso (no bloqueo) de un gasto parecido: mismo proveedor y total, fecha a menos de 3 días, otro número. */
  @Get('gastos/posible-duplicado')
  @Section('CONTABILIDAD', 'view')
  posibleDuplicado(@Req() req: any, @Query('proveedorId') proveedorId?: string, @Query('total') total?: string, @Query('fecha') fecha?: string,
    @Query('numero') numero?: string, @Query('excepto') excepto?: string) {
    return this.service.posiblesDuplicados(this.empresa(req), {
      proveedorId: Number(proveedorId), total: Number(total), fecha: fecha ?? '', numero: numero ?? '', excepto: Number(excepto) || undefined,
    });
  }

  @Get('gastos/por-pagar')
  @Section('CONTABILIDAD', 'view')
  async porPagar(@Req() req: any, @Query('emisores') emisores?: string) {
    const companyId = this.empresa(req);
    return this.service.cuentasPorPagar(companyId, await this.emisores.resolver(companyId, emisores));
  }

  @Get('gastos/por-pagar/excel')
  @Section('CONTABILIDAD', 'view')
  async porPagarExcel(@Req() req: any, @Res() res: Response, @Query('emisores') emisores?: string) {
    try {
      const companyId = this.empresa(req);
      this.enviarExcel(res, await excelCuentasPorPagar(await this.service.cuentasPorPagar(companyId, await this.emisores.resolver(companyId, emisores))), 'cuentas-por-pagar');
    } catch (err) {
      this.fallo(res, err, 'No se pudo generar el Excel de cuentas por pagar', 'No se pudo generar el archivo. Inténtalo de nuevo.');
    }
  }

  @Get('gastos/reporte')
  @Section('CONTABILIDAD', 'view')
  async reporte(@Req() req: any, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('emisores') emisores?: string) {
    const companyId = this.empresa(req);
    return this.service.reporteGastos(companyId, desde, hasta, await this.emisores.resolver(companyId, emisores));
  }

  @Get('gastos/reporte/excel')
  @Section('CONTABILIDAD', 'view')
  async reporteExcel(@Req() req: any, @Res() res: Response, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('emisores') emisores?: string) {
    try {
      const companyId = this.empresa(req);
      const r = await this.service.reporteGastos(companyId, desde, hasta, await this.emisores.resolver(companyId, emisores));
      this.enviarExcel(res, await excelGastos(r), `gastos_${r.periodo.desde}_${r.periodo.hasta}`);
    } catch (err) {
      this.fallo(res, err, 'No se pudo generar el Excel de gastos', 'No se pudo generar el archivo. Inténtalo de nuevo.');
    }
  }

  @Get('gastos/resultado')
  @Section('CONTABILIDAD', 'view')
  async resultado(@Req() req: any, @Query('mes') mes?: string, @Query('emisores') emisores?: string) {
    const companyId = this.empresa(req);
    return this.service.resultadoGestion(companyId, mes, await this.emisores.resolver(companyId, emisores));
  }

  @Get('gastos')
  @Section('CONTABILIDAD', 'view')
  async listar(@Req() req: any, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('proveedorId') proveedorId?: string, @Query('emisores') emisores?: string) {
    const p = Number(proveedorId);
    const companyId = this.empresa(req);
    return this.service.listarGastos(companyId, desde || undefined, hasta || undefined, Number.isInteger(p) && p > 0 ? p : undefined, await this.emisores.resolver(companyId, emisores));
  }

  @Post('gastos')
  @Section('CONTABILIDAD', 'write')
  crear(@Req() req: any, @Body() dto: GastoDto) {
    return this.service.crearGasto(this.empresa(req), req.user.userId, dto ?? {});
  }

  @Get('gastos/:id')
  @Section('CONTABILIDAD', 'view')
  detalle(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.detalleGasto(this.empresa(req), id);
  }

  @Patch('gastos/:id')
  @Section('CONTABILIDAD', 'write')
  actualizar(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: GastoDto) {
    return this.service.actualizarGasto(this.empresa(req), req.user.userId, id, dto ?? {});
  }

  @Post('gastos/:id/anular')
  @Section('CONTABILIDAD', 'write')
  anular(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { motivo?: string }) {
    return this.service.anularGasto(this.empresa(req), id, body?.motivo);
  }

  @Post('gastos/:id/adjunto')
  @Section('CONTABILIDAD', 'write')
  @UseInterceptors(FileInterceptor('archivo', { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } }))
  adjuntar(@Req() req: any, @Param('id', ParseIntPipe) id: number, @UploadedFile() archivo?: Archivo) {
    return this.service.guardarAdjunto(this.empresa(req), id, archivo);
  }

  @Get('gastos/:id/adjunto')
  @Section('CONTABILIDAD', 'view')
  async verAdjunto(@Req() req: any, @Res() res: Response, @Param('id', ParseIntPipe) id: number) {
    try {
      const a = await this.service.leerAdjunto(this.empresa(req), id);
      res.setHeader('Content-Type', a.tipo);
      res.setHeader('Content-Length', a.buffer.length.toString());
      res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(a.nombre)}"`);
      res.end(a.buffer);
    } catch (err) {
      this.fallo(res, err, `No se pudo leer el adjunto del gasto ${id}`, 'No se pudo descargar el archivo. Inténtalo de nuevo.');
    }
  }

  @Delete('gastos/:id/adjunto')
  @Section('CONTABILIDAD', 'write')
  quitarAdjunto(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.quitarAdjunto(this.empresa(req), id);
  }

  @Post('gastos/:id/pagos')
  @Section('CONTABILIDAD', 'write')
  registrarPago(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: PagoGastoDto) {
    return this.service.registrarPago(this.empresa(req), req.user.userId, id, dto ?? {});
  }

  @Delete('pagos-gasto/:pagoId')
  @Section('CONTABILIDAD', 'write')
  eliminarPago(@Req() req: any, @Param('pagoId', ParseIntPipe) pagoId: number) {
    return this.service.eliminarPago(this.empresa(req), pagoId);
  }
}
