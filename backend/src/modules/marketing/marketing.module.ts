import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { AgentsModule } from '../agents/agents.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PersonalModule } from '../personal/personal.module';
import { VertexChatClient } from '../ai/vertex-chat.client';
import { GoogleAuthService } from '../../common/services/google-auth.service';
import { MarketingController } from './marketing.controller';
import { MarketingService } from './marketing.service';
import { MarketingCrecimientoService } from './marketing-crecimiento.service';
import { MarketingPropuestasCronController } from './marketing-propuestas-cron.controller';
import { MarketingProspectosService } from './marketing-prospectos.service';
import { MarketingGastoService } from './marketing-gasto.service';
import { MarketingAprobacionService } from './marketing-aprobacion.service';
// Solo por VentasLeadsService: los prospectos aprobados se crean como «posibles clientes» de Ventas.
import { VentasModule } from '../ventas/ventas.module';

@Module({
  imports: [PrismaModule, PermissionsModule, AgentsModule, NotificationsModule, PersonalModule, VentasModule],
  controllers: [MarketingController, MarketingPropuestasCronController],
  providers: [MarketingService, MarketingCrecimientoService, MarketingProspectosService, MarketingGastoService, MarketingAprobacionService, VertexChatClient, GoogleAuthService],
})
export class MarketingModule {}
