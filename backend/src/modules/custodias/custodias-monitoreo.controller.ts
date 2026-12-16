import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { timingSafeEqual } from 'crypto';
import { Section } from '../../common/decorators/section.decorator';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { CustodiasSeguimientoService } from './custodias-seguimiento.service';
import { CustodiasConsolaService } from './custodias-consola.service';

/**
 * Monitoreo de los viajes en camino y mapa del recorrido (2026-12-03, Fase C). Va declarado ANTES que
 * CustodiasController en el módulo: `GET /custodias/monitoreo` no debe caer en `GET /custodias/:id`. Permisos de la
 * sección CUSTODIAS (ver para mirar, escribir para atender una alerta).
 */
@Controller('custodias')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CustodiasMonitoreoController {
  constructor(
    private readonly seguimiento: CustodiasSeguimientoService,
    private readonly consola: CustodiasConsolaService,
  ) {}

  private empresa(req: { user: { companyId: number | null } }): number {
    if (!req.user.companyId)
      throw new BadRequestException('Elige una empresa.');
    return req.user.companyId;
  }

  @Get('monitoreo')
  @Section('CUSTODIAS', 'view')
  monitoreo(@Req() req: any) {
    return this.seguimiento.monitoreo(this.empresa(req));
  }

  // Perfil «Consola» (M-086): quién es consola y si yo lo soy. Configurar quién lo es pide «Escribir».
  @Get('consola')
  @Section('CUSTODIAS', 'view')
  listarConsola(@Req() req: any) {
    return this.consola.listar(this.empresa(req));
  }

  @Get('consola/yo')
  @Section('CUSTODIAS', 'view')
  async soyConsola(@Req() req: any) {
    return { consola: await this.consola.esConsola(this.empresa(req), req.user.userId) };
  }

  @Put('consola')
  @Section('CUSTODIAS', 'write')
  guardarConsola(@Body() body: { userIds?: unknown } | undefined, @Req() req: any) {
    return this.consola.guardar(this.empresa(req), body?.userIds, req.user.userId);
  }

  // M-086: la consola (Ver en Custodias + perfil «Consola») atiende alertas sin necesitar «Escribir».
  @Post('monitoreo/alertas/:id/atender')
  @HttpCode(200)
  @Section('CUSTODIAS', 'view')
  async atender(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { nota?: string } | undefined,
    @Req() req: any,
  ) {
    await this.consola.exigirOperarConsola(req.user);
    return this.seguimiento.atender(
      this.empresa(req),
      id,
      req.user.userId,
      body?.nota,
    );
  }

  // `:id/mapa` tiene un segmento más que `:id`, así que no choca con CustodiasController.
  @Get(':id/mapa')
  @Section('CUSTODIAS', 'view')
  mapa(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.seguimiento.mapa(this.empresa(req), id);
  }
}

/**
 * Punto de entrada para Cloud Scheduler (cada minuto). Mismo patrón que CustodiasProcedimientosCronController: sin
 * sesión de usuario, protegido con el secreto compartido CRON_SECRET (header `x-cron-secret`); sin CRON_SECRET el
 * endpoint no existe (404) y con un secreto equivocado responde 401. `?dryRun=true` calcula sin guardar ni avisar.
 * `?ahora=ISO` (solo fuera de producción) simula otra hora para probar la ventana de limpieza.
 */
@Controller('custodias/seguimiento-cron')
export class CustodiasSeguimientoCronController {
  constructor(private readonly seguimiento: CustodiasSeguimientoService) {}

  @Post('revisar')
  @HttpCode(200)
  revisar(
    @Headers('x-cron-secret') recibido?: string,
    @Query('dryRun') dryRun?: string,
    @Query('ahora') ahoraTexto?: string,
  ) {
    const esperado = process.env.CRON_SECRET;
    if (!esperado) throw new NotFoundException();
    if (!recibido || !this.iguales(recibido, esperado))
      throw new UnauthorizedException();
    let ahora: Date | undefined;
    if (ahoraTexto && process.env.NODE_ENV !== 'production') {
      ahora = new Date(ahoraTexto);
      if (Number.isNaN(ahora.getTime()))
        throw new BadRequestException('La fecha «ahora» no es válida.');
    }
    return this.seguimiento.revisar({ ahora, dryRun: dryRun === 'true' });
  }

  private iguales(a: string, b: string): boolean {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
  }
}
