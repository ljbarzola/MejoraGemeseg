import { Module } from '@nestjs/common';
import { VentasService } from './ventas.service';
import { VentasController } from './ventas-controller';
import { VentasWebhookController } from './ventas-webhook.controller';
import { VentasTemplatesController } from './ventas-templates.controller';
import { VentasTemplatesService } from './ventas-templates.service';
import { VentasContratosController } from './ventas-contratos.controller';
import { VentasContratosService } from './ventas-contratos.service';
import { VentasClientesService } from './ventas-clientes.service';
import { VentasClientesController } from './ventas-clientes.controller';
import { VentasAcuerdosService } from './ventas-acuerdos.service';
import { VentasSchemaService } from './ventas-schema.service';
import { VentasMotivosService } from './ventas-motivos.service';
import { VentasMotivosController } from './ventas-motivos.controller';
import { VentasOportunidadesService } from './ventas-oportunidades.service';
import { VentasCicloService } from './ventas-ciclo.service';
import { VentasAnaliticaService } from './ventas-analitica.service';
import { VentasLeadsService } from './ventas-leads.service';
import { VentasExpedienteService } from './ventas-expediente.service';
import { VentasLeadsController } from './ventas-leads.controller';
import {
  VentasWhatsappClicPublicoController,
  VentasWhatsappClicsController,
} from './ventas-whatsapp-clics.controller';
import { VentasWhatsappClicsService } from './ventas-whatsapp-clics.service';
import { VentasConversionesService } from './ventas-conversiones.service';
import { VentasConversionesController } from './ventas-conversiones.controller';
import { VentasConversionesCronController } from './ventas-conversiones-cron.controller';
import { VentasRenovacionesCronController } from './ventas-renovaciones-cron.controller';
import { VentasRenovacionesService } from './ventas-renovaciones.service';
import { GoogleAdsConversionesService } from './google-ads-conversiones.service';
import { VentasConfigService } from './ventas-config.service';
import { VentasConfigController } from './ventas-config.controller';
import { VentasAnaliticaController } from './ventas-analitica.controller';
import { VentasMetasService } from './ventas-metas.service';
import { VentasMetasController } from './ventas-metas.controller';
import { VentasPivotService } from './ventas-pivot.service';
import { VentasPivotController } from './ventas-pivot.controller';
import { VentasOportunidadesController } from './ventas-oportunidades.controller';
import { VentasAcuerdosController } from './ventas-acuerdos.controller';
import { CotizadorCatalogoService } from './cotizador-catalogo.service';
import { CotizadorCatalogoController } from './cotizador-catalogo.controller';
import { CotizadorFichasService } from './cotizador-fichas.service';
import { CotizadorFichasController } from './cotizador-fichas.controller';
import { CotizadorConversacionService } from './cotizador-conversacion.service';
import { CotizadorConversacionController } from './cotizador-conversacion.controller';
import { CotizadorCotizacionesService } from './cotizador-cotizaciones.service';
import { CotizadorCotizacionesController } from './cotizador-cotizaciones.controller';
import { CotizadorCustodiaService } from './cotizador-custodia.service';
import { CotizadorCustodiaController } from './cotizador-custodia.controller';
import { CotizadorEnlacesService } from './cotizador-enlaces.service';
import {
  CotizadorEnlacePublicoController,
  CotizadorEnlacesController,
} from './cotizador-enlaces.controller';
import { CotizadorOportunidadService } from './cotizador-oportunidad.service';
import { CotizadorOportunidadController } from './cotizador-oportunidad.controller';
import { AuthModule } from '../auth/auth.module';
import { PrismaModule } from '../../prisma/prisma.module';
import { PersonalModule } from '../personal/personal.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { MailModule } from '../mail/mail.module';
import { ContabilidadModule } from '../contabilidad/contabilidad.module';
import { CustodiasClientesVentasModule } from '../custodias-clientes/custodias-clientes-ventas.module';
import { VentasUbicacionesController } from './ventas-ubicaciones.controller';
import { VentasExportarController } from './ventas-exportar.controller';
import { VentasHistorialExportService } from './ventas-historial-export.service';
import { VentasUbicacionesService } from './ventas-ubicaciones.service';
import { VentasPlanificadorService } from './ventas-planificador.service';
import { VentasPlanificadorController } from './ventas-planificador.controller';
import { VentasPlanificadorCronController } from './ventas-planificador-cron.controller';
import { AgentsModule } from '../agents/agents.module';
import { VertexChatClient } from '../ai/vertex-chat.client';
import { GoogleAuthService } from '../../common/services/google-auth.service';

@Module({
  imports: [
    PrismaModule,
    PersonalModule,
    PermissionsModule,
    NotificationsModule,
    MailModule,
    // El Agente Planificador de Visitas se registra en AgentRun y lee sus instrucciones del catálogo.
    AgentsModule,
    // Solo por JwtService: la página pública de la cotización reconoce al propio equipo (no cuenta como vista del cliente).
    AuthModule,
    // Borrador de factura al ganar una oportunidad (Facturación propia de Contabilidad).
    ContabilidadModule,
    // Al ganar una custodia (o registrar un contrato con ella), el cliente llega a Custodias › Clientes.
    CustodiasClientesVentasModule,
  ],
  controllers: [
    VentasController,
    VentasWebhookController,
    VentasTemplatesController,
    VentasContratosController,
    VentasClientesController,
    VentasAcuerdosController,
    VentasMotivosController,
    VentasOportunidadesController,
    VentasAnaliticaController,
    VentasMetasController,
    VentasPivotController,
    VentasLeadsController,
    VentasConversionesController,
    VentasConversionesCronController,
    VentasRenovacionesCronController,
    VentasConfigController,
    VentasUbicacionesController,
    VentasPlanificadorController,
    VentasPlanificadorCronController,
    VentasExportarController,
    VentasWhatsappClicPublicoController,
    VentasWhatsappClicsController,
    CotizadorCatalogoController,
    CotizadorFichasController,
    CotizadorConversacionController,
    CotizadorCotizacionesController,
    CotizadorCustodiaController,
    CotizadorEnlacesController,
    CotizadorEnlacePublicoController,
    CotizadorOportunidadController,
  ],
  providers: [
    VentasService,
    VentasTemplatesService,
    VentasContratosService,
    VentasClientesService,
    VentasAcuerdosService,
    VentasSchemaService,
    VentasMotivosService,
    VentasOportunidadesService,
    VentasRenovacionesService,
    VentasCicloService,
    VentasAnaliticaService,
    VentasMetasService,
    VentasPivotService,
    VentasLeadsService,
    VentasExpedienteService,
    VentasConversionesService,
    GoogleAdsConversionesService,
    VentasConfigService,
    VentasUbicacionesService,
    VentasPlanificadorService,
    VertexChatClient,
    GoogleAuthService,
    VentasHistorialExportService,
    VentasWhatsappClicsService,
    CotizadorCatalogoService,
    CotizadorFichasService,
    CotizadorConversacionService,
    CotizadorCotizacionesService,
    CotizadorCustodiaService,
    CotizadorEnlacesService,
    CotizadorOportunidadService,
  ],
  exports: [
    VentasCicloService,
    VentasExpedienteService,
    VentasAnaliticaService,
    VentasOportunidadesService,
    VentasService,
    VentasTemplatesService,
    VentasContratosService,
    VentasClientesService,
    // El bot de WhatsApp (whatsapp-bot/) crea posibles clientes y enlaza el código de la landing.
    VentasLeadsService,
    VentasWhatsappClicsService,
  ],
})
export class VentasModule {}
