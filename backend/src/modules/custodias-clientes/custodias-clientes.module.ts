import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { VentasModule } from '../ventas/ventas.module';
import { CustodiasClientesListaController } from './custodias-clientes-lista.controller';
import { CustodiasClientesListaService } from './custodias-clientes-lista.service';
import { CustodiasClientesVentasModule } from './custodias-clientes-ventas.module';

// VentasModule: para crear un cliente «solo datos» en el Directorio. CustodiasClientesVentasModule crea la tabla.
@Module({
  imports: [
    PrismaModule,
    PermissionsModule,
    VentasModule,
    CustodiasClientesVentasModule,
  ],
  controllers: [CustodiasClientesListaController],
  providers: [CustodiasClientesListaService],
})
export class CustodiasClientesModule {}
