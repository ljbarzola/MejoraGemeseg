import {
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Param,
  ParseIntPipe,
  Req,
  Res,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { LimitePorIp } from '../ventas/whatsapp-clics.util';
import {
  CampoDispositivoGuard,
  CampoSesionGuard,
  type PeticionCampo,
} from './custodias-campo.guard';
import { SinCacheInterceptor } from './custodias-campo.controller';
import { CustodiasProcedimientosService } from './custodias-procedimientos.service';
import { contentDisposition } from './custodias-procedimientos.util';

/** Dirección de quien llama (Cloud Run y Firebase Hosting la dejan en x-forwarded-for). Solo sirve para el límite. */
function ipDe(req: PeticionCampo): string {
  const reenviada = req.headers['x-forwarded-for'];
  const texto = Array.isArray(reenviada) ? reenviada[0] : reenviada;
  return texto?.split(',').pop()?.trim() || req.ip || 'desconocida';
}

/**
 * Los documentos de «Procedimientos» que el custodio consulta en el celular (2026-12-02). Mismo patrón que
 * CustodiasCampoController: sin sesión de usuario; el celular se identifica con su token y la persona con su sesión.
 * Solo devuelve los documentos visibles para custodios y no archivados de la empresa de la sesión. Va declarado
 * ANTES que CustodiasController en el módulo.
 */
@Controller('custodias/campo/procedimientos')
@UseInterceptors(SinCacheInterceptor)
@UseGuards(CampoDispositivoGuard, CampoSesionGuard)
export class CustodiasCampoProcedimientosController {
  private readonly limite = new LimitePorIp(1200, 10 * 60_000);

  constructor(
    private readonly procedimientos: CustodiasProcedimientosService,
  ) {}

  private exigirLimite(req: PeticionCampo) {
    if (!this.limite.permitir(ipDe(req))) {
      throw new HttpException(
        'Demasiadas solicitudes desde esta conexión. Espera unos minutos e inténtalo de nuevo.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  // La lista nunca se guarda en cachés (la cabecera la pone SinCacheInterceptor).
  @Get()
  listar(@Req() req: PeticionCampo) {
    this.exigirLimite(req);
    return this.procedimientos.listarParaCampo(req.sesion!.companyId);
  }

  // El archivo sí puede guardarse en el celular (caché privada y el service worker de /campo) para verlo sin señal.
  // Cada versión de un documento tiene su propia dirección (`?v=`), así que lo guardado nunca queda viejo.
  @Get(':id/archivo')
  async archivo(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: PeticionCampo,
    @Res() res: Response,
  ) {
    this.exigirLimite(req);
    const a = await this.procedimientos.archivoParaCampo(
      req.sesion!.companyId,
      id,
    );
    res.setHeader('Content-Type', a.mime);
    res.setHeader('Content-Length', a.buffer.length.toString());
    res.setHeader(
      'Content-Disposition',
      contentDisposition('inline', a.nombre),
    );
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(a.buffer);
  }
}
