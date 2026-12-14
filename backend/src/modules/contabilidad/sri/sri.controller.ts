import {
  BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Param, ParseIntPipe, Post, Put, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { Section } from '../../../common/decorators/section.decorator';
import { PermissionsService } from '../../permissions/permissions.service';
import { SriService } from './sri.service';

/** Facturación electrónica (SRI), Fase 4: datos del emisor y XML de las facturas. Sección CONTABILIDAD. */
@Controller('contabilidad')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class SriController {
  constructor(private readonly sri: SriService, private readonly permisos: PermissionsService) {}

  private empresa(req: any): number {
    if (!req.user.companyId) throw new BadRequestException('Entra con un usuario de una empresa para ver Contabilidad.');
    return req.user.companyId;
  }

  /** Estado del certificado de firma de UNA empresa emisora (cada una tiene el suyo). */
  @Get('emisores/:id/certificado')
  @Section('CONTABILIDAD', 'view')
  estadoCertificado(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.sri.estadoCertificado(this.empresa(req), id);
  }

  /** Sube el certificado .p12 de una empresa emisora (se guarda cifrado) con su contraseña. */
  @Post('emisores/:id/certificado')
  @Section('CONTABILIDAD', 'write')
  @UseInterceptors(FileInterceptor('archivo', { storage: memoryStorage(), limits: { fileSize: 512 * 1024 } }))
  subirCertificado(@Req() req: any, @Param('id', ParseIntPipe) id: number, @UploadedFile() archivo: { buffer: Buffer; originalname?: string } | undefined, @Body('clave') clave?: string) {
    return this.sri.subirCertificado(this.empresa(req), id, archivo, clave);
  }

  @Delete('emisores/:id/certificado')
  @Section('CONTABILIDAD', 'write')
  quitarCertificado(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.sri.quitarCertificado(this.empresa(req), id);
  }

  /** Estado del comprobante ante el SRI (pruebas) y si hay certificado para enviarlo. */
  @Get('facturas/:id/sri/estado')
  @Section('CONTABILIDAD', 'view')
  estado(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.sri.estadoFactura(this.empresa(req), id);
  }

  /** Envía la factura al ambiente de PRUEBAS del SRI y espera su autorización. */
  @Post('facturas/:id/sri/enviar')
  @Section('CONTABILIDAD', 'write')
  enviar(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.sri.enviarFactura(this.empresa(req), id);
  }

  /** Vuelve a preguntar al SRI por la autorización de una factura ya enviada. */
  @Post('facturas/:id/sri/consultar')
  @Section('CONTABILIDAD', 'write')
  consultar(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.sri.consultarFactura(this.empresa(req), id);
  }

  /** XML autorizado por el SRI (solo si ya fue autorizada). */
  @Get('facturas/:id/sri/autorizado')
  @Section('CONTABILIDAD', 'view')
  async autorizado(@Req() req: any, @Res() res: Response, @Param('id', ParseIntPipe) id: number) {
    try {
      const r = await this.sri.xmlAutorizadoDeFactura(this.empresa(req), id);
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${r.clave}-autorizado.xml"`);
      res.end(Buffer.from(r.xml, 'utf8'));
    } catch (err: any) {
      const conocido = typeof err?.status === 'number' && err.status < 500;
      const msg = conocido ? err.message : 'No se pudo descargar el XML autorizado. Inténtalo de nuevo.';
      res.status(err?.status === 404 ? 404 : 400).json({ error: msg, message: msg });
    }
  }

  /** XML de la factura para el SRI. `firmar=1` lo firma con el certificado del servidor. */
  @Get('facturas/:id/sri/xml')
  @Section('CONTABILIDAD', 'view')
  async xml(@Req() req: any, @Res() res: Response, @Param('id', ParseIntPipe) id: number, @Query('firmar') firmar?: string) {
    try {
      const pideFirma = firmar === '1' || firmar === 'true';
      // B13: firmar usa el certificado de la empresa (y deja guardada la clave de acceso): es una acción de escritura aunque
      // se pida por GET. El XML sin firma sigue abierto a quien solo puede ver.
      if (pideFirma && !(await this.permisos.hasSectionAccess(req.user, 'CONTABILIDAD', 'write'))) {
        throw new ForbiddenException('Firmar el XML con el certificado de la empresa requiere permiso para modificar Contabilidad.');
      }
      const r = await this.sri.xmlDeFactura(this.empresa(req), id, pideFirma);
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${r.claveAcceso}${r.firmado ? '' : '-sin-firma'}.xml"`);
      res.setHeader('X-Clave-Acceso', r.claveAcceso);
      res.end(Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>${r.xml}`, 'utf8'));
    } catch (err: any) {
      const conocido = typeof err?.status === 'number' && err.status < 500;
      const msg = conocido ? err.message : 'No se pudo generar el XML. Inténtalo de nuevo.';
      res.status(err?.status === 404 ? 404 : err?.status === 403 ? 403 : 400).json({ error: msg, message: msg });
    }
  }
}
