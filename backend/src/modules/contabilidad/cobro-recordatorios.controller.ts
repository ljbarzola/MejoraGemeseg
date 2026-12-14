import {
  BadRequestException, Body, Controller, Get, Headers, HttpCode, NotFoundException, Post, Put, Query, Req,
  UnauthorizedException, UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { timingSafeEqual } from 'crypto';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { CobroRecordatoriosService } from './cobro-recordatorios.service';
import { EmisoresService } from './emisores.service';

/** Recordatorios de cobro (2026-12-09). Sección CONTABILIDAD: ver = lista e historial; escribir = enviar y configurar. */
@Controller('contabilidad/recordatorios')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CobroRecordatoriosController {
  constructor(private readonly service: CobroRecordatoriosService, private readonly emisores: EmisoresService) {}

  private empresa(req: any): number {
    if (!req.user.companyId) throw new BadRequestException('Entra con un usuario de una empresa para ver Contabilidad.');
    return req.user.companyId;
  }

  @Get('config')
  @Section('CONTABILIDAD', 'view')
  config(@Req() req: any) {
    return this.service.getConfig(this.empresa(req));
  }

  @Put('config')
  @Section('CONTABILIDAD', 'write')
  guardarConfig(@Req() req: any, @Body() dto: any) {
    return this.service.setConfig(this.empresa(req), dto ?? {});
  }

  @Get('pendientes')
  @Section('CONTABILIDAD', 'view')
  async pendientes(@Req() req: any, @Query('ventana') ventana?: string, @Query('emisores') emisores?: string) {
    const companyId = this.empresa(req);
    return this.service.pendientes(companyId, ventana === undefined || ventana === '' ? undefined : Number(ventana), await this.emisores.resolver(companyId, emisores));
  }

  @Get('historial')
  @Section('CONTABILIDAD', 'view')
  async historial(@Req() req: any, @Query('facturaId') facturaId?: string, @Query('emisores') emisores?: string) {
    const id = facturaId ? Number(facturaId) : undefined;
    const companyId = this.empresa(req);
    return this.service.historial(companyId, Number.isInteger(id) ? id : undefined, await this.emisores.resolver(companyId, emisores));
  }

  @Post('enviar')
  @Section('CONTABILIDAD', 'write')
  enviar(@Req() req: any, @Body() body: any) {
    return this.service.enviar(this.empresa(req), req.user.userId, body ?? {});
  }

  /** «Revisar ahora»: lo mismo que haría el automático hoy. Con `?simular=true` solo lista, no envía. */
  @Post('automatico/ejecutar')
  @Section('CONTABILIDAD', 'write')
  ejecutar(@Req() req: any, @Query('simular') simular?: string) {
    return this.service.ejecutarEmpresa(this.empresa(req), { simular: simular === 'true' });
  }
}

/**
 * Punto de entrada para Cloud Scheduler (una vez al día). Mismo patrón que los demás cron: sin sesión, protegido con
 * `CRON_SECRET` (header `x-cron-secret`); sin la variable el endpoint no existe. `?dryRun=true` solo lista. El job de
 * Cloud Scheduler todavía NO está creado.
 */
@Controller('contabilidad/recordatorios-cron')
export class CobroRecordatoriosCronController {
  constructor(private readonly service: CobroRecordatoriosService) {}

  @Post('ejecutar')
  @HttpCode(200)
  ejecutar(@Headers('x-cron-secret') recibido?: string, @Query('dryRun') dryRun?: string) {
    const esperado = process.env.CRON_SECRET;
    if (!esperado) throw new NotFoundException();
    const a = Buffer.from(recibido ?? '');
    const b = Buffer.from(esperado);
    if (!recibido || a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException();
    return this.service.ejecutarTodas({ simular: dryRun === 'true' });
  }
}
