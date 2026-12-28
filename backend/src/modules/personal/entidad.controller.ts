import {
  BadRequestException,
  Controller,
  Get,
  Post,
  Patch,
  Put,
  Delete,
  Body,
  Param,
  Query,
  Req,
  Res,
  UseGuards,
  ParseIntPipe,
} from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section, SectionAny } from '../../common/decorators/section.decorator';
import { EntidadService } from './services/entidad.service';
import { RequisitoDocumentoService } from './services/requisito-documento.service';
import { AsignacionGuardiaService } from './services/asignacion-guardia.service';
import { CumplimientoEntidadService } from './services/cumplimiento-entidad.service';
import { AlertaVencimientoService } from './services/alerta-vencimiento.service';
import { GuardiaContactoService } from './services/guardia-contacto.service';
import { GuardiaFichaPersonalService } from './services/guardia-ficha-personal.service';
import type { UpdateGuardiaFichaPersonalInput } from './services/guardia-ficha-personal.service';
import { PersonalFieldDefinitionService } from './services/personal-field-definition.service';
import { AdministrativeStaffFichaService } from './services/administrative-staff-ficha.service';
import type { UpdateAdministrativeStaffFichaInput } from './services/administrative-staff-ficha.service';
import { EntidadCatalogoService } from './services/entidad-catalogo.service';
import { EntidadSugerenciaService } from './services/entidad-sugerencia.service';
import { GuardiasExportService } from './services/guardias-export.service';
import { ExportGuardiasPdfDto } from './dto/export-guardias-pdf.dto';
import { GuardiaFechaIngresoDto } from './dto/guardia-fecha-ingreso.dto';
import { ComplaintService } from './services/complaint.service';
import {
  CreateComplaintDto,
  ChangeComplaintStageDto,
  ReplyComplaintDto,
} from './dto/complaint.dto';
import { ComplaintFieldDefinitionService } from './services/complaint-field-definition.service';
import {
  CreateComplaintFieldDto,
  UpdateComplaintFieldDto,
} from './dto/complaint-field-definition.dto';
import { ComplaintStageService } from './services/complaint-stage.service';
import { ComplaintExternaService } from './services/complaint-externa.service';
import {
  CreateComplaintPublicOptionDto,
  SetComplaintPublicEnabledDto,
} from './dto/complaint-externa.dto';
import {
  CreateComplaintStageDto,
  UpdateComplaintStageDto,
} from './dto/complaint-stage.dto';
import { CreateEntidadDto, UpdateEntidadDto } from './dto/entidad.dto';
import {
  CreateRequisitoDocumentoDto,
  UpdateRequisitoDocumentoDto,
} from './dto/requisito-documento.dto';
import { CreateAsignacionGuardiaDto } from './dto/asignacion-guardia.dto';
import {
  CreatePersonalFieldDefinitionDto,
  UpdatePersonalFieldDefinitionDto,
  ReordenarCamposDto,
  OcultarCampoSistemaDto,
} from './dto/personal-field-definition.dto';
import { PersonalFichaSeccionesService } from './services/personal-ficha-secciones.service';

