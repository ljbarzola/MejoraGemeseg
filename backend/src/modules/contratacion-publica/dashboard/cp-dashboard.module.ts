import { Logger, Module, OnModuleInit } from '@nestjs/common';
import { PrismaModule } from '../../../prisma/prisma.module';
import { PrismaService } from '../../../prisma/prisma.service';
import { PermissionsModule } from '../../permissions/permissions.module';
import { CPDashboardController, CPPivotController } from './cp-dashboard.controller';
import { CPPivotService } from './cp-pivot.service';
import { CPDashboardService } from './cp-dashboard.service';
import { CPContratoEconomiaController } from './economista/cp-contrato-economia.controller';
import { CPContratoEconomiaService } from './economista/cp-contrato-economia.service';
import { CP_ECONOMISTA_DDL } from './economista/cp-economista.schema';

@Module({
  imports: [PrismaModule, PermissionsModule],
  controllers: [CPDashboardController, CPPivotController, CPContratoEconomiaController],
  providers: [CPDashboardService, CPPivotService, CPContratoEconomiaService],
})
export class CPDashboardModule implements OnModuleInit {
  private readonly logger = new Logger(CPDashboardModule.name);

  constructor(private readonly prisma: PrismaService) {}

  // Tablas nuevas de «Datos de la orden» (CPContratoEconomia, CPFotoMensual): solo las lee este código.
  async onModuleInit() {
    try {
      for (const sql of CP_ECONOMISTA_DDL) await this.prisma.$executeRawUnsafe(sql);
    } catch (err) {
      this.logger.warn(`No se pudieron asegurar las tablas de datos de la orden: ${(err as Error).message}`);
    }
  }
}
