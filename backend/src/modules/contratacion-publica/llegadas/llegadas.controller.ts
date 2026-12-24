import { Body, Controller, Delete, Get, Headers, HttpCode, NotFoundException, Param, ParseIntPipe, Post, Put, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { timingSafeEqual } from 'crypto';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { Section } from '../../../common/decorators/section.decorator';
import { LlegadasService } from './llegadas.service';
import {
  ConfigLlegadasDto,
  ControlPuestoDto,
  HoyLlegadasQueryDto,
  ResumenLlegadasQueryDto,
  UbicacionPuestoDto,
} from './dto/llegadas.dto';

const SECCION = 'OPERACIONES';

interface AuthedRequest {
  user: { userId: number; email: string; role: string; companyId: number };
}

/**
 * Puntualidad (sección OPERACIONES): ver = tableros; escribir = tolerancia, coordenadas y control por puesto.
 * Marcar la llegada ya NO se hace aquí con un usuario de oficina (cualquiera podía marcar por cualquier cédula):
 * el guardia marca desde su app (`/guardia`, módulo guardia/) con su celular vinculado, su cédula y su PIN.
 */
@Controller('contratacion-publica/llegadas')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class LlegadasController {
  constructor(private readonly service: LlegadasService) {}

  @Get('hoy')
  @Section(SECCION, 'view')
  hoy(@Req() req: AuthedRequest, @Query() q: HoyLlegadasQueryDto) {
    return this.service.hoy(req.user.companyId, q.fecha);
  }

  @Get('resumen')
  @Section(SECCION, 'view')
  resumen(@Req() req: AuthedRequest, @Query() q: ResumenLlegadasQueryDto) {
    return this.service.resumen(req.user.companyId, q.desde, q.hasta, q.tipo);
  }

  @Get('config')
  @Section(SECCION, 'view')
  config(@Req() req: AuthedRequest) {
    return this.service.config(req.user.companyId);
  }

  @Put('config')
  @Section(SECCION, 'write')
  guardarConfig(@Req() req: AuthedRequest, @Body() dto: ConfigLlegadasDto) {
    return this.service.guardarConfig(req.user.companyId, dto);
  }

  @Get('puestos')
  @Section(SECCION, 'view')
  puestos(@Req() req: AuthedRequest) {
    return this.service.puestosConUbicacion(req.user.companyId);
  }

  @Put('puestos/:puestoId/ubicacion')
  @Section(SECCION, 'write')
  guardarUbicacion(@Req() req: AuthedRequest, @Param('puestoId', ParseIntPipe) puestoId: number, @Body() dto: UbicacionPuestoDto) {
    return this.service.guardarUbicacionPuesto(req.user.companyId, puestoId, dto);
  }

  @Put('puestos/:puestoId/control')
  @Section(SECCION, 'write')
  control(@Req() req: AuthedRequest, @Param('puestoId', ParseIntPipe) puestoId: number, @Body() dto: ControlPuestoDto) {
    return this.service.activarControl(req.user.companyId, puestoId, dto.activo);
  }

  @Delete('puestos/:puestoId/ubicacion')
  @Section(SECCION, 'write')
  quitarUbicacion(@Req() req: AuthedRequest, @Param('puestoId', ParseIntPipe) puestoId: number) {
    return this.service.quitarUbicacionPuesto(req.user.companyId, puestoId);
  }
}

/**
 * Para Cloud Scheduler (cada 10-15 min en horario de turnos): avisa a supervisión de los guardias que
 * pasaron la tolerancia sin marcar. Mismo patrón que los demás crons: header `x-cron-secret` = CRON_SECRET
 * (sin variable 404, clave mala 401), `?dryRun=true` cuenta sin avisar. El job NO está creado: mientras
 * tanto, abrir Operaciones → Puntualidad también dispara los avisos.
 */
@Controller('operaciones/llegadas-cron')
export class LlegadasCronController {
  constructor(private readonly service: LlegadasService) {}

  @Post('revisar')
  @HttpCode(200)
  revisar(@Headers('x-cron-secret') recibido?: string, @Query('dryRun') dryRun?: string) {
    const esperado = process.env.CRON_SECRET;
    if (!esperado) throw new NotFoundException();
    const a = Buffer.from(recibido ?? '');
    const b = Buffer.from(esperado);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException();
    return this.service.revisarTodas({ dryRun: dryRun === 'true' });
  }
}
