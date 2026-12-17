import {
  BadRequestException, Body, Controller, Delete, Get, Headers, HttpCode, NotFoundException, Param, ParseIntPipe, Post, Put, Query, Req,
  UnauthorizedException, UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { timingSafeEqual } from 'crypto';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { Section, SectionAny } from '../../../common/decorators/section.decorator';
import { CPCobrosService } from './cp-cobros.service';

const REGIONES = ['COSTA', 'SIERRA', 'AMAZONIA', 'INSULAR', 'SIN_REGION'];

/**
 * Cobro mes a mes de las órdenes (2026-12-17). Ver = sección Contratación Pública (o Operaciones, para la ficha de la orden);
 * escribir el CUR = escribir en Contratación Pública. El pago NO se edita aquí: viene de los cobros de Contabilidad.
 */
@Controller('contratacion-publica')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CPCobrosController {
  constructor(private readonly service: CPCobrosService) {}

  @Get('contratos/:id/cobros')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'view')
  deOrden(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.cobrosDeOrden(req.user, id);
  }

  @Put('contratos/:id/cobros/:mes/cur')
  @Section('CONTRATACION_PUBLICA', 'write')
  guardarCur(@Param('id', ParseIntPipe) id: number, @Param('mes') mes: string, @Body() body: Record<string, unknown>, @Req() req: any) {
    return this.service.guardarCur(req.user, id, mes, body ?? {});
  }

  @Delete('contratos/:id/cobros/:mes/cur')
  @Section('CONTRATACION_PUBLICA', 'write')
  quitarCur(@Param('id', ParseIntPipe) id: number, @Param('mes') mes: string, @Req() req: any) {
    return this.service.quitarCur(req.user, id, mes);
  }

  @Get('cobros/detenidos')
  @Section('CONTRATACION_PUBLICA', 'view')
  detenidos(@Req() req: any, @Query('tipo') tipo?: string, @Query('region') region?: string) {
    if (tipo && !['PUBLICA', 'PRIVADA'].includes(tipo)) throw new BadRequestException('El tipo de entidad no es válido.');
    if (region && !REGIONES.includes(region)) throw new BadRequestException('La región no es válida.');
    return this.service.detenidos(req.user, { tipo: tipo || undefined, region: region || undefined });
  }

  @Get('cobros/config')
  @Section('CONTRATACION_PUBLICA', 'view')
  config(@Req() req: any) {
    if (!req.user.companyId) throw new BadRequestException('Entra con un usuario de una empresa.');
    return this.service.getConfig(req.user.companyId);
  }

  @Put('cobros/config')
  @Section('CONTRATACION_PUBLICA', 'write')
  guardarConfig(@Req() req: any, @Body() body: Record<string, unknown>) {
    return this.service.setConfig(req.user, body ?? {});
  }

  /** «Revisar ahora»: lo mismo que hace solo una vez al día. Con `?simular=true` solo lista. */
  @Post('cobros/avisos/revisar')
  @Section('CONTRATACION_PUBLICA', 'write')
  revisar(@Req() req: any, @Query('simular') simular?: string) {
    if (!req.user.companyId) throw new BadRequestException('Entra con un usuario de una empresa.');
    return this.service.revisarAvisos(req.user.companyId, { simular: simular === 'true' });
  }
}

/** Parte de Contabilidad: la factura se liga a una orden y un mes, y se ve lo que falta cobrar a las entidades públicas. */
@Controller('contabilidad')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CPCobrosContabilidadController {
  constructor(private readonly service: CPCobrosService) {}

  @Get('por-cobrar-entidades')
  @Section('CONTABILIDAD', 'view')
  porCobrar(@Req() req: any) {
    return this.service.porCobrarEntidades(req.user);
  }

  @Get('facturas-orden-cp/sugerencias')
  @Section('CONTABILIDAD', 'view')
  sugerencias(@Req() req: any, @Query('salesClientId') salesClientId?: string, @Query('identificacion') identificacion?: string, @Query('nombre') nombre?: string, @Query('facturaId') facturaId?: string) {
    const num = (v?: string) => (v && Number.isInteger(Number(v)) ? Number(v) : null);
    return this.service.sugerirOrdenes(req.user, { salesClientId: num(salesClientId), identificacion, nombre, facturaId: num(facturaId) });
  }

  @Put('facturas/:id/orden-cp')
  @Section('CONTABILIDAD', 'write')
  ligar(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>, @Req() req: any) {
    return this.service.ligarFactura(req.user, id, body ?? {});
  }
}

/** Para Cloud Scheduler (job NO creado). Mismo patrón que los demás: `x-cron-secret` = `CRON_SECRET`; sin la variable no existe. */
@Controller('contratacion-publica/cobros-cron')
export class CPCobrosCronController {
  constructor(private readonly service: CPCobrosService) {}

  @Post('revisar')
  @HttpCode(200)
  revisar(@Headers('x-cron-secret') recibido?: string, @Query('dryRun') dryRun?: string) {
    const esperado = process.env.CRON_SECRET;
    if (!esperado) throw new NotFoundException();
    const a = Buffer.from(recibido ?? '');
    const b = Buffer.from(esperado);
    if (!recibido || a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException();
    return this.service.revisarTodas({ simular: dryRun === 'true' });
  }
}
