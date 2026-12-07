import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { LimitePorIp } from '../ventas/whatsapp-clics.util';
import { SinCacheInterceptor } from '../custodias/custodias-campo.controller';
import { contentDisposition } from '../custodias/custodias-procedimientos.util';
import { CustodiasPortalAuthService } from './custodias-portal-auth.service';
import { CustodiasPortalService } from './custodias-portal.service';
import {
  PortalClienteGuard,
  type PeticionPortal,
} from './custodias-portal.guard';
import { ipDePeticion } from './custodias-portal.util';
import {
  DefinirContrasenaPortalDto,
  EnlacePortalDto,
  IngresarPortalDto,
  OlvidePortalDto,
} from './dto/custodias-portal.dto';

const MENSAJE_LIMITE =
  'Demasiadas solicitudes desde esta conexión. Espera unos minutos e inténtalo de nuevo.';

/**
 * El portal de clientes de Custodias (2026-12-04): `/api/portal-custodias/*`. SIN AuthGuard de usuario a propósito: el
 * cliente se identifica con su propio token (`Authorization: Bearer cp_…`, ver PortalClienteGuard). Toda ruta de datos
 * filtra por la empresa y el cliente de la sesión; lo que no es suyo responde 404. Nada se guarda en cachés.
 */
@Controller('portal-custodias')
@UseInterceptors(SinCacheInterceptor)
export class CustodiasPortalController {
  // Entrar, crear/restablecer contraseña y «olvidé»: límite por conexión (además del límite por correo en la base).
  private readonly limiteEntrada = new LimitePorIp(40, 10 * 60_000);
  // El resto de rutas del portal.
  private readonly limiteGeneral = new LimitePorIp(1200, 10 * 60_000);
  // Generar un PDF cuesta: por persona.
  private readonly limitePdf = new LimitePorIp(30, 10 * 60_000);

  constructor(
    private readonly auth: CustodiasPortalAuthService,
    private readonly portal: CustodiasPortalService,
  ) {}

  private exigir(limite: LimitePorIp, clave: string) {
    if (!limite.permitir(clave))
      throw new HttpException(MENSAJE_LIMITE, HttpStatus.TOO_MANY_REQUESTS);
  }

  // ───────────────────────────── Sin sesión ─────────────────────────────

  @Post('ingresar')
  @HttpCode(200)
  ingresar(@Req() req: PeticionPortal, @Body() dto: IngresarPortalDto) {
    this.exigir(this.limiteEntrada, ipDePeticion(req));
    return this.auth.ingresar(dto.email, dto.password, dto.empresa);
  }

  // El enlace del correo: ¿sirve todavía? (para pintar la pantalla; un enlace malo responde `{ valido: false }`).
  @Post('definir-contrasena/validar')
  @HttpCode(200)
  validarEnlace(@Req() req: PeticionPortal, @Body() dto: EnlacePortalDto) {
    this.exigir(this.limiteEntrada, ipDePeticion(req));
    return this.auth.validarEnlace(dto.token);
  }

  @Post('definir-contrasena')
  @HttpCode(200)
  definirContrasena(
    @Req() req: PeticionPortal,
    @Body() dto: DefinirContrasenaPortalDto,
  ) {
    this.exigir(this.limiteEntrada, ipDePeticion(req));
    return this.auth.definirContrasena(dto.token, dto.password);
  }

  @Post('olvide')
  @HttpCode(200)
  olvide(@Req() req: PeticionPortal, @Body() dto: OlvidePortalDto) {
    this.exigir(this.limiteEntrada, ipDePeticion(req));
    return this.auth.olvide(dto.email, dto.empresa);
  }

  // ───────────────────────────── Con sesión ─────────────────────────────

  @Post('salir')
  @HttpCode(200)
  @UseGuards(PortalClienteGuard)
  async salir(@Req() req: PeticionPortal) {
    await this.auth.salir(req.portal!);
    return { ok: true };
  }

  @Get('yo')
  @UseGuards(PortalClienteGuard)
  yo(@Req() req: PeticionPortal) {
    this.exigir(this.limiteGeneral, ipDePeticion(req));
    return this.auth.perfil(req.portal!);
  }

  @Get('en-curso')
  @UseGuards(PortalClienteGuard)
  enCurso(@Req() req: PeticionPortal) {
    this.exigir(this.limiteGeneral, ipDePeticion(req));
    return this.portal.enCurso(req.portal!);
  }

