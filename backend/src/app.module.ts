import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './modules/auth/auth.module';
import { UsersModule } from './modules/users/users.module';
import { ProjectsModule } from './modules/projects/projects.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { AiModule } from './modules/ai/ai.module';
import { KnowledgeBaseModule } from './modules/knowledge-base/knowledge-base.module';
import { QueueModule } from './modules/queue/queue.module';
import { ToolsModule } from './modules/tools/tools.module';
import { AgentsModule } from './modules/agents/agents.module';
import { CompaniesModule } from './modules/companies/companies.module';
import { CacaoModule } from './modules/cacao/cacao.module';
import { CacheModule } from './modules/cache/cache.module';
import { PermissionsModule } from './modules/permissions/permissions.module';
import { CustodiasModule } from './modules/custodias/custodias.module';
import { PersonalModule } from './modules/personal/personal.module';
import { VentasModule } from './modules/ventas/ventas.module';
import { ExportarTablaModule } from './modules/exportar-tabla/exportar-tabla.module';
import { WhatsappBotModule } from './modules/whatsapp-bot/whatsapp-bot.module';
import { SistemasModule } from './modules/sistemas/sistemas.module';
import { ContratacionPublicaModule } from './modules/contratacion-publica/contratacion-publica.module';
import { DocumentosModule } from './modules/documentos/documentos.module';
import { OperacionesInventarioModule } from './modules/operaciones-inventario/operaciones-inventario.module';
import { OperacionesResumenModule } from './modules/operaciones-resumen/operaciones-resumen.module';
import { DatosPendientesModule } from './modules/datos-pendientes/datos-pendientes.module';
import { CustodiasClientesModule } from './modules/custodias-clientes/custodias-clientes.module';
import { CustodiasPortalModule } from './modules/custodias-portal/custodias-portal.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { BitacoraModule } from './modules/bitacora/bitacora.module';
import { ContabilidadModule } from './modules/contabilidad/contabilidad.module';
import { GuiasContabilidadModule } from './modules/contabilidad/guias.controller';
import { MarketingModule } from './modules/marketing/marketing.module';
import { IaLlamadasModule } from './modules/ai/ia-llamadas/ia-llamadas.module';
import { EvolucionModule } from './modules/evolucion/evolucion.module';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    CacheModule,
    AuthModule,
    UsersModule,
    ProjectsModule,
    TasksModule,
    AiModule,
    KnowledgeBaseModule,
    QueueModule,
    ToolsModule,
    AgentsModule,
    CompaniesModule,
    CacaoModule,
    PermissionsModule,
    CustodiasModule,
    PersonalModule,
    VentasModule,
    ExportarTablaModule,
    WhatsappBotModule,
    SistemasModule,
    ContratacionPublicaModule,
    DocumentosModule,
    OperacionesInventarioModule,
    OperacionesResumenModule,
    DatosPendientesModule,
    CustodiasClientesModule,
    CustodiasPortalModule,
    NotificationsModule,
    BitacoraModule,
    ContabilidadModule,
    GuiasContabilidadModule,
    MarketingModule,
    IaLlamadasModule,
    EvolucionModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
