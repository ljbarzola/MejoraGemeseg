import { Module } from '@nestjs/common';
import { CPPuestosController } from './puestos.controller';
import { CPPuestosService } from './puestos.service';
import { CPPatronRotacionService } from './patron-rotacion.service';
import { PrismaModule } from '../../../prisma/prisma.module';
import { PermissionsModule } from '../../permissions/permissions.module';
import { OperacionesInventarioModule } from '../../operaciones-inventario/operaciones-inventario.module';

@Module({
  imports: [PrismaModule, PermissionsModule, OperacionesInventarioModule],
  controllers: [CPPuestosController],
  providers: [CPPuestosService, CPPatronRotacionService],
  exports: [CPPuestosService, CPPatronRotacionService],
})
export class CPPuestosModule {}
