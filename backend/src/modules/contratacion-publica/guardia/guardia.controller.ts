import {
  Body,
  CallHandler,
  Controller,
  Delete,
  ExecutionContext,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Injectable,
  NestInterceptor,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import type { Observable } from 'rxjs';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { Section } from '../../../common/decorators/section.decorator';
import { PrismaService } from '../../../prisma/prisma.service';
import { LimitePorIp } from '../../ventas/whatsapp-clics.util';
import { GuardiaAuthService, GuardiaCelularGuard, GuardiaSesionGuard, type PeticionGuardia } from './guardia-auth.service';
import { GuardiaAppService } from './guardia-app.service';
import { GuardiaOficinaService, type ActorOficina } from './guardia-oficina.service';
import { MAX_FOTO_BYTES, tokenSesionDeCabecera } from './guardia-seguridad.util';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

function ipDe(req: { ip?: string; headers: Record<string, string | string[] | undefined> }): string {
  const reenviada = req.headers['x-forwarded-for'];
  const t = Array.isArray(reenviada) ? reenviada[0] : reenviada;
  return t?.split(',').pop()?.trim() || req.ip || 'desconocida';
}
function exigirLimite(limite: LimitePorIp, req: { ip?: string; headers: Record<string, string | string[] | undefined> }) {
  if (!limite.permitir(ipDe(req))) {
    throw new HttpException('Demasiadas solicitudes desde esta conexión. Espera unos minutos e inténtalo de nuevo.', HttpStatus.TOO_MANY_REQUESTS);
  }
}

@Injectable()
class SinCacheGuardiaInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const res = context.switchToHttp().getResponse<Response>();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    return next.handle();
  }
}

/**
 * App del guardia (`/guardia`, 2026-12-07). SIN AuthGuard de usuario a propósito: el celular se identifica con su token
 * (`Authorization: Bearer gd_…`) y el guardia con `X-Sesion-Guardia: gs_…` (cédula + PIN). Ninguna ruta devuelve datos
 * de otros puestos ni de otros guardias fuera de la bitácora de su puesto.
 */
@Controller('guardia/app')
@UseInterceptors(SinCacheGuardiaInterceptor)
export class GuardiaAppController {
  private readonly limiteVincular = new LimitePorIp(10, 10 * 60_000);
  private readonly limiteGeneral = new LimitePorIp(1500, 10 * 60_000);

  constructor(
    private readonly auth: GuardiaAuthService,
    private readonly app: GuardiaAppService,
  ) {}

  @Post('vincular')
  @HttpCode(200)
  vincular(@Req() req: PeticionGuardia, @Body() body: Record<string, unknown>) {
    exigirLimite(this.limiteVincular, req);
    return this.auth.vincular(body?.codigo);
  }

  @Get('estado')
  @UseGuards(GuardiaCelularGuard)
  async estado(@Req() req: PeticionGuardia) {
    exigirLimite(this.limiteGeneral, req);
    const token = tokenSesionDeCabecera(req.headers['x-sesion-guardia']);
    const sesion = token ? await this.auth.autenticarSesion(req.celular!, token) : null;
    return this.app.estado(req.celular!, sesion);
  }

  @Post('sesion')
  @HttpCode(200)
  @UseGuards(GuardiaCelularGuard)
  sesion(@Req() req: PeticionGuardia, @Body() body: Record<string, unknown>) {
    exigirLimite(this.limiteGeneral, req);
    return this.auth.iniciarSesion(req.celular!, body?.cedula, body?.pin);
  }

  @Post('sesion/cerrar')
  @HttpCode(200)
  @UseGuards(GuardiaCelularGuard, GuardiaSesionGuard)
  async cerrarSesion(@Req() req: PeticionGuardia) {
    await this.auth.cerrarSesion(req.sesion!);
    return { ok: true };
  }

  @Post('consentimiento')
  @HttpCode(200)
  @UseGuards(GuardiaCelularGuard, GuardiaSesionGuard)
  consentimiento(@Req() req: PeticionGuardia, @Body() body: Record<string, unknown>) {
    return this.app.aceptarConsentimiento(req.sesion!, body?.version);
  }

