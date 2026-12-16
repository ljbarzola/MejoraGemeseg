import { Controller, Headers, HttpCode, NotFoundException, Post, Query, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { CumplimientoService } from './cumplimiento.service';

/**
 * Punto de entrada para Cloud Scheduler (una vez al día): avisa a la campana de Operaciones de los puestos sin visita de supervisión.
 * Mismo patrón que `operaciones/resumen-cron`: sin sesión de usuario, protegido con CRON_SECRET (header `x-cron-secret`; sin
 * CRON_SECRET el endpoint no existe). `?dryRun=true` calcula sin dejar avisos. El Cloud Scheduler job aún NO está creado.
 */
@Controller('contratacion-publica/supervision-cron')
export class SupervisionCronController {
  constructor(private readonly cumplimiento: CumplimientoService) {}

  @Post('avisos')
  @HttpCode(200)
  avisos(@Headers('x-cron-secret') recibido?: string, @Query('dryRun') dryRun?: string) {
    const esperado = process.env.CRON_SECRET;
    if (!esperado) throw new NotFoundException();
    if (!recibido || !this.iguales(recibido, esperado)) throw new UnauthorizedException();
    return this.cumplimiento.avisarTodas({ dryRun: dryRun === 'true' });
  }

  private iguales(a: string, b: string): boolean {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
  }
}
