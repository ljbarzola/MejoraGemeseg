import { Logger, Module, OnModuleInit } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { PrismaService } from '../../prisma/prisma.service';
import { PermissionsModule } from '../permissions/permissions.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CustodiasClientesVentasService } from './custodias-clientes-ventas.service';
import { CUSTODIA_CLIENTE_DDL } from './custodias-clientes.schema';

/**
 * La parte de «Custodias › Clientes» que Ventas necesita (el aviso al ganar una custodia) y la creación de la
 * tabla. Está aparte de CustodiasClientesModule (que sí depende de Ventas) para que VentasModule pueda
 * importarla sin un ciclo de módulos.
 */
@Module({
  imports: [PrismaModule, PermissionsModule, NotificationsModule],
  providers: [CustodiasClientesVentasService],
  exports: [CustodiasClientesVentasService],
})
export class CustodiasClientesVentasModule implements OnModuleInit {
  private readonly logger = new Logger(CustodiasClientesVentasModule.name);

  constructor(private readonly prisma: PrismaService) {}

  // La tabla es nueva y solo la lee este código: un fallo aquí no tumba el servidor.
  async onModuleInit() {
    try {
      for (const sql of CUSTODIA_CLIENTE_DDL)
        await this.prisma.$executeRawUnsafe(sql);
    } catch (err) {
      this.logger.warn(
        `No se pudo asegurar la tabla de clientes de Custodias: ${(err as Error).message}`,
      );
    }
  }
}