  @Get('turno')
  @UseGuards(GuardiaCelularGuard, GuardiaSesionGuard)
  turno(@Req() req: PeticionGuardia) {
    exigirLimite(this.limiteGeneral, req);
    return this.app.pantalla(req.celular!, req.sesion!);
  }

  @Post('registros')
  @HttpCode(200)
  @UseGuards(GuardiaCelularGuard, GuardiaSesionGuard)
  @UseInterceptors(FileInterceptor('foto', { storage: memoryStorage(), limits: { fileSize: MAX_FOTO_BYTES, files: 1 } }))
  registrar(@Req() req: PeticionGuardia, @Body() body: Record<string, unknown>, @UploadedFile() foto?: { buffer: Buffer; size: number }) {
    exigirLimite(this.limiteGeneral, req);
    return this.app.registrar(req.celular!, req.sesion!, body?.datos, foto);
  }
}

interface AuthedRequest {
  user: { userId: number; email: string; role: string; companyId: number };
}

/** La app del guardia vista desde la oficina (sección OPERACIONES). Ver = tableros y alarma; escribir = configurar y atender. */
@Controller('operaciones/guardia')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class GuardiaOficinaController {
  constructor(
    private readonly service: GuardiaOficinaService,
    private readonly prisma: PrismaService,
    private readonly app: GuardiaAppService,
  ) {}

  private async actor(req: AuthedRequest): Promise<ActorOficina> {
    const u = await this.prisma.user.findUnique({ where: { id: req.user.userId }, select: { fullName: true } });
    return { userId: req.user.userId, companyId: req.user.companyId, nombre: u?.fullName ?? req.user.email };
  }

  // Celulares y PIN
  @Get('celulares') @Section('OPERACIONES', 'view')
  celulares(@Req() req: AuthedRequest) { return this.service.celulares(req.user.companyId); }

  @Post('celulares/codigo') @Section('OPERACIONES', 'write')
  async codigo(@Req() req: AuthedRequest, @Body() b: Record<string, unknown>) { return this.service.crearCodigo(await this.actor(req), b?.nombre, b?.puestoId); }

  @Post('celulares/:id/codigo') @Section('OPERACIONES', 'write')
  async codigoDeNuevo(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) { return this.service.vincularDeNuevo(await this.actor(req), id); }

  @Post('celulares/:id/desvincular') @Section('OPERACIONES', 'write')
  desvincular(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) { return this.service.desvincular(req.user.companyId, id); }

  // «Eliminar» (2026-12-08): lo desvincula si hacía falta y lo saca de la lista (archiva; no borra sus registros).
  @Post('celulares/:id/eliminar') @HttpCode(200) @Section('OPERACIONES', 'write')
  eliminarCelular(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) { return this.service.eliminarCelular(req.user.companyId, id); }

  @Get('pines') @Section('OPERACIONES', 'view')
  pines(@Req() req: AuthedRequest) { return this.service.pines(req.user.companyId); }

  @Get('guardias') @Section('OPERACIONES', 'view')
  guardias(@Req() req: AuthedRequest) { return this.service.guardiasParaPin(req.user.companyId); }

  @Post('pines') @Section('OPERACIONES', 'write')
  async crearPin(@Req() req: AuthedRequest, @Body() b: Record<string, unknown>) { return this.service.crearPin(await this.actor(req), b?.cedula, b?.nombre, b?.pin); }

  @Delete('pines/:cedula') @Section('OPERACIONES', 'write')
  quitarPin(@Req() req: AuthedRequest, @Param('cedula') cedula: string) { return this.service.quitarPin(req.user.companyId, cedula); }

  // Puestos, rondas, consignas
  @Get('puestos') @Section('OPERACIONES', 'view')
  puestos(@Req() req: AuthedRequest) { return this.service.puestos(req.user.companyId); }

  @Put('puestos/:puestoId/modulos') @Section('OPERACIONES', 'write')
  modulos(@Req() req: AuthedRequest, @Param('puestoId', ParseIntPipe) puestoId: number, @Body() b: Record<string, unknown>) {
    return this.service.guardarModulos(req.user.companyId, puestoId, b ?? {});
  }

  @Get('puestos/:puestoId/puntos') @Section('OPERACIONES', 'view')
  puntos(@Req() req: AuthedRequest, @Param('puestoId', ParseIntPipe) puestoId: number) { return this.service.puntos(req.user.companyId, puestoId); }

  @Post('puestos/:puestoId/puntos') @Section('OPERACIONES', 'write')
  crearPunto(@Req() req: AuthedRequest, @Param('puestoId', ParseIntPipe) puestoId: number, @Body() b: Record<string, unknown>) {
    return this.service.crearPunto(req.user.companyId, puestoId, b ?? {});
  }

  @Put('puntos/:id') @Section('OPERACIONES', 'write')
  editarPunto(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() b: Record<string, unknown>) {
    return this.service.editarPunto(req.user.companyId, id, b ?? {});
  }

  @Delete('puntos/:id') @Section('OPERACIONES', 'write')
  quitarPunto(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) { return this.service.quitarPunto(req.user.companyId, id); }

  @Get('consignas') @Section('OPERACIONES', 'view')
  consignas(@Req() req: AuthedRequest, @Query('puestoId') puestoId?: string) {
    const id = puestoId ? Number(puestoId) : undefined;
    return this.service.consignas(req.user.companyId, Number.isInteger(id) ? id : undefined);
  }

  @Post('consignas') @Section('OPERACIONES', 'write')
  async crearConsigna(@Req() req: AuthedRequest, @Body() b: Record<string, unknown>) { return this.service.crearConsigna(await this.actor(req), b ?? {}); }

  @Put('consignas/:id') @Section('OPERACIONES', 'write')
  async editarConsigna(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() b: Record<string, unknown>) {
    return this.service.editarConsigna(await this.actor(req), id, b ?? {});
  }

  @Delete('consignas/:id') @Section('OPERACIONES', 'write')
  archivarConsigna(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) { return this.service.archivarConsigna(req.user.companyId, id); }

  // Hoy, bitácora, fotos y alertas
  @Get('hoy') @Section('OPERACIONES', 'view')
  hoy(@Req() req: AuthedRequest, @Query('fecha') fecha?: string) {
    return this.service.hoy(req.user.companyId, fecha && FECHA.test(fecha) ? fecha : undefined);
  }

  @Get('bitacora') @Section('OPERACIONES', 'view')
  bitacora(@Req() req: AuthedRequest, @Query('puestoId', ParseIntPipe) puestoId: number, @Query('fecha') fecha: string) {
    if (!fecha || !FECHA.test(fecha)) throw new HttpException('La fecha debe tener el formato AAAA-MM-DD.', HttpStatus.BAD_REQUEST);
    return this.service.bitacora(req.user.companyId, puestoId, fecha);
  }

  @Get('registros/:id/foto') @Section('OPERACIONES', 'view')
  async foto(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const { buffer, tipo } = await this.service.foto(req.user.companyId, id);
    res.setHeader('Content-Type', tipo);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.send(buffer);
  }

  // Ítems que los guardias agregan a la lista de relevo (2026-12-08): la oficina los acepta o los descarta.
  @Get('items-propuestos') @Section('OPERACIONES', 'view')
  itemsPropuestos(@Req() req: AuthedRequest, @Query('puestoId', ParseIntPipe) puestoId: number) { return this.app.itemsPropuestos(req.user.companyId, puestoId); }

  @Post('items-propuestos/:id/aceptar') @HttpCode(200) @Section('OPERACIONES', 'write')
  async aceptarItem(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) { return this.app.aceptarItemPropuesto(await this.actor(req), id); }

  @Post('items-propuestos/:id/descartar') @HttpCode(200) @Section('OPERACIONES', 'write')
  async descartarItem(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) { return this.app.descartarItemPropuesto(await this.actor(req), id); }

  @Get('alertas/abiertas') @Section('OPERACIONES', 'view')
  alertas(@Req() req: AuthedRequest) { return this.service.alertasAbiertas(req.user.companyId); }

  @Post('alertas/:id/atender') @HttpCode(200) @Section('OPERACIONES', 'write')
  async atender(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) { return this.service.atender(await this.actor(req), id); }

  @Post('alertas/:id/cerrar') @HttpCode(200) @Section('OPERACIONES', 'write')
  async cerrar(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() b: Record<string, unknown>) {
    return this.service.cerrar(await this.actor(req), id, b?.nota);
  }
}