  @Get('viajes')
  @UseGuards(PortalClienteGuard)
  viajes(
    @Req() req: PeticionPortal,
    @Query('estado') estado?: string,
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
    @Query('q') q?: string,
    @Query('pagina') pagina?: string,
    @Query('limite') limite?: string,
  ) {
    this.exigir(this.limiteGeneral, ipDePeticion(req));
    return this.portal.listarViajes(req.portal!, {
      estado,
      desde,
      hasta,
      q,
      pagina,
      limite,
    });
  }

  @Get('viajes/:id')
  @UseGuards(PortalClienteGuard)
  viaje(@Req() req: PeticionPortal, @Param('id', ParseIntPipe) id: number) {
    this.exigir(this.limiteGeneral, ipDePeticion(req));
    return this.portal.detalleViaje(req.portal!, id);
  }

  @Get('viajes/:id/mapa')
  @UseGuards(PortalClienteGuard)
  mapa(@Req() req: PeticionPortal, @Param('id', ParseIntPipe) id: number) {
    this.exigir(this.limiteGeneral, ipDePeticion(req));
    return this.portal.mapaViaje(req.portal!, id);
  }

  @Get('viajes/:id/guia.pdf')
  @UseGuards(PortalClienteGuard)
  async guiaPdf(
    @Req() req: PeticionPortal,
    @Param('id', ParseIntPipe) id: number,
    @Res() res: Response,
  ) {
    this.exigir(this.limitePdf, `u${req.portal!.usuarioId}`);
    const { buffer, nombre } = await this.portal.guiaPdf(req.portal!, id);
    this.enviarPdf(res, buffer, nombre);
  }

  @Get('viajes/:id/trazabilidad.pdf')
  @UseGuards(PortalClienteGuard)
  async trazabilidadPdf(
    @Req() req: PeticionPortal,
    @Param('id', ParseIntPipe) id: number,
    @Res() res: Response,
  ) {
    this.exigir(this.limitePdf, `u${req.portal!.usuarioId}`);
    const { buffer, nombre } = await this.portal.trazabilidadPdf(
      req.portal!,
      id,
    );
    this.enviarPdf(res, buffer, nombre);
  }

  @Get('viajes/:id/fotos')
  @UseGuards(PortalClienteGuard)
  fotos(@Req() req: PeticionPortal, @Param('id', ParseIntPipe) id: number) {
    this.exigir(this.limiteGeneral, ipDePeticion(req));
    return this.portal.fotos(req.portal!, id);
  }

  @Get('viajes/:id/fotos/:fotoId')
  @UseGuards(PortalClienteGuard)
  async foto(
    @Req() req: PeticionPortal,
    @Param('id', ParseIntPipe) id: number,
    @Param('fotoId', ParseIntPipe) fotoId: number,
    @Query('miniatura') miniatura: string | undefined,
    @Res() res: Response,
  ) {
    this.exigir(this.limiteGeneral, ipDePeticion(req));
    const buffer = await this.portal.imagenFoto(
      req.portal!,
      id,
      fotoId,
      miniatura === '1' || miniatura === 'true',
    );
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Content-Length', buffer.length.toString());
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(buffer);
  }

  @Get('procedimientos')
  @UseGuards(PortalClienteGuard)
  procedimientos(@Req() req: PeticionPortal) {
    this.exigir(this.limiteGeneral, ipDePeticion(req));
    return this.portal.procedimientosVisibles(req.portal!);
  }

  @Get('procedimientos/:id/archivo')
  @UseGuards(PortalClienteGuard)
  async archivoProcedimiento(
    @Req() req: PeticionPortal,
    @Param('id', ParseIntPipe) id: number,
    @Res() res: Response,
  ) {
    this.exigir(this.limiteGeneral, ipDePeticion(req));
    const a = await this.portal.archivoProcedimiento(req.portal!, id);
    res.setHeader('Content-Type', a.mime);
    res.setHeader('Content-Length', a.buffer.length.toString());
    res.setHeader(
      'Content-Disposition',
      contentDisposition('inline', a.nombre),
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(a.buffer);
  }

  private enviarPdf(res: Response, buffer: Buffer, nombre: string) {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', buffer.length.toString());
    res.setHeader('Content-Disposition', contentDisposition('inline', nombre));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(buffer);
  }
}
