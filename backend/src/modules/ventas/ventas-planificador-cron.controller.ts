import {
  Controller,
  Headers,
  HttpCode,
  NotFoundException,
  Post,
  Query,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { VentasPlanificadorService } from './ventas-planificador.service';

/**
 * Punto de entrada para Cloud Scheduler (lunes): arma la semana propuesta de cada vendedor. Mismo patrón que
 * VentasRenovacionesCronController: sin sesión, protegido con CRON_SECRET en el header `x-cron-secret`; sin la
 * variable el endpoint no existe. `?dryRun=true` solo cuenta a quién se le armaría. Es idempotente.
 */
@Controller('ventas/planificador-cron')
export class VentasPlanificadorCronController {
  constructor(private readonly planificador: VentasPlanificadorService) {}

  @Post('run')
  @HttpCode(200)
  run(@Headers('x-cron-secret') recibido?: string, @Query('dryRun') dryRun?: string) {
    const esperado = process.env.CRON_SECRET;
    if (!esperado) throw new NotFoundException();
    if (!recibido || !this.iguales(recibido, esperado)) throw new UnauthorizedException();
    return this.planificador.generarParaTodos({ dryRun: dryRun === 'true' });
  }

  private iguales(a: string, b: string): boolean {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
  }
}
