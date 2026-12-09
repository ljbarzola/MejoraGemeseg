import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../prisma/prisma.module';
import { PermissionsModule } from '../../permissions/permissions.module';
import { CPDashboardController, CPPivotController } from './cp-dashboard.controller';
import { CPPivotService } from './cp-pivot.service';
import { CPDashboardService } from './cp-dashboard.service';

@Module({
  imports: [PrismaModule, PermissionsModule],
  controllers: [CPDashboardController, CPPivotController],
  providers: [CPDashboardService, CPPivotService],
})
export class CPDashboardModule {}
