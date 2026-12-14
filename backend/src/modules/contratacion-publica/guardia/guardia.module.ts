import { Logger, Module, OnModuleInit } from '@nestjs/common';
import { PrismaModule } from '../../../prisma/prisma.module';
import { PrismaService } from '../../../prisma/prisma.service';
import { PermissionsModule } from '../../permissions/permissions.module';
import { NotificationsModule } from '../../notifications/notifications.module';
import { CPLlegadasModule } from '../llegadas/llegadas.module';
import { CPBitacorasModule } from '../bitacoras/bitacoras.module';
import { GuardiaAppController, GuardiaOficinaController } from './guardia.controller';
import { GuardiaAuthService, GuardiaCelularGuard, GuardiaSesionGuard } from './guardia-auth.service';
import { GuardiaAppService } from './guardia-app.service';
import { GuardiaOficinaService } from './guardia-oficina.service';
import { GUARDIA_DDL } from './guardia.schema';
import { GuardiasListadoController } from '../guardias-listado/guardias-listado.controller';
import { GuardiasListadoService } from '../guardias-listado/guardias-listado.service';
import { PadronCoreService } from '../../personal/padron/padron-core.service';
import { MovimientoPersonalService } from '../../personal/services/movimiento-personal.service';

/**
 * App del guardia (`/guardia`, 2026-12-07). Reutiliza las llegadas (CPLlegada, turnos del horario, tolerancia,
 * ubicación del puesto) y arma la bitácora del día con BitacorasService (mismo revisor contra el horario).
 */
@Module({
  imports: [PrismaModule, PermissionsModule, NotificationsModule, CPLlegadasModule, CPBitacorasModule],
  controllers: [GuardiaAppController, GuardiaOficinaController, GuardiasListadoController],
  providers: [GuardiaAuthService, GuardiaCelularGuard, GuardiaSesionGuard, GuardiaAppService, GuardiaOficinaService, GuardiasListadoService, PadronCoreService, MovimientoPersonalService],
})
export class GuardiaModule implements OnModuleInit {
  private readonly logger = new Logger(GuardiaModule.name);

  constructor(private readonly prisma: PrismaService) {}

  // Tablas nuevas que solo lee este código: un fallo aquí no tumba el servidor.
  async onModuleInit() {
    try {
      for (const sql of GUARDIA_DDL) await this.prisma.$executeRawUnsafe(sql);
    } catch (err) {
      this.logger.warn(`No se pudieron asegurar las tablas de la app del guardia: ${(err as Error).message}`);
    }
  }
}
