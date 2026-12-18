import { Logger, Module, OnModuleInit } from '@nestjs/common';
import { PrismaModule } from '../../../prisma/prisma.module';
import { PrismaService } from '../../../prisma/prisma.service';
import { PermissionsModule } from '../../permissions/permissions.module';
import { CPCobrosModule } from '../cobros/cp-cobros.module';
import { CPDashboardController, CPPivotController } from './cp-dashboard.controller';
import { CPPivotService } from './cp-pivot.service';
import { CPDashboardService } from './cp-dashboard.service';
import { CPEconomistaController } from './economista/cp-economista.controller';
import { CPEconomistaService } from './economista/cp-economista.service';
import { CPEconomistaExportService } from './economista/cp-economista-export.service';
import { CPContratoEconomiaController } from './economista/cp-contrato-economia.controller';
import { CPContratoEconomiaService } from './economista/cp-contrato-economia.service';
import { CP_ECONOMISTA_DDL } from './economista/cp-economista.schema';
import { CPConfigDashboardController } from './economista/cp-config-dashboard.controller';
import { CPConfigDashboardService } from './economista/cp-config-dashboard.service';

@Module({
  imports: [PrismaModule, PermissionsModule, CPCobrosModule],
  controllers: [CPDashboardController, CPPivotController, CPEconomistaController, CPContratoEconomiaController, CPConfigDashboardController],
  providers: [CPDashboardService, CPPivotService, CPEconomistaService, CPEconomistaExportService, CPContratoEconomiaService, CPConfigDashboardService],
})
export class CPDashboardModule implements OnModuleInit {
  private readonly logger = new Logger(CPDashboardModule.name);

  constructor(private readonly prisma: PrismaService) {}

  // Tablas nuevas del informe para Gerencia (CPContratoEconomia, CPFotoMensual): solo las lee este código.
  async onModuleInit() {
    try {
      for (const sql of CP_ECONOMISTA_DDL) await this.prisma.$executeRawUnsafe(sql);
    } catch (err) {
      this.logger.warn(`No se pudieron asegurar las tablas del informe económico: ${(err as Error).message}`);
    }
  }
}