@Controller('personal')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class EntidadController {
  constructor(
    private readonly entidadService: EntidadService,
    private readonly entidadCatalogo: EntidadCatalogoService,
    private readonly entidadSugerencia: EntidadSugerenciaService,
    private readonly requisitoDocumentoService: RequisitoDocumentoService,
    private readonly asignacionGuardiaService: AsignacionGuardiaService,
    private readonly cumplimientoEntidadService: CumplimientoEntidadService,
    private readonly alertaVencimientoService: AlertaVencimientoService,
    private readonly guardiaContactoService: GuardiaContactoService,
    private readonly guardiaFichaPersonalService: GuardiaFichaPersonalService,
    private readonly personalFieldDefinitionService: PersonalFieldDefinitionService,
    private readonly personalFichaSecciones: PersonalFichaSeccionesService,
    private readonly administrativeStaffFichaService: AdministrativeStaffFichaService,
    private readonly guardiasExportService: GuardiasExportService,
    private readonly complaintService: ComplaintService,
    private readonly complaintFieldDefinitionService: ComplaintFieldDefinitionService,
    private readonly complaintStageService: ComplaintStageService,
    private readonly complaintExternaService: ComplaintExternaService,
  ) {}

  // ENTIDADES

  @Get('entidades')
  @Section('RRHH', 'view')
  findAllEntidades(@Req() req: any) {
    return this.entidadService.findAll(req.user.companyId);
  }

  // Entidades de Contratación Pública a las que se puede enlazar una entidad vieja de RRHH (catálogo único, 2026-12-11).
  @Get('entidades/catalogo-cp')
  @Section('RRHH', 'view')
  entidadesParaEnlazar(@Req() req: any) {
    return this.entidadCatalogo.opcionesParaEnlazar(req.user.companyId);
  }

  // Vigencia de los contratos de la entidad enlazada, solo lectura (sin montos): se muestra al editarla desde RRHH.
  @Get('entidades/:id/contratos')
  @Section('RRHH', 'view')
  contratosDeEntidad(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.entidadCatalogo.contratos(id, req.user.companyId);
  }

  // A qué entidad de Contratación Pública se parece una sin enlazar. Puede consultar a la IA; nunca enlaza.
  @Get('entidades/:id/sugerencias')
  @Section('RRHH', 'write')
  sugerenciasDeEnlace(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.entidadSugerencia.sugerir(id, req.user.companyId, req.user.userId);
  }

  @Post('entidades/:id/enlazar')
  @Section('RRHH', 'write')
  enlazarEntidad(@Param('id') id: string, @Body() body: { cpEntidadId?: unknown }, @Req() req: any) {
    const cp = Number(body?.cpEntidadId);
    if (!Number.isInteger(cp) || cp <= 0) throw new BadRequestException('Elige la entidad de Contratación Pública.');
    return this.entidadCatalogo.enlazar(+id, req.user.companyId, cp);
  }

  @Post('entidades')
  @Section('RRHH', 'write')
  createEntidad(@Body() body: CreateEntidadDto, @Req() req: any) {
    return this.entidadService.create(req.user.companyId, body);
  }

  @Patch('entidades/:id')
  @Section('RRHH', 'write')
  updateEntidad(
    @Param('id') id: string,
    @Body() body: UpdateEntidadDto,
    @Req() req: any,
  ) {
    return this.entidadService.update(+id, req.user.companyId, body);
  }

  @Delete('entidades/:id')
  @Section('RRHH', 'write')
  removeEntidad(@Param('id') id: string, @Req() req: any) {
    return this.entidadService.remove(+id, req.user.companyId);
  }

  // REQUISITOS DE DOCUMENTO

  @Get('requisitos-documento')
  @Section('RRHH', 'view')
  findAllRequisitos(
    @Req() req: any,
    @Query('aplicaA') aplicaA?: string,
    @Query('entidadId') entidadId?: string,
  ) {
    return this.requisitoDocumentoService.findAll(req.user.companyId, {
      aplicaA,
      entidadId: entidadId ? +entidadId : undefined,
    });
  }

  @Post('requisitos-documento')
  @Section('RRHH', 'write')
  createRequisito(@Body() body: CreateRequisitoDocumentoDto, @Req() req: any) {
    return this.requisitoDocumentoService.create(req.user.companyId, body);
  }

  @Patch('requisitos-documento/:id')
  @Section('RRHH', 'write')
  updateRequisito(
    @Param('id') id: string,
    @Body() body: UpdateRequisitoDocumentoDto,
    @Req() req: any,
  ) {
    return this.requisitoDocumentoService.update(+id, req.user.companyId, body);
  }

  @Delete('requisitos-documento/:id')
  @Section('RRHH', 'write')
  removeRequisito(@Param('id') id: string, @Req() req: any) {
    return this.requisitoDocumentoService.remove(+id, req.user.companyId);
  }

  // ASIGNACIONES DE GUARDIAS

  // Padrón de guardias para Listado de Guardias. Vive en RRHH a propósito:
  // ver AsignacionGuardiaService.findGuardias.
  @Get('guardias')
  // Operaciones también ve el padrón (solo lectura): elige personal para los viajes y las bitácoras.
  @SectionAny(['RRHH', 'OPERACIONES'], 'view')
  findGuardias(@Req() req: any) {
    return this.asignacionGuardiaService.findGuardias(req.user.companyId);
  }

  // Corrige SOLO la fecha de ingreso de un guardia. La puede escribir Operaciones además de RRHH; el estado (activo o
  // fuera) NO se cambia desde aquí: sale del movimiento de salida de RRHH (checklist IESS/SUT/…).
  @Patch('guardias/:cedula/fecha-ingreso')
  @SectionAny(['RRHH', 'OPERACIONES'], 'write')
  setFechaIngresoGuardia(
    @Param('cedula') cedula: string,
    @Body() body: GuardiaFechaIngresoDto,
    @Req() req: any,
  ) {
    return this.guardiaFichaPersonalService.setFechaIngreso(
      req.user.companyId,
      cedula,
      body.fechaIngreso,
    );
  }

  @Get('asignaciones')
  @Section('RRHH', 'view')
  findAllAsignaciones(
    @Req() req: any,
    @Query('cedula') cedula?: string,
    @Query('entidadId') entidadId?: string,
    @Query('activasOnly') activasOnly?: string,
  ) {
    return this.asignacionGuardiaService.findAll(req.user.companyId, {
      cedula,
      entidadId: entidadId ? +entidadId : undefined,
      activasOnly: activasOnly === 'true',
    });
  }

  @Post('asignaciones')
  @Section('RRHH', 'write')
  createAsignacion(@Body() body: CreateAsignacionGuardiaDto, @Req() req: any) {
    return this.asignacionGuardiaService.create(
      req.user.companyId,
      req.user.userId,
      body,
    );
  }

  @Get('asignaciones/guardia/:cedula/historial')
  @Section('RRHH', 'view')
  getHistorial(@Param('cedula') cedula: string, @Req() req: any) {
    return this.asignacionGuardiaService.getHistorial(
      cedula,
      req.user.companyId,
    );
  }

  @Patch('asignaciones/:id/finalizar')
  @Section('RRHH', 'write')
  finalizarAsignacion(
    @Param('id') id: string,
    @Body() body: { fechaFin?: string },
    @Req() req: any,
  ) {
    return this.asignacionGuardiaService.finalizar(
      +id,
      req.user.companyId,
      body?.fechaFin ? new Date(body.fechaFin) : undefined,
    );
  }

  @Delete('asignaciones/:id')
  @Section('RRHH', 'write')
  removeAsignacion(@Param('id') id: string, @Req() req: any) {
    return this.asignacionGuardiaService.remove(+id, req.user.companyId);
  }

  // CUMPLIMIENTO

  @Get('cumplimiento-entidades')
  @Section('RRHH', 'view')
  getComplianceOverview(@Req() req: any) {
    return this.cumplimientoEntidadService.getComplianceOverview(
      req.user.companyId,
    );
  }

  @Get('cumplimiento-entidades/:cedula')
  @Section('RRHH', 'view')
  getComplianceForGuardia(@Param('cedula') cedula: string, @Req() req: any) {
    return this.cumplimientoEntidadService.getComplianceForGuardia(
      req.user.companyId,
      cedula,
    );
  }

  // CONTACTO DEL GUARDIA (correo para recordatorios — desacoplado de
  // AsignacionGuardia, que pasó a ser un historial auto-generado por Drive)

  @Get('guardia-contacto/:cedula')
  @Section('RRHH', 'view')
  getGuardiaContacto(@Param('cedula') cedula: string, @Req() req: any) {
    return this.guardiaContactoService.get(req.user.companyId, cedula);
  }

  @Patch('guardia-contacto/:cedula')
  @Section('RRHH', 'write')
  setGuardiaContacto(
    @Param('cedula') cedula: string,
    @Body() body: { email: string },
    @Req() req: any,
  ) {
    return this.guardiaContactoService.upsert(
      req.user.companyId,
      cedula,
      body?.email,
    );
  }

  // FICHA PERSONAL (datos editables desde la app — teléfono, dirección,
  // contacto de emergencia, etc. — la base de datos es la fuente de la verdad).

  @Get('guardia-ficha')
  @Section('RRHH', 'view')
  getAllGuardiaFichas(@Req() req: any) {
    return this.guardiaFichaPersonalService.getAll(req.user.companyId);
  }

  @Post('guardias/export-pdf')
  @SectionAny(['RRHH', 'OPERACIONES'], 'view')
  async exportGuardiasPdf(
    @Body() dto: ExportGuardiasPdfDto,
    @Res() res: Response,
  ) {
    const pdfBuffer = await this.guardiasExportService.exportPdf(
      dto.columns,
      dto.rows,
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', pdfBuffer.length.toString());
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="listado_guardias_${Date.now()}.pdf"`,
    );
    res.end(pdfBuffer);
  }

  // La ficha y sus campos los usa el formulario único de alta/edición de personas, que también se abre desde
  // Operaciones y Custodias (2026-12-11): manda el permiso del módulo desde el que se trabaja (X-Modulo).
  // Contratación Pública también la ve (solo lectura): abre la ficha de una persona desde sus pantallas (2026-12-14).
  @Get('guardia-ficha/:cedula')
  @SectionAny(['RRHH', 'OPERACIONES', 'CUSTODIAS', 'CONTRATACION_PUBLICA'], 'view')
  getGuardiaFicha(@Param('cedula') cedula: string, @Req() req: any) {
    return this.guardiaFichaPersonalService.get(req.user.companyId, cedula);
  }

  @Patch('guardia-ficha/:cedula')
  @SectionAny(['RRHH', 'OPERACIONES', 'CUSTODIAS'], 'write')
  setGuardiaFicha(
    @Param('cedula') cedula: string,
    @Body() body: UpdateGuardiaFichaPersonalInput,
    @Req() req: any,
  ) {
    return this.guardiaFichaPersonalService.upsert(
      req.user.companyId,
      cedula,
      body,
    );
  }

  // CAMPOS PERSONALIZADOS DE LA FICHA PERSONAL (creables desde la UI por
  // cualquier usuario con acceso al módulo, sin requerir cambio de código)

  @Get('personal-field-definitions')
  @SectionAny(['RRHH', 'OPERACIONES', 'CUSTODIAS', 'CONTRATACION_PUBLICA'], 'view')
  findAllPersonalFieldDefinitions(
    @Req() req: any,
    @Query('scope') scope?: string,
  ) {
    return this.personalFieldDefinitionService.findAll(
      req.user.companyId,
      scope,
    );
  }

  @Post('personal-field-definitions')
  @Section('RRHH', 'write')
  createPersonalFieldDefinition(
    @Body() body: CreatePersonalFieldDefinitionDto,
    @Req() req: any,
  ) {
    return this.personalFieldDefinitionService.create(req.user.companyId, body);
  }

  // Orden y sección de los campos después de arrastrar o mover en «Configurar campos».
  @Post('personal-field-definitions/reordenar')
  @Section('RRHH', 'write')
  reordenarPersonalFieldDefinitions(@Body() body: ReordenarCamposDto, @Req() req: any) {
    return this.personalFichaSecciones.reordenar(req.user.companyId, body);
  }

  // Cuántas fichas tienen dato en el campo: se avisa antes de quitarlo.
  @Get('personal-field-definitions/:id/uso')
  @Section('RRHH', 'view')
  usoPersonalFieldDefinition(@Param('id') id: string, @Req() req: any) {
    return this.personalFichaSecciones.uso(+id, req.user.companyId);
  }

  // Datos propios de la ficha (Sexo, Estado civil…) que la empresa ocultó. Lo lee la ficha desde cualquier módulo.
  @Get('personal-ficha-ocultos')
  @SectionAny(['RRHH', 'OPERACIONES', 'CUSTODIAS', 'CONTRATACION_PUBLICA'], 'view')
  getPersonalFichaOcultos(@Req() req: any, @Query('scope') scope?: string) {
    return this.personalFichaSecciones.ocultos(req.user.companyId, scope === 'PERSONAL_ADMIN' ? 'PERSONAL_ADMIN' : 'GUARDIA');
  }

  @Put('personal-ficha-ocultos')
  @Section('RRHH', 'write')
  setPersonalFichaOculto(@Body() body: OcultarCampoSistemaDto, @Req() req: any) {
    return this.personalFichaSecciones.ocultar(req.user.companyId, body);
  }

  @Patch('personal-field-definitions/:id')
  @Section('RRHH', 'write')
  updatePersonalFieldDefinition(
    @Param('id') id: string,
    @Body() body: UpdatePersonalFieldDefinitionDto,
    @Req() req: any,
  ) {
    return this.personalFieldDefinitionService.update(
      +id,
      req.user.companyId,
      body,
    );
  }

  @Delete('personal-field-definitions/:id')
  @Section('RRHH', 'write')
  removePersonalFieldDefinition(@Param('id') id: string, @Req() req: any) {
    return this.personalFieldDefinitionService.remove(+id, req.user.companyId);
  }

  // FICHA DE PERSONAL ADMINISTRATIVO (datos editables desde la app —
  // departamento, fecha de ingreso, estado, contacto, etc.)

  @Get('administrativo-ficha/:cedula')
  @Section('RRHH', 'view')
  getAdministrativoFicha(@Param('cedula') cedula: string, @Req() req: any) {
    return this.administrativeStaffFichaService.get(req.user.companyId, cedula);
  }

  @Patch('administrativo-ficha/:cedula')
  @Section('RRHH', 'write')
  setAdministrativoFicha(
    @Param('cedula') cedula: string,
    @Body() body: UpdateAdministrativeStaffFichaInput,
    @Req() req: any,
  ) {
    return this.administrativeStaffFichaService.upsert(
      req.user.companyId,
      cedula,
      body,
    );
  }

  // RECORDATORIOS DE VENCIMIENTO (envío manual, personalizado por guardia —
  // no hay cron automático: RRHH decide a quién y cuándo notificar).

  @Post('cumplimiento-entidades/guardia/:cedula/enviar-recordatorio')
  @Section('RRHH', 'write')
  enviarRecordatorio(
    @Param('cedula') cedula: string,
    @Body() body: { medio: string },
    @Req() req: any,
  ) {
    return this.alertaVencimientoService.enviarRecordatorio(
      req.user.companyId,
      cedula,
      body?.medio,
    );
  }

  // BUZÓN DE QUEJAS (enviar es abierto a cualquier empleado con empresa,
  // sin depender del permiso de sección RRHH — solo la gestión lo requiere).

  @Post('complaints')
  createComplaint(@Body() body: CreateComplaintDto, @Req() req: any) {
    return this.complaintService.create(
      body,
      req.user.companyId,
      req.user.userId,
    );
  }

  @Get('complaints')
  @Section('RRHH', 'view')
  getAllComplaints(@Req() req: any) {
    return this.complaintService.findAll(req.user.companyId);
  }

  @Patch('complaints/:id/stage')
  @Section('RRHH', 'write')
  changeComplaintStage(
    @Param('id') id: string,
    @Body() body: ChangeComplaintStageDto,
    @Req() req: any,
  ) {
    return this.complaintService.changeStage(
      Number(id),
      body,
      req.user.companyId,
      req.user.userId,
    );
  }

  @Post('complaints/:id/reply')
  @Section('RRHH', 'write')
  replyComplaint(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: ReplyComplaintDto,
    @Req() req: any,
  ) {
    return this.complaintService.responder(
      id,
      body.notes,
      req.user.companyId,
      req.user.userId,
    );
  }

  @Delete('complaints/:id')
  @Section('RRHH', 'write')
  deleteComplaint(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.complaintService.delete(id, req.user.companyId);
  }

  // QUEJAS EXTERNAS (formulario público quejas.gemeseg.com): configuración de RRHH.
  @Get('complaints-externas/config')
  @Section('RRHH', 'view')
  getComplaintExternasConfig(@Req() req: any) {
    return this.complaintExternaService.getConfig(req.user.companyId);
  }

  @Patch('complaints-externas/config')
  @Section('RRHH', 'write')
  setComplaintExternasEnabled(
    @Body() body: SetComplaintPublicEnabledDto,
    @Req() req: any,
  ) {
    return this.complaintExternaService.setEnabled(
      req.user.companyId,
      body.enabled,
    );
  }

  @Post('complaints-externas/opciones')
  @Section('RRHH', 'write')
  addComplaintExternasOption(
    @Body() body: CreateComplaintPublicOptionDto,
    @Req() req: any,
  ) {
    return this.complaintExternaService.addOption(req.user.companyId, body);
  }

  @Delete('complaints-externas/opciones/:id')
  @Section('RRHH', 'write')
  removeComplaintExternasOption(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: any,
  ) {
    return this.complaintExternaService.removeOption(req.user.companyId, id);
  }

  // CAMPOS EXTRA DEL FORMULARIO DE QUEJAS (configurados por RRHH). El GET no
  // lleva @Section: cualquier empleado que vaya a enviar una queja necesita
  // poder leer qué campos existen para poder llenarlos.
  @Get('complaint-fields')
  getComplaintFields(@Req() req: any) {
    return this.complaintFieldDefinitionService.findAll(req.user.companyId);
  }

  @Post('complaint-fields')
  @Section('RRHH', 'write')
  createComplaintField(@Body() body: CreateComplaintFieldDto, @Req() req: any) {
    return this.complaintFieldDefinitionService.create(
      req.user.companyId,
      body,
    );
  }

  @Patch('complaint-fields/:id')
  @Section('RRHH', 'write')
  updateComplaintField(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateComplaintFieldDto,
    @Req() req: any,
  ) {
    return this.complaintFieldDefinitionService.update(
      id,
      req.user.companyId,
      body,
    );
  }

  @Delete('complaint-fields/:id')
  @Section('RRHH', 'write')
  deleteComplaintField(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.complaintFieldDefinitionService.delete(id, req.user.companyId);
  }

  // ETAPAS DEL PROCESO DE QUEJAS (Fase 5: reemplaza el enum fijo
  // ComplaintStatus por una tabla editable por empresa). El GET no lleva
  // @Section: el formulario/tablero público de quejas necesita poder listar
  // las etapas igual que ya hace con complaint-fields.
  @Get('complaint-stages')
  getComplaintStages(@Req() req: any) {
    return this.complaintStageService.findAll(req.user.companyId);
  }

  @Post('complaint-stages')
  @Section('RRHH', 'write')
  createComplaintStage(@Body() body: CreateComplaintStageDto, @Req() req: any) {
    return this.complaintStageService.create(req.user.companyId, body);
  }

  @Patch('complaint-stages/:id')
  @Section('RRHH', 'write')
  updateComplaintStage(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: UpdateComplaintStageDto,
    @Req() req: any,
  ) {
    return this.complaintStageService.update(id, req.user.companyId, body);
  }

  @Delete('complaint-stages/:id')
  @Section('RRHH', 'write')
  deleteComplaintStage(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.complaintStageService.delete(id, req.user.companyId);
  }
}
