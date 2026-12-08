import { Logger, Module, OnModuleInit } from '@nestjs/common';
import { PrismaModule } from '../../../prisma/prisma.module';
import { PrismaService } from '../../../prisma/prisma.service';
import { PermissionsModule } from '../../permissions/permissions.module';
import { NotificationsModule } from '../../notifications/notifications.module';
import { CPAusenciasModule } from '../ausencias/ausencias.module';
import { LlegadasController, LlegadasCronController } from './llegadas.controller';
import { LlegadasService } from './llegadas.service';
import { CP_LLEGADAS_DDL } from './llegadas.schema';

/**
 * «Llegué al puesto» y Puntualidad (2026-12-07). Reutiliza el reemplazo sugerido de «No llegó»
 * (AusenciasService.sugerencias) y la campana (NotificationsService).
 */
@Module({
  imports: [PrismaModule, PermissionsModule, NotificationsModule, CPAusenciasModule],
  controllers: [LlegadasController, LlegadasCronController],
  providers: [LlegadasService],
  exports: [LlegadasService],
})
export class CPLlegadasModule implements OnModuleInit {
  private readonly logger = new Logger(CPLlegadasModule.name);

  constructor(private readonly prisma: PrismaService) {}

  // Tablas nuevas que solo lee este código: un fallo aquí no tumba el servidor.
  async onModuleInit() {
    try {
      for (const sql of CP_LLEGADAS_DDL) await this.prisma.$executeRawUnsafe(sql);
    } catch (err) {
      this.logger.warn(`No se pudieron asegurar las tablas de llegadas: ${(err as Error).message}`);
    }
  }
}
