import {
  Controller, Get, Headers, HttpCode, NotFoundException, Param, Post, Query, Req, UnauthorizedException, UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { timingSafeEqual } from 'crypto';
import { NoSectionCheck } from '../../common/decorators/section.decorator';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { EvolucionService } from './evolucion.service';

/**
 * Evolución mes a mes (2026-12-15). Cada gráfico es `GET /evolucion/<modulo>/<clave>/serie?meses=6|12|24`.
 * El permiso es el del módulo Gerencia (sección GERENCIA) más el del módulo de cada indicador; se revisa en el servicio, no
 * en la clase: por eso `@NoSectionCheck`. `?companyId=` solo lo usa el super administrador (no tiene empresa propia).
 */
@Controller('evolucion')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
@NoSectionCheck()
export class EvolucionController {
  constructor(private readonly service: EvolucionService) {}

  @Get('catalogo')
  catalogo(@Req() req: any) {
    return this.service.catalogo(req.user);
  }

  @Get('resumen')
  resumen(@Req() req: any, @Query('companyId') companyId?: string) {
    return this.service.resumen(req.user, companyId);
  }

  @Get(':modulo/:clave/serie')
  serie(@Req() req: any, @Param('modulo') modulo: string, @Param('clave') clave: string, @Query('meses') meses?: string, @Query('companyId') companyId?: string) {
    return this.service.serie(req.user, modulo, clave, meses, companyId);
  }
}

/**
 * Cierre mensual de las fotos (sin sesión de usuario, protegido con CRON_SECRET en el header `x-cron-secret`; sin
 * CRON_SECRET el endpoint no existe). NO hay Cloud Scheduler ni tarea programada: si nadie lo llama, el relleno
 * perezoso al abrir los gráficos cubre lo que se pueda. Mismo patrón que los demás `*-cron`.
 */
@Controller('evolucion/cierre-mensual')
export class EvolucionCronController {
  constructor(private readonly service: EvolucionService) {}

  @Post()
  @HttpCode(200)
  cerrar(@Headers('x-cron-secret') recibido?: string, @Query('mes') mes?: string, @Query('rehacer') rehacer?: string) {
    const esperado = process.env.CRON_SECRET;
    if (!esperado) throw new NotFoundException();
    if (!recibido || !this.iguales(recibido, esperado)) throw new UnauthorizedException();
    return this.service.cerrarMes(mes, rehacer === 'true');
  }

  private iguales(a: string, b: string): boolean {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
  }
}
