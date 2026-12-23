import { Controller, Get, NotFoundException, Param, Res } from '@nestjs/common';
import type { Response } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { PREFIJO_ADJUNTOS } from './services/sistemas-drive.service';

/**
 * Sirve los adjuntos de «Reportar a Sistemas» que se guardaron en la base (`StoredFile`) porque la empresa no
 * tiene carpeta de Drive. Es público a propósito: el equipo de Sistemas los abre con un enlace desde el ticket
 * (como los de Drive) y el nombre es un código al azar que no se puede adivinar.
 */
@Controller('sistemas/adjuntos')
export class SistemasAdjuntosController {
  constructor(private readonly prisma: PrismaService) {}

  @Get(':archivo')
  async obtener(@Param('archivo') archivo: string, @Res() res: Response) {
    // Solo nombres como los que genera el servidor: nada de rutas.
    if (!/^[a-f0-9-]{36}\.[a-z0-9]{2,5}$/i.test(archivo)) throw new NotFoundException('Archivo no encontrado');
    const fila = await this.prisma.storedFile.findUnique({ where: { key: `${PREFIJO_ADJUNTOS}${archivo}` } });
    if (!fila) throw new NotFoundException('Archivo no encontrado');
    res.set({
      'Content-Type': fila.contentType || 'application/octet-stream',
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    });
    res.send(Buffer.from(fila.data));
  }
}
