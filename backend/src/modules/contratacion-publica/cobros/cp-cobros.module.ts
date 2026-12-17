import { Logger, Module, OnModuleInit } from '@nestjs/common';
import { PrismaModule } from '../../../prisma/prisma.module';
import { PrismaService } from '../../../prisma/prisma.service';
import { NotificationsModule } from '../../notifications/notifications.module';
import { PermissionsModule } from '../../permissions/permissions.module';
import { CPDashboardModule } from '../dashboard/cp-dashboard.module';
import { CPCobrosService } from './cp-cobros.service';
import { CPCobrosController, CPCobrosContabilidadController, CPCobrosCronController } from './cp-cobros.controller';
import { asegurarEsquemaCobros, convertirCurAntiguo } from './cp-cobros.migracion';

@Module({
  imports: [PrismaModule, PermissionsModule, NotificationsModule, CPDashboardModule],
  controllers: [CPCobrosController, CPCobrosContabilidadController, CPCobrosCronController],
  providers: [CPCobrosService],
  exports: [CPCobrosService],
})
export class CPCobrosModule implements OnModuleInit {
  private readonly logger = new Logger(CPCobrosModule.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    try {
      await asegurarEsquemaCobros(this.prisma);
      const n = await convertirCurAntiguo(this.prisma);
      if (n) this.logger.log(`CUR antiguos convertidos en meses con CUR emitido: ${n}`);
    } catch (err) {
      this.logger.warn(`No se pudo preparar el seguimiento de cobros: ${(err as Error).message}`);
    }
  }
}
