import {
  BadRequestException, Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { EmisoresService, type EmisorDto } from './emisores.service';

/** Empresas emisoras de Contabilidad (Gemeseg, Megamont, Adasmeg…): lista, alta, edición, activar/desactivar y logo. Sección CONTABILIDAD. */
@Controller('contabilidad/emisores')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class EmisoresController {
  constructor(private readonly emisores: EmisoresService) {}

  private empresa(req: any): number {
    if (!req.user.companyId) throw new BadRequestException('Entra con un usuario de una empresa para ver Contabilidad.');
    return req.user.companyId;
  }

  @Get()
  @Section('CONTABILIDAD', 'view')
  listar(@Req() req: any) {
    return this.emisores.listar(this.empresa(req));
  }

  /** Empresa que se propone al crear un documento (la única marcada en el filtro o la del pilar). */
  @Get('sugerida')
  @Section('CONTABILIDAD', 'view')
  async sugerida(@Req() req: any, @Query('emisores') emisores?: string, @Query('pilar') pilar?: string) {
    const companyId = this.empresa(req);
    const filtro = await this.emisores.resolver(companyId, emisores);
    return { emisorId: await this.emisores.sugerir(companyId, filtro, pilar || null) };
  }

  @Post()
  @Section('CONTABILIDAD', 'write')
  crear(@Req() req: any, @Body() dto: EmisorDto) {
    return this.emisores.crear(this.empresa(req), req.user.userId, dto ?? {});
  }

  @Put(':id')
  @Section('CONTABILIDAD', 'write')
  actualizar(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: EmisorDto) {
    return this.emisores.actualizar(this.empresa(req), id, dto ?? {});
  }

  @Post(':id/activar')
  @Section('CONTABILIDAD', 'write')
  activar(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.emisores.cambiarActivo(this.empresa(req), id, true);
  }

  @Post(':id/desactivar')
  @Section('CONTABILIDAD', 'write')
  desactivar(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.emisores.cambiarActivo(this.empresa(req), id, false);
  }

  @Post(':id/logo')
  @Section('CONTABILIDAD', 'write')
  @UseInterceptors(FileInterceptor('archivo', { storage: memoryStorage(), limits: { fileSize: 400 * 1024 } }))
  subirLogo(@Req() req: any, @Param('id', ParseIntPipe) id: number, @UploadedFile() archivo: { buffer: Buffer; originalname?: string; mimetype?: string } | undefined) {
    return this.emisores.subirLogo(this.empresa(req), id, archivo);
  }

  @Delete(':id/logo')
  @Section('CONTABILIDAD', 'write')
  quitarLogo(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.emisores.quitarLogo(this.empresa(req), id);
  }

  @Get(':id/logo')
  @Section('CONTABILIDAD', 'view')
  async logo(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const l = await this.emisores.leerLogo(this.empresa(req), id);
    if (!l) {
      res.status(404).json({ error: 'Sin logo', message: 'Esta empresa no tiene logo.' });
      return;
    }
    res.setHeader('Content-Type', l.tipo);
    res.setHeader('Cache-Control', 'private, max-age=60');
    res.end(l.buffer);
  }
}
