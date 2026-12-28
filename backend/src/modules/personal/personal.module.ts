import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { PersonalController } from './personal.controller';
import { ContractFileController } from './contract-file.controller';
import { DriveController } from './drive.controller';
import { EntidadController } from './entidad.controller';
import { MovimientoPersonalController } from './movimiento-personal.controller';
import { CedulaMergeController } from './cedula-merge.controller';
import { SurveyController } from './survey.controller';
import { PublicSurveyController } from './public-survey.controller';
import { PersonalService } from './personal.service';
import { ContractService } from './services/contract.service';
import { DriveService } from './services/drive.service';
import { DocumentExtractionService } from './services/document-extraction.service';
import { ReclutamientoIaService } from './services/reclutamiento-ia.service';
import { ReclutamientoCandidatosGuardadosService } from './services/reclutamiento-candidatos-guardados.service';
import { ReclutamientoDescartadosService } from './services/reclutamiento-descartados.service';
import { ReclutamientoIaGuardadoService } from './services/reclutamiento-ia-guardado.service';
import { SistemaVerificacionService } from './services/sistema-verificacion.service';
import { MovimientoPersonalService } from './services/movimiento-personal.service';
import { DocumentReviewService } from './services/document-review.service';
import { EntidadService } from './services/entidad.service';
import { EntidadCatalogoService } from './services/entidad-catalogo.service';
import { EntidadSugerenciaService } from './services/entidad-sugerencia.service';
import { RequisitoDocumentoService } from './services/requisito-documento.service';
import { AsignacionGuardiaService } from './services/asignacion-guardia.service';
import { CumplimientoEntidadService } from './services/cumplimiento-entidad.service';
import { AlertaVencimientoService } from './services/alerta-vencimiento.service';
import { GuardiaContactoService } from './services/guardia-contacto.service';
import { GuardiaFichaPersonalService } from './services/guardia-ficha-personal.service';
import { PersonalFieldDefinitionService } from './services/personal-field-definition.service';
import { PersonalFichaSeccionesService } from './services/personal-ficha-secciones.service';
import { AdministrativeStaffFichaService } from './services/administrative-staff-ficha.service';
import { CedulaMergeService } from './services/cedula-merge.service';
import { GuardiasExportService } from './services/guardias-export.service';
import { TrainingService } from './services/training.service';
import { PersonalAlertsService } from './services/personal-alerts.service';
import { ComplaintService } from './services/complaint.service';
import { ComplaintFieldDefinitionService } from './services/complaint-field-definition.service';
import { ComplaintStageService } from './services/complaint-stage.service';
import { ComplaintExternaService } from './services/complaint-externa.service';
import { PublicComplaintController } from './public-complaint.controller';
import { SurveyService } from './services/survey.service';
import { NotificationConfigService } from './services/notification-config.service';
import { NotificationConfigController } from './notification-config.controller';
import { WhatsAppService } from './services/whatsapp.service';
import { PermissionsModule } from '../permissions/permissions.module';
import { MailModule } from '../mail/mail.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { GoogleAuthService } from '../../common/services/google-auth.service';
import { VigilanteService } from './vigilante/vigilante.service';
import { VigilanteController, VigilanteCronController } from './vigilante/vigilante.controller';

import { PadronController } from './padron/padron.controller';
import { PadronService } from './padron/padron.service';
import { PadronCoreService } from './padron/padron-core.service';
import { PadronDashboardService } from './padron/padron-dashboard.service';
import { PadronPerfilService } from './padron/padron-perfil.service';
import { PadronPuestosService } from './padron/padron-puestos.service';
import { DriveLecturaService } from './padron/drive-lectura.service';
import { CustodiasPersonalService } from '../custodias/custodias-personal.service';
import { PadronPuestosFichaService } from './padron/padron-puestos-ficha.service';
import { PadronImportarService } from './padron/padron-importar.service';
import { VertexChatClient } from '../ai/vertex-chat.client';
// Misma clase que usa Operaciones en «Editar / asignar guardias» (solo depende de PrismaService): la ficha asigna y quita con la misma lógica.
import { CPPuestosService } from '../contratacion-publica/puestos/puestos.service';

@Module({
  imports: [PrismaModule, PermissionsModule, MailModule, NotificationsModule],
  controllers: [
    PadronController,
    PersonalController,
    ContractFileController,
    DriveController,
    EntidadController,
    MovimientoPersonalController,
    CedulaMergeController,
    SurveyController,
    PublicSurveyController,
    PublicComplaintController,
    NotificationConfigController,
    VigilanteController,
    VigilanteCronController,
  ],
  providers: [
    PadronService,
    // Misma clase que usa Custodias para «poner cédula» (solo depende de PrismaService): así la ficha de RRHH hace lo mismo.
    CustodiasPersonalService,
    PadronCoreService,
    PadronDashboardService,
    PadronPerfilService,
    PadronPuestosService,
    PadronPuestosFichaService,
    // Importar guardias desde Excel: la IA identifica las columnas (VertexChatClient se provee aquí, como en Bitácora, sin importar AiModule entero).
    PadronImportarService,
    VertexChatClient,
    CPPuestosService,
    DriveLecturaService,
    PersonalService,
    ContractService,
    DriveService,
    DocumentExtractionService,
    ReclutamientoIaService,
    ReclutamientoCandidatosGuardadosService,
    ReclutamientoDescartadosService,
    ReclutamientoIaGuardadoService,
    SistemaVerificacionService,
    MovimientoPersonalService,
    DocumentReviewService,
    EntidadService,
    EntidadCatalogoService,
    EntidadSugerenciaService,
    RequisitoDocumentoService,
    AsignacionGuardiaService,
    CumplimientoEntidadService,
    AlertaVencimientoService,
    GuardiaContactoService,
    GuardiaFichaPersonalService,
    PersonalFieldDefinitionService,
    PersonalFichaSeccionesService,
    AdministrativeStaffFichaService,
    CedulaMergeService,
    GuardiasExportService,
    TrainingService,
    PersonalAlertsService,
    ComplaintService,
    ComplaintFieldDefinitionService,
    ComplaintStageService,
    ComplaintExternaService,
    SurveyService,
    NotificationConfigService,
    WhatsAppService,
    GoogleAuthService,
    VigilanteService,
  ],
  exports: [PersonalService, DriveService, PadronService, PadronCoreService],
})
export class PersonalModule {}
