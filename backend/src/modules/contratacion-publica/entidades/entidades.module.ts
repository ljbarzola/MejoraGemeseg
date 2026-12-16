import { Module } from '@nestjs/common';
import { CPEntidadesController } from './entidades.controller';
import { CPEntidadesService } from './entidades.service';
import { CPEntidadCamposController } from './entidad-campos.controller';
import { CPEntidadCamposService } from './entidad-campos.service';
import { PrismaModule } from '../../../prisma/prisma.module';
import { PermissionsModule } from '../../permissions/permissions.module';
import { OperacionesInventarioModule } from '../../operaciones-inventario/operaciones-inventario.module';
import { EntidadEliminacionService } from './entidad-eliminacion.service';
import { PersonalModule } from '../../personal/personal.module';

@Module({
  imports: [PrismaModule, PermissionsModule, PersonalModule, OperacionesInventarioModule],
  controllers: [CPEntidadesController, CPEntidadCamposController],
  providers: [CPEntidadesService, CPEntidadCamposService, EntidadEliminacionService],
  exports: [CPEntidadesService],
})
export class CPEntidadesModule {}
