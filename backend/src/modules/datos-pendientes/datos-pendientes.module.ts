import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { DatosPendientesController } from './datos-pendientes.controller';
import { DatosPendientesService } from './datos-pendientes.service';

/** Avisos de «datos pendientes» por área (Operaciones y RRHH). Tabla `DatoPendiente`, creada al arrancar. */
@Module({
  imports: [PrismaModule, PermissionsModule],
  controllers: [DatosPendientesController],
  providers: [DatosPendientesService],
  exports: [DatosPendientesService],
})
export class DatosPendientesModule {}
