import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { EvolucionController, EvolucionCronController } from './evolucion.controller';
import { EvolucionService } from './evolucion.service';

@Module({
  imports: [PrismaModule, PermissionsModule],
  controllers: [EvolucionController, EvolucionCronController],
  providers: [EvolucionService],
})
export class EvolucionModule {}
