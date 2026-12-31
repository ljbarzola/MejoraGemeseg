import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CentralController } from './central.controller';
import { CentralExportarController } from './central-exportar.controller';
import { CentralManualController } from './central-manual.controller';
import { CentralManualService } from './central-manual.service';
import { CentralPruebaCamaraController } from './central-prueba-camara.controller';
import { CentralPruebaCamaraService } from './central-prueba-camara.service';
import { GoogleAuthService } from '../../common/services/google-auth.service';
import { CentralReportesController } from './central-reportes.controller';
import { CentralReportesService } from './central-reportes.service';
import { CentralDatosService } from './central-datos.service';
import { CentralEventosService } from './central-eventos.service';
import { CentralSchemaService } from './central-schema.service';
import { CentralSenalesService } from './central-senales.service';

@Module({
  imports: [PrismaModule, PermissionsModule, NotificationsModule],
  controllers: [
    CentralController,
    CentralManualController,
    CentralReportesController,
    CentralExportarController,
    CentralPruebaCamaraController,
  ],
  providers: [
    CentralSchemaService,
    CentralSenalesService,
    CentralEventosService,
    CentralDatosService,
    CentralManualService,
    CentralReportesService,
    GoogleAuthService,
    CentralPruebaCamaraService,
  ],
  // La entrada de señales la usarán el espejo y el receptor en las etapas siguientes.
  exports: [CentralSenalesService],
})
export class CentralModule {}
