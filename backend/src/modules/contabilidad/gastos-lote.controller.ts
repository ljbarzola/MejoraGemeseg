import {
  BadRequestException, Body, Controller, Get, Param, ParseIntPipe, Post, Query, Req, UploadedFile, UploadedFiles, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { GastosLoteService, type DecisionFila } from './gastos-lote.service';

type Archivo = { buffer: Buffer; mimetype: string; originalname: string; size: number };

/**
 * Carga en lote de comprobantes recibidos (2026-12-22). La ruta es `gastos-lote` (no `gastos/lote`) para no chocar con `gastos/:id`.
 * Analizar no guarda nada; confirmar guarda lo que la persona dejó marcado. Todo por la empresa de la sesión.
 */
@Controller('contabilidad')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class GastosLoteController {
  constructor(private readonly service: GastosLoteService) {}

  private empresa(req: any): number {
    if (!req.user.companyId) throw new BadRequestException('Entra con un usuario de una empresa para ver Contabilidad.');
    return req.user.companyId;
  }

  @Post('gastos-lote/leer-archivo')
  @Section('CONTABILIDAD', 'write')
  @UseInterceptors(FileInterceptor('archivo', { storage: memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } }))
  leerArchivo(@Req() req: any, @UploadedFile() archivo?: Archivo) {
    return this.service.leerArchivo(this.empresa(req), archivo?.buffer);
  }

  @Post('gastos-lote/analizar-claves')
  @Section('CONTABILIDAD', 'write')
  analizarClaves(@Req() req: any, @Body() body: { claves?: string[]; emisorId?: number }) {
    return this.service.analizarClaves(this.empresa(req), body?.claves ?? [], Number(body?.emisorId) || undefined, req.user.userId);
  }

  @Post('gastos-lote/analizar-xml')
  @Section('CONTABILIDAD', 'write')
  @UseInterceptors(FilesInterceptor('archivos', 50, { storage: memoryStorage(), limits: { fileSize: 2 * 1024 * 1024 } }))
  analizarXml(@Req() req: any, @UploadedFiles() archivos?: Archivo[], @Body('emisorId') emisorId?: string) {
    return this.service.analizarArchivos(
      this.empresa(req), (archivos ?? []).map((a) => ({ nombre: a.originalname, buffer: a.buffer })), Number(emisorId) || undefined, req.user.userId,
    );
  }

  @Post('gastos-lote/confirmar')
  @Section('CONTABILIDAD', 'write')
  confirmar(@Req() req: any, @Body() body: { filas?: DecisionFila[] }) {
    return this.service.confirmar(this.empresa(req), req.user.userId, body?.filas ?? []);
  }

  @Get('comprobantes-recibidos')
  @Section('CONTABILIDAD', 'view')
  listar(@Req() req: any, @Query('estado') estado?: string) {
    return this.service.listarRecibidos(this.empresa(req), estado);
  }

  @Post('comprobantes-recibidos/:id/reintentar')
  @Section('CONTABILIDAD', 'write')
  reintentar(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.reintentar(this.empresa(req), req.user.userId, id);
  }

  @Post('comprobantes-recibidos/:id/reabrir')
  @Section('CONTABILIDAD', 'write')
  reabrir(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.reabrir(this.empresa(req), id);
  }

  @Post('comprobantes-recibidos/:id/revisada')
  @Section('CONTABILIDAD', 'write')
  revisada(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.marcarRevisada(this.empresa(req), id);
  }
}
