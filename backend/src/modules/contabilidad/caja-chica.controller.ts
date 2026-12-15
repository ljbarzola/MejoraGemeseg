import {
  BadRequestException, Body, Controller, Delete, Get, Logger, Param, ParseIntPipe, Patch, Post, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { CajaChicaService, type CajaDto, type IngresoDto, type MovimientoDto, type ReposicionDto } from './caja-chica.service';
import { EmisoresService } from './emisores.service';

type Archivo = { buffer: Buffer; mimetype: string; originalname: string; size: number };

/** Etapa 2 · Caja chica. Sección CONTABILIDAD: lectura `view`, escritura `write`; todo por companyId. Rutas fijas antes que `:id`. */
@Controller('contabilidad')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CajaChicaController {
  private readonly logger = new Logger(CajaChicaController.name);

  constructor(private readonly service: CajaChicaService, private readonly emisores: EmisoresService) {}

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

  @Get('caja-chica/responsables')
  @Section('CONTABILIDAD', 'view')
  responsables(@Req() req: any) {
    return this.service.responsables(this.empresa(req));
  }

  @Get('caja-chica')
  @Section('CONTABILIDAD', 'view')
  async listar(@Req() req: any, @Query('emisores') emisores?: string) {
    const companyId = this.empresa(req);
    return this.service.listar(companyId, await this.emisores.resolver(companyId, emisores));
  }

  @Post('caja-chica')
  @Section('CONTABILIDAD', 'write')
  crear(@Req() req: any, @Body() dto: CajaDto) {
    return this.service.crear(this.empresa(req), req.user.userId, dto ?? {});
  }

  // ───────── Gastos menores (rutas con `movimientos/:movId`) ─────────
  @Post('caja-chica/movimientos/:movId/adjunto')
  @Section('CONTABILIDAD', 'write')
  @UseInterceptors(FileInterceptor('archivo', { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } }))
  adjuntar(@Req() req: any, @Param('movId', ParseIntPipe) movId: number, @UploadedFile() archivo?: Archivo) {
    return this.service.guardarAdjunto(this.empresa(req), movId, archivo);
  }

  @Get('caja-chica/movimientos/:movId/adjunto')
  @Section('CONTABILIDAD', 'view')
  async verAdjunto(@Req() req: any, @Res() res: Response, @Param('movId', ParseIntPipe) movId: number) {
    try {
      const a = await this.service.leerAdjunto(this.empresa(req), movId);
      res.setHeader('Content-Type', a.tipo);
      res.setHeader('Content-Length', a.buffer.length.toString());
      res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(a.nombre)}"`);
      res.end(a.buffer);
    } catch (err) {
      this.fallo(res, err, `No se pudo leer el adjunto del gasto menor ${movId}`, 'No se pudo descargar el archivo. Inténtalo de nuevo.');
    }
  }

  @Delete('caja-chica/movimientos/:movId/adjunto')
  @Section('CONTABILIDAD', 'write')
  quitarAdjunto(@Req() req: any, @Param('movId', ParseIntPipe) movId: number) {
    return this.service.quitarAdjunto(this.empresa(req), movId);
  }

  @Post('caja-chica/movimientos/:movId/anular')
  @Section('CONTABILIDAD', 'write')
  anular(@Req() req: any, @Param('movId', ParseIntPipe) movId: number, @Body() body: { motivo?: string }) {
    return this.service.anularMovimiento(this.empresa(req), movId, body?.motivo);
  }

  @Post('caja-chica/ingresos/:ingId/anular')
  @Section('CONTABILIDAD', 'write')
  anularIngreso(@Req() req: any, @Param('ingId', ParseIntPipe) ingId: number, @Body() body: { motivo?: string }) {
    return this.service.anularIngreso(this.empresa(req), ingId, body?.motivo);
  }

  // ───────── Una caja ─────────
  @Get('caja-chica/:id')
  @Section('CONTABILIDAD', 'view')
  detalle(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.detalle(this.empresa(req), id);
  }

  @Patch('caja-chica/:id')
  @Section('CONTABILIDAD', 'write')
  actualizar(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: CajaDto) {
    return this.service.actualizar(this.empresa(req), id, dto ?? {});
  }

  @Post('caja-chica/:id/cerrar')
  @Section('CONTABILIDAD', 'write')
  cerrar(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.cerrar(this.empresa(req), id);
  }

  @Post('caja-chica/:id/movimientos')
  @Section('CONTABILIDAD', 'write')
  crearMovimiento(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: MovimientoDto) {
    return this.service.crearMovimiento(this.empresa(req), req.user.userId, id, dto ?? {});
  }

  @Post('caja-chica/:id/ingresos')
  @Section('CONTABILIDAD', 'write')
  crearIngreso(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: IngresoDto) {
    return this.service.crearIngreso(this.empresa(req), req.user.userId, id, dto ?? {});
  }

  @Post('caja-chica/:id/reponer')
  @Section('CONTABILIDAD', 'write')
  reponer(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: ReposicionDto) {
    return this.service.reponer(this.empresa(req), req.user.userId, id, dto ?? {});
  }
}
