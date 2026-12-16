import { BadRequestException, Body, Controller, Get, Logger, Param, ParseIntPipe, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { Section } from '../../common/decorators/section.decorator';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { PrismaService } from '../../prisma/prisma.service';
import { CobroViajesService } from './cobro-viajes.service';
import { EmisoresService } from './emisores.service';
import { generarExcelCobro, generarPdfCobro } from './cobro-viajes-export.util';

/** Cobro de custodias («Viajes por cobrar», Fase 2, 2026-12-15). Sección CONTABILIDAD: ver para mirar y exportar, escribir para fijar precios. */
@Controller('contabilidad/cobro-viajes')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CobroViajesController {
  private readonly logger = new Logger(CobroViajesController.name);

  constructor(
    private readonly service: CobroViajesService,
    private readonly prisma: PrismaService,
    private readonly emisores: EmisoresService,
  ) {}

  private empresa(req: any): number {
    if (!req.user.companyId) throw new BadRequestException('Entra con un usuario de una empresa para ver Contabilidad.');
    return req.user.companyId;
  }

  @Get()
  @Section('CONTABILIDAD', 'view')
  async hoja(@Req() req: any, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string, @Query('emisores') emisores?: string) {
    const companyId = this.empresa(req);
    return this.service.hoja(companyId, desde, hasta, cliente, undefined, await this.emisores.resolver(companyId, emisores));
  }

  @Put('precios')
  @Section('CONTABILIDAD', 'write')
  precios(@Req() req: any, @Body() body: any) {
    return this.service.guardarPrecios(this.empresa(req), req.user.userId, body ?? {});
  }

  /** Vincula los viajes a un cliente del Directorio (elegido o creado aquí mismo) para poder facturarlos. */
  @Put('vincular-cliente')
  @Section('CONTABILIDAD', 'write')
  vincularCliente(@Req() req: any, @Body() body: any) {
    return this.service.vincularCliente(this.empresa(req), req.user.userId, body ?? {});
  }

  @Get(':id/bitacora')
  @Section('CONTABILIDAD', 'view')
  bitacora(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.bitacora(this.empresa(req), id);
  }

  private async exportar(req: any, res: Response, formato: 'excel' | 'pdf', ids?: string, desde?: string, hasta?: string, cliente?: string) {
    try {
      const companyId = this.empresa(req);
      const lista = (ids ?? '').split(',').map((s) => Number(s)).filter((n) => Number.isInteger(n) && n > 0).slice(0, 500);
      if (!lista.length && !desde && !hasta && !cliente) throw new BadRequestException('Elige los viajes o un rango de fechas para exportar.');
      const filas = await this.service.hoja(companyId, desde, hasta, cliente, lista.length ? lista : undefined);
      if (!filas.length) throw new BadRequestException('No hay viajes para exportar con esos datos.');
      const clientes = [...new Set(filas.map((f) => f.cliente))];
      const empresa = await this.prisma.company.findUnique({ where: { id: companyId }, select: { name: true } });
      const fechas = filas.map((f) => f.fecha).sort();
      const periodo = `Viajes del ${fechas[0].split('-').reverse().join('/')} al ${fechas[fechas.length - 1].split('-').reverse().join('/')}`;
      const datos = { empresa: empresa?.name ?? '', cliente: clientes.length === 1 ? clientes[0] : 'Varios clientes', periodo, filas };
      const slug = (datos.cliente || 'cliente').replace(/[^\w]+/g, '_').slice(0, 40);
      const buffer = formato === 'excel' ? await generarExcelCobro(datos) : await generarPdfCobro(datos);
      res.setHeader('Content-Type', formato === 'excel' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf');
      res.setHeader('Content-Length', buffer.length.toString());
      res.setHeader('Content-Disposition', `attachment; filename="detalle_servicios_${slug}.${formato === 'excel' ? 'xlsx' : 'pdf'}"`);
      res.end(buffer);
    } catch (e) {
      const msg = e instanceof BadRequestException ? String((e.getResponse() as any)?.message ?? e.message) : 'No se pudo generar el archivo. Inténtalo de nuevo.';
      if (!(e instanceof BadRequestException)) this.logger.error(`Exportación de la hoja de cobro: ${(e as Error).message}`);
      res.status(400).json({ error: msg, message: msg });
    }
  }

  @Get('excel')
  @Section('CONTABILIDAD', 'view')
  excel(@Req() req: any, @Res() res: Response, @Query('ids') ids?: string, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string) {
    return this.exportar(req, res, 'excel', ids, desde, hasta, cliente);
  }

  @Get('pdf')
  @Section('CONTABILIDAD', 'view')
  pdf(@Req() req: any, @Res() res: Response, @Query('ids') ids?: string, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string) {
    return this.exportar(req, res, 'pdf', ids, desde, hasta, cliente);
  }
}
