import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { VentasClientesService } from './ventas-clientes.service';
import { leerFiltros } from './ventas-segmento.util';
import {
  CreateSalesClientDto,
  UpdateSalesClientDto,
  CreateSalesClientFieldDto,
  UpdateSalesClientFieldDto,
  CreateReferralDto,
  ChangeSalesClientStageDto,
  CreateSalesClientActivityDto,
  CreateSalesClientStageDto,
  MarkSalesClientDoneDto,
  UpdateSalesClientActivityDto,
  UpdateSalesClientStageDto,
  CreateSalesContactDto,
  UpdateSalesContactDto,
} from './dto/client.dto';

@Controller('ventas/clientes')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class VentasClientesController {
  constructor(private readonly clientesService: VentasClientesService) {}

  // Sin @Section a propósito: cualquier empleado autenticado debe poder
  // referir un cliente potencial, tenga o no acceso al módulo Ventas (mismo
  // motivo que Enviar una queja / Sistemas-tickets).
  @Post('referir')
  referir(@Req() req: any, @Body() dto: CreateReferralDto) {
    return this.clientesService.createReferral(
      dto,
      req.user.companyId,
      req.user.userId,
    );
  }

  // Tampoco lleva @Section: es la bandeja de "lo que yo he referido", propia
  // de cualquier usuario, no la gestión de Ventas.
  @Get('mis-referidos')
  misReferidos(@Req() req: any) {
    return this.clientesService.listMyReferrals(
      req.user.userId,
      req.user.companyId,
    );
  }

  // Tampoco lleva @Section: el formulario abierto de «Referir un cliente» lee los servicios activos del
  // catálogo de Configuración → Servicios (igual que Nueva oportunidad).
  @Get('servicios-referir')
  serviciosParaReferir(@Req() req: any) {
    return this.clientesService.serviciosParaReferir(req.user.companyId);
  }

  // El GET no lleva @Section: el formulario abierto de "Referir un cliente"
  // necesita poder leer las opciones de "Servicio requerido" sin tener
  // acceso a Ventas (mismo patrón que complaint-fields).
  @Get('fields')
  listFields(@Req() req: any) {
    return this.clientesService.listFields(req.user.companyId);
  }

  @Post('fields')
  @Section('VENTAS', 'write')
  addField(@Req() req: any, @Body() dto: CreateSalesClientFieldDto) {
    return this.clientesService.addField(req.user.companyId, dto);
  }

  @Patch('fields/:id')
  @Section('VENTAS', 'write')
  updateField(
    @Req() req: any,
    @Param('id') id: string,
    @Body() dto: UpdateSalesClientFieldDto,
  ) {
    return this.clientesService.updateField(req.user.companyId, +id, dto);
  }

  @Delete('fields/:id')
  @Section('VENTAS', 'write')
  deleteField(@Req() req: any, @Param('id') id: string) {
    return this.clientesService.deleteField(req.user.companyId, +id);
  }

  // Etapas del pipeline. GET sin @Section: "Mis Referidos" necesita poder
  // leer labels/colores de las etapas.
  @Get('stages')
  listStages(@Req() req: any) {
    return this.clientesService.listStages(req.user.companyId);
  }

  @Post('stages')
  @Section('VENTAS', 'write')
  createStage(@Req() req: any, @Body() dto: CreateSalesClientStageDto) {
    return this.clientesService.createStage(req.user.companyId, dto);
  }

  @Patch('stages/:id')
  @Section('VENTAS', 'write')
  updateStage(
    @Req() req: any,
    @Param('id') id: string,
    @Body() dto: UpdateSalesClientStageDto,
  ) {
    return this.clientesService.updateStage(+id, req.user.companyId, dto);
  }

  @Delete('stages/:id')
  @Section('VENTAS', 'write')
  deleteStage(@Req() req: any, @Param('id') id: string) {
    return this.clientesService.deleteStage(+id, req.user.companyId);
  }

  @Patch(':id/stage')
  @Section('VENTAS', 'write')
  changeStage(
    @Req() req: any,
    @Param('id') id: string,
    @Body() dto: ChangeSalesClientStageDto,
  ) {
    return this.clientesService.changeStage(
      +id,
      dto,
      req.user.companyId,
      req.user.userId,
    );
  }

  // Dashboard de Ventas basado en Clientes. Va antes de `@Get(':id')` para
  // que "dashboard" no se lea como un id.
  @Get('dashboard')
  @Section('VENTAS', 'view')
  dashboard(
    @Req() req: any,
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
    @Query('responsable') responsable?: string,
    @Query('hoy') hoy?: string,
  ) {
    return this.clientesService.getDashboard(
      req.user.companyId,
      { userId: req.user.userId, role: req.user.role },
      // Filtros del Dashboard (2026-11-17): los mismos que las demás pestañas (ventas-segmento.util.ts).
      { desde, hasta, responsable, hoy, filtros: leerFiltros(req.query) },
    );
  }

  // Contactos del cliente (Fase 2): varias personas, cada una con varios
  // teléfonos/correos etiquetados.
  @Get(':id/contactos')
  @Section('VENTAS', 'view')
  listContacts(@Req() req: any, @Param('id') id: string) {
    return this.clientesService.listContacts(req.user.companyId, +id);
  }

  @Post(':id/contactos')
  @Section('VENTAS', 'write')
  createContact(
    @Req() req: any,
    @Param('id') id: string,
    @Body() dto: CreateSalesContactDto,
  ) {
    return this.clientesService.createContact(
      req.user.companyId,
      +id,
      req.user.userId,
      dto,
    );
  }

  @Patch('contactos/:contactId')
  @Section('VENTAS', 'write')
  updateContact(
    @Req() req: any,
    @Param('contactId') contactId: string,
    @Body() dto: UpdateSalesContactDto,
  ) {
    return this.clientesService.updateContact(req.user.companyId, +contactId, dto);
  }

  @Delete('contactos/:contactId')
  @Section('VENTAS', 'write')
  deleteContact(@Req() req: any, @Param('contactId') contactId: string) {
    return this.clientesService.deleteContact(req.user.companyId, +contactId);
  }

  // Ficha del cliente: línea de tiempo y actividades (notas, llamadas...).
  @Get(':id/timeline')
  @Section('VENTAS', 'view')
  timeline(@Req() req: any, @Param('id') id: string) {
    return this.clientesService.getTimeline(req.user.companyId, +id, {
      userId: req.user.userId,
      role: req.user.role,
    });
  }

  @Post(':id/activities')
  @Section('VENTAS', 'write')
  addActivity(
    @Req() req: any,
    @Param('id') id: string,
    @Body() dto: CreateSalesClientActivityDto,
  ) {
    return this.clientesService.addActivity(
      req.user.companyId,
      +id,
      req.user.userId,
      dto,
    );
  }

  // Editar/borrar: solo quien la escribió o un ADMIN (lo valida el servicio).
  @Patch('activities/:activityId')
  @Section('VENTAS', 'write')
  updateActivity(
    @Req() req: any,
    @Param('activityId') activityId: string,
    @Body() dto: UpdateSalesClientActivityDto,
  ) {
    return this.clientesService.updateActivity(
      req.user.companyId,
      +activityId,
      { userId: req.user.userId, role: req.user.role },
      dto,
    );
  }

  @Delete('activities/:activityId')
  @Section('VENTAS', 'write')
  deleteActivity(@Req() req: any, @Param('activityId') activityId: string) {
    return this.clientesService.deleteActivity(
      req.user.companyId,
      +activityId,
      { userId: req.user.userId, role: req.user.role },
    );
  }

  // "Hecho" de la vista Hoy: lo que se hizo + el nuevo siguiente paso.
  @Post(':id/hecho')
  @Section('VENTAS', 'write')
  markDone(
    @Req() req: any,
    @Param('id') id: string,
    @Body() dto: MarkSalesClientDoneDto,
  ) {
    return this.clientesService.markDone(
      req.user.companyId,
      +id,
      req.user.userId,
      dto,
    );
  }

  // "Responsable" (quién de Ventas atiende la venta) — cada quien se
  // auto-asigna/desasigna, nadie asigna el cliente de otra persona desde acá.
  @Post(':id/asignarme')
  @Section('VENTAS', 'write')
  asignarme(@Req() req: any, @Param('id') id: string) {
    return this.clientesService.asignarme(
      req.user.companyId,
      +id,
      req.user.userId,
    );
  }

  @Delete(':id/asignarme')
  @Section('VENTAS', 'write')
  quitarme(@Req() req: any, @Param('id') id: string) {
    return this.clientesService.quitarme(
      req.user.companyId,
      +id,
      req.user.userId,
    );
  }

  @Get()
  @Section('VENTAS', 'view')
  list(@Req() req: any) {
    return this.clientesService.listClients(req.user.companyId);
  }

  @Get(':id')
  @Section('VENTAS', 'view')
  getOne(@Req() req: any, @Param('id') id: string) {
    return this.clientesService.getClient(req.user.companyId, +id);
  }

  @Post()
  @Section('VENTAS', 'write')
  create(@Req() req: any, @Body() dto: CreateSalesClientDto) {
    return this.clientesService.createClient(
      req.user.companyId,
      req.user.userId,
      dto,
    );
  }

  @Patch(':id')
  @Section('VENTAS', 'write')
  update(
    @Req() req: any,
    @Param('id') id: string,
    @Body() dto: UpdateSalesClientDto,
  ) {
    return this.clientesService.updateClient(req.user.companyId, +id, dto);
  }

  @Delete(':id')
  @Section('VENTAS', 'write')
  remove(@Req() req: any, @Param('id') id: string) {
    return this.clientesService.deleteClient(req.user.companyId, +id);
  }
}
