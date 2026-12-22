import {
  BadRequestException, Body, Controller, Delete, Get, Logger, Param, ParseIntPipe, Post, Put, Query, Req, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { ConciliacionService } from './conciliacion.service';
import { MAX_BYTES_EXTRACTO, type Mapeo } from './conciliacion.util';
import { ExtractoLectorService } from './extracto-lector.service';
import { MAX_BYTES_EXTRACTO_IA } from './extracto-lector.util';
import { EmisoresService } from './emisores.service';

type Archivo = { buffer: Buffer; originalname?: string };

/** Conciliación bancaria (2026-12-09). Sección CONTABILIDAD: ver = consultar; escribir = subir, conciliar y deshacer. */
@Controller('contabilidad/conciliacion')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class ConciliacionController {
  private readonly logger = new Logger(ConciliacionController.name);

  constructor(private readonly service: ConciliacionService, private readonly lector: ExtractoLectorService, private readonly emisores: EmisoresService) {}

  private empresa(req: any): number {
    if (!req.user.companyId) throw new BadRequestException('Entra con un usuario de una empresa para ver Contabilidad.');
    return req.user.companyId;
  }

  @Post('vista-previa')
  @Section('CONTABILIDAD', 'write')
  @UseInterceptors(FileInterceptor('archivo', { storage: memoryStorage(), limits: { fileSize: MAX_BYTES_EXTRACTO } }))
  vistaPrevia(@UploadedFile() archivo?: Archivo) {
    return this.service.vistaPrevia(archivo?.buffer);
  }

  @Post('importar')
  @Section('CONTABILIDAD', 'write')
  @UseInterceptors(FileInterceptor('archivo', { storage: memoryStorage(), limits: { fileSize: MAX_BYTES_EXTRACTO } }))
  importar(@Req() req: any, @Body() body: { mapeo?: string; nombre?: string; banco?: string; cuenta?: string; emisorId?: string }, @UploadedFile() archivo?: Archivo) {
    let mapeo: Partial<Mapeo> | undefined;
    try {
      mapeo = body?.mapeo ? JSON.parse(body.mapeo) : undefined;
    } catch {
      throw new BadRequestException('El mapeo de columnas no es válido.');
    }
    return this.service.importar(this.empresa(req), req.user.userId, archivo?.buffer, mapeo, {
      nombre: body?.nombre || archivo?.originalname, banco: body?.banco, cuenta: body?.cuenta, emisorId: body?.emisorId,
    });
  }

  /** Lee un PDF o una imagen con IA y devuelve los movimientos para revisarlos; NO guarda nada. */
  @Post('leer-con-ia')
  @Section('CONTABILIDAD', 'write')
  @UseInterceptors(FileInterceptor('archivo', { storage: memoryStorage(), limits: { fileSize: MAX_BYTES_EXTRACTO_IA } }))
  leerConIa(@Req() req: any, @UploadedFile() archivo?: Archivo) {
    return this.lector.leer(archivo?.buffer, { companyId: this.empresa(req), userId: req.user.userId });
  }

  /** Importa los movimientos que la persona revisó (y pudo corregir o quitar) en la vista previa de la lectura con IA. */
  @Post('importar-revisado')
  @Section('CONTABILIDAD', 'write')
  importarRevisado(@Req() req: any, @Body() body: { movimientos?: unknown; nombre?: string; banco?: string; cuenta?: string; emisorId?: unknown }) {
    return this.service.importarRevisado(this.empresa(req), req.user.userId, body);
  }

  @Get('extractos')
  @Section('CONTABILIDAD', 'view')
  async extractos(@Req() req: any, @Query('emisores') emisores?: string) {
    const companyId = this.empresa(req);
    return this.service.listarExtractos(companyId, await this.emisores.resolver(companyId, emisores));
  }

  @Get('extractos/:id')
  @Section('CONTABILIDAD', 'view')
  detalle(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.detalle(this.empresa(req), id);
  }

  @Delete('extractos/:id')
  @Section('CONTABILIDAD', 'write')
  eliminar(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.eliminarExtracto(this.empresa(req), id);
  }

  @Post('extractos/:id/confirmar')
  @Section('CONTABILIDAD', 'write')
  confirmar(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { items?: { movId?: number; clave?: string }[] }) {
    return this.service.confirmarPropuestas(this.empresa(req), req.user.userId, id, body?.items ?? []);
  }

  @Get('movimientos/:id/candidatos')
  @Section('CONTABILIDAD', 'view')
  candidatos(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Query('q') q?: string) {
    return this.service.candidatos(this.empresa(req), id, q);
  }

  @Post('movimientos/:id/conciliar')
  @Section('CONTABILIDAD', 'write')
  conciliar(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { parejas?: { tipo?: string; ids?: number[] }[] }) {
    return this.service.conciliar(this.empresa(req), req.user.userId, id, body?.parejas ?? []);
  }

  @Post('movimientos/:id/deshacer')
  @Section('CONTABILIDAD', 'write')
  deshacer(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.deshacer(this.empresa(req), id);
  }

  /** Un cargo del banco sin comprobante (comisión, mantenimiento): crea el gasto y lo concilia, sin pedir datos de factura. */
  @Post('movimientos/:id/registrar-gasto')
  @Section('CONTABILIDAD', 'write')
  registrarGasto(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { descripcion?: string }) {
    return this.service.registrarCargoBanco(this.empresa(req), req.user.userId, id, body?.descripcion);
  }

  /** Nota libre en cualquier movimiento; `nota` vacía la borra. */
  @Put('movimientos/:id/nota')
  @Section('CONTABILIDAD', 'write')
  nota(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { nota?: string }) {
    return this.service.guardarNota(this.empresa(req), req.user.userId, id, body?.nota);
  }

  @Post('movimientos/:id/sin-pareja')
  @Section('CONTABILIDAD', 'write')
  sinPareja(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { nota?: string }) {
    return this.service.marcarSinPareja(this.empresa(req), req.user.userId, id, body?.nota);
  }
}
