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
import { VentasService, type ActorVisitas } from './ventas.service';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import type { UbicacionInput } from './ubicacion.util';

@Controller('ventas')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class VentasController {
  constructor(private readonly ventasService: VentasService) {}

  private actor(req: any): ActorVisitas {
    return { userId: req.user.userId, role: req.user.role };
  }

  // ==================== METAS Y SEMÁFORO ====================
  @Get('goals')
  @Section('VENTAS', 'view')
  getGoals(
    @Req() req: any,
    @Query('year') year?: string,
    @Query('week') week?: string,
  ) {
    return this.ventasService.getGoals(
      req.user.companyId,
      year ? +year : undefined,
      week ? +week : undefined,
    );
  }

  @Post('goals')
  @Section('VENTAS', 'write')
  setGoal(
    @Req() req: any,
    @Body()
    body: {
      userId: number;
      year: number;
      weekNumber: number;
      weeklyVisitGoal: number;
    },
  ) {
    return this.ventasService.setGoal(
      req.user.companyId,
      body.userId,
      body.year,
      body.weekNumber,
      body.weeklyVisitGoal,
    );
  }

  // ==================== VISITAS ====================
  @Get('visits')
  @Section('VENTAS', 'view')
  getVisits(
    @Req() req: any,
    @Query('userId') userId?: string,
    @Query('status') status?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    // Quién pide sale de la sesión: un vendedor solo recibe sus visitas aunque mande otro `userId`; gerencia
    // (ADMIN/MANAGER) recibe las de todos los vendedores de su empresa y puede acotar a uno con `userId`.
    return this.ventasService.getVisits(
      req.user.companyId,
      { userId: userId ? +userId : undefined, status, startDate, endDate },
      this.actor(req),
    );
  }

  // Opciones del filtro «Vendedor» (gerencia: el equipo de su empresa; un vendedor: solo él).
  @Get('visits/vendedores')
  @Section('VENTAS', 'view')
  getVendedoresVisitas(@Req() req: any) {
    return this.ventasService.getVendedoresVisitas(req.user.companyId, this.actor(req));
  }

  @Post('visits')
  @Section('VENTAS', 'write')
  createVisit(
    @Req() req: any,
    @Body()
    body: {
      salesClientId?: number | null;
      opportunityId?: number | null;
      clientName?: string;
      clientAddress?: string;
      clientPhone?: string;
      visitDate: string;
      notes?: string;
      ubicacion?: UbicacionInput | null;
    },
  ) {
    return this.ventasService.createVisit(req.user.companyId, req.user.userId, body);
  }

  @Patch('visits/:id')
  @Section('VENTAS', 'write')
  updateVisit(
    @Param('id') id: string,
    @Req() req: any,
    @Body()
    body: {
      salesClientId?: number | null;
      opportunityId?: number | null;
      visitDate?: string;
      notes?: string | null;
      ubicacion?: UbicacionInput | null;
    },
  ) {
    return this.ventasService.updateVisit(+id, req.user.companyId, body, this.actor(req));
  }

  @Post('visits/:id/checkin')
  @Section('VENTAS', 'write')
  checkInVisit(
    @Param('id') id: string,
    @Req() req: any,
    @Body() body: { lat?: number; lng?: number; confirmado?: boolean },
  ) {
    return this.ventasService.checkInVisit(
      +id,
      req.user.companyId,
      req.user.userId,
      body.lat,
      body.lng,
      body.confirmado === true,
      this.actor(req),
    );
  }

  @Post('visits/:id/complete')
  @Section('VENTAS', 'write')
  completeVisit(
    @Param('id') id: string,
    @Req() req: any,
    @Body()
    body: {
      commercialOffer?: string;
      quotedAmount?: number;
      outcome?: string;
      notes?: string;
      serviceIds?: number[];
    },
  ) {
    return this.ventasService.completeVisit(
      +id,
      req.user.companyId,
      req.user.userId,
      body,
      this.actor(req),
    );
  }

  @Post('visits/:id/cancel')
  @Section('VENTAS', 'write')
  cancelVisit(
    @Param('id') id: string,
    @Req() req: any,
    @Body() body: { motivo?: string; notes?: string; reason?: string },
  ) {
    // `motivo` (2026-11-17) es el motivo elegido; `notes`/`reason` el detalle opcional.
    const motivo = typeof body?.motivo === 'string' ? body.motivo : undefined;
    const detalle = typeof body?.notes === 'string' ? body.notes : typeof body?.reason === 'string' ? body.reason : undefined;
    return this.ventasService.cancelVisit(+id, req.user.companyId, motivo, detalle, this.actor(req));
  }

  @Delete('visits/:id')
  @Section('VENTAS', 'write')
  deleteVisit(@Param('id') id: string, @Req() req: any) {
    return this.ventasService.deleteVisit(+id, req.user.companyId, this.actor(req));
  }

  // ==================== CRM LEADS ====================
  @Get('leads')
  @Section('VENTAS', 'view')
  getLeads(
    @Req() req: any,
    @Query('assignedUserId') assignedUserId?: string,
    @Query('status') status?: string,
    @Query('source') source?: string,
  ) {
    return this.ventasService.getLeads(req.user.companyId, {
      assignedUserId: assignedUserId ? +assignedUserId : undefined,
      status,
      source,
    });
  }

  @Post('leads')
  @Section('VENTAS', 'write')
  createLead(
    @Req() req: any,
    @Body()
    body: {
      fullName: string;
      email?: string;
      phone?: string;
      companyName?: string;
      source?: string;
      campaignName?: string;
      estimatedValue?: number;
      notes?: string;
      assignedUserId?: number;
    },
  ) {
    return this.ventasService.createLead(req.user.companyId, body);
  }

  @Patch('leads/:id/assign')
  @Section('VENTAS', 'write')
  assignLead(
    @Param('id') id: string,
    @Req() req: any,
    @Body() body: { assignedUserId: number },
  ) {
    return this.ventasService.assignLead(
      +id,
      req.user.companyId,
      body.assignedUserId,
    );
  }

  @Patch('leads/:id/status')
  @Section('VENTAS', 'write')
  updateLeadStatus(
    @Param('id') id: string,
    @Req() req: any,
    @Body() body: { status: string; closedValue?: number },
  ) {
    return this.ventasService.updateLeadStatus(
      +id,
      req.user.companyId,
      body.status,
      body.closedValue,
    );
  }

  @Delete('leads/:id')
  @Section('VENTAS', 'write')
  deleteLead(@Param('id') id: string, @Req() req: any) {
    return this.ventasService.deleteLead(+id, req.user.companyId);
  }

  // ==================== DASHBOARD & MÉTRICAS ====================
  @Get('dashboard')
  @Section('VENTAS', 'view')
  getDashboardMetrics(
    @Req() req: any,
    @Query('year') year?: string,
    @Query('week') week?: string,
  ) {
    return this.ventasService.getDashboardMetrics(
      req.user.companyId,
      year ? +year : undefined,
      week ? +week : undefined,
    );
  }

  // ==================== API KEYS ====================
  @Get('api-keys')
  @Section('VENTAS', 'view')
  getApiKeys(@Req() req: any) {
    return this.ventasService.getApiKeys(req.user.companyId);
  }

  @Post('api-keys')
  @Section('VENTAS', 'write')
  createApiKey(@Req() req: any, @Body() body: { name: string }) {
    return this.ventasService.createApiKey(req.user.companyId, body.name);
  }

  @Delete('api-keys/:id')
  @Section('VENTAS', 'write')
  deleteApiKey(@Param('id') id: string, @Req() req: any) {
    return this.ventasService.deleteApiKey(+id, req.user.companyId);
  }
}
