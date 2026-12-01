import { BadRequestException, Body, Controller, Get, Param, ParseIntPipe, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { Section } from '../../../common/decorators/section.decorator';
import { SriService, type SriConfigDto } from './sri.service';

/** Facturación electrónica (SRI), Fase 4: datos del emisor y XML de las facturas. Sección CONTABILIDAD. */
@Controller('contabilidad')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class SriController {
  constructor(private readonly sri: SriService) {}

  private empresa(req: any): number {
    if (!req.user.companyId) throw new BadRequestException('Entra con un usuario de una empresa para ver Contabilidad.');
    return req.user.companyId;
  }

  @Get('facturacion/sri/config')
  @Section('CONTABILIDAD', 'view')
  config(@Req() req: any) {
    return this.sri.getConfig(this.empresa(req));
  }

  @Put('facturacion/sri/config')
  @Section('CONTABILIDAD', 'write')
  guardarConfig(@Req() req: any, @Body() dto: SriConfigDto) {
    return this.sri.setConfig(this.empresa(req), dto ?? {});
  }

  /** XML de la factura para el SRI. `firmar=1` lo firma con el certificado del servidor. */
  @Get('facturas/:id/sri/xml')
  @Section('CONTABILIDAD', 'view')
  async xml(@Req() req: any, @Res() res: Response, @Param('id', ParseIntPipe) id: number, @Query('firmar') firmar?: string) {
    try {
      const r = await this.sri.xmlDeFactura(this.empresa(req), id, firmar === '1' || firmar === 'true');
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${r.claveAcceso}${r.firmado ? '' : '-sin-firma'}.xml"`);
      res.setHeader('X-Clave-Acceso', r.claveAcceso);
      res.end(Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>${r.xml}`, 'utf8'));
    } catch (err: any) {
      const conocido = typeof err?.status === 'number' && err.status < 500;
      const msg = conocido ? err.message : 'No se pudo generar el XML. Inténtalo de nuevo.';
      res.status(err?.status === 404 ? 404 : 400).json({ error: msg, message: msg });
    }
  }
}
