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
import { EntregasRecordatoriosService } from './entregas-recordatorios.service';
import { EntregasRepetirService } from './entregas-repetir.service';

/**
 * Punto de entrada para Cloud Scheduler. No usa sesión de usuario: se protege
 * con un secreto compartido (variable CRON_SECRET, header `x-cron-secret`).
 * Sin CRON_SECRET configurado el endpoint no existe, para que nunca quede
 * abierto por olvido.
 */
@Controller('contratacion-publica/entregas-cron')
export class EntregasCronController {
  constructor(
    private readonly recordatorios: EntregasRecordatoriosService,
    private readonly repetir: EntregasRepetirService,
  ) {}

  /** El job diario: primero crea los pedidos que se repiten (así ya cuentan en los avisos) y después recuerda. */
  @Post('recordatorios')
  @HttpCode(200)
  async ejecutar(
    @Headers('x-cron-secret') recibido?: string,
    @Query('dryRun') dryRun?: string,
    @Query('hoy') hoy?: string,
  ) {
    this.validar(recibido);
    // `?dryRun=true`: lista a quién se avisaría y qué se crearía, sin enviar ni escribir nada.
    const prueba = dryRun === 'true';
    // `?hoy=AAAA-MM-DD` simula otra fecha, solo fuera de producción.
    const simulado = process.env.NODE_ENV !== 'production' && hoy && /^\d{4}-\d{2}-\d{2}$/.test(hoy) ? hoy : undefined;
    const repetidos = await this.repetir.procesar({ dryRun: prueba, hoy: simulado });
    const recordatorios = await this.recordatorios.procesar(simulado ? new Date(`${simulado}T13:00:00Z`) : new Date(), { dryRun: prueba });
    return { ...recordatorios, repetidos: repetidos.creados.length };
  }

  /**
   * Solo «Repetir» (2026-12-18): crea los pedidos del período que ya tocan. Idempotente (llamarlo dos veces no duplica).
   * `?dryRun=true` calcula sin crear. `?hoy=AAAA-MM-DD` simula otra fecha, solo fuera de producción (para probar).
   */
  @Post('repetir')
  @HttpCode(200)
  repetirPedidos(
    @Headers('x-cron-secret') recibido?: string,
    @Query('dryRun') dryRun?: string,
    @Query('hoy') hoy?: string,
  ) {
    this.validar(recibido);
    const simulado = process.env.NODE_ENV !== 'production' && hoy && /^\d{4}-\d{2}-\d{2}$/.test(hoy) ? hoy : undefined;
    return this.repetir.procesar({ dryRun: dryRun === 'true', hoy: simulado });
  }

  private validar(recibido?: string) {
    const esperado = process.env.CRON_SECRET;
    if (!esperado) throw new NotFoundException();
    if (!recibido || !this.iguales(recibido, esperado)) {
      throw new UnauthorizedException();
    }
  }

  private iguales(a: string, b: string): boolean {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
  }
}
