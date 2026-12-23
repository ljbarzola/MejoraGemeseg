import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { Section } from '../../../common/decorators/section.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { UserRole } from '@prisma/client';
import { CacaoSettlementsService } from './settlements.service';
import { CreateSettlementDto } from './dto/create-settlement.dto';
import { SettlementDecisionDto } from './dto/decision.dto';
import { ApproveManySettlementsDto } from './dto/approve-many.dto';
import { UseInterceptors } from '@nestjs/common';
import { CacaoEmpresaInterceptor } from '../common/empresa.interceptor';
import { CacaoSinDineroInterceptor } from '../common/sin-dinero.interceptor';

@Controller('cacao/settlements')
@UseInterceptors(CacaoEmpresaInterceptor)
export class CacaoSettlementsController {
  constructor(private readonly service: CacaoSettlementsService) {}

  @Get()
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO_PAGOS', 'view')
  findAll(@Req() req: any) {
    return this.service.findAll(req.user.companyId);
  }

  @Get('next-id')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO_PAGOS', 'view')
  nextId(@Req() req: any) {
    return this.service.getNextId(req.user.companyId);
  }

  @Get('available-lots')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO', 'view') // lo de acopio: qué entregas se pueden liquidar; el dinero va en CACAO_PAGOS
  @UseInterceptors(CacaoSinDineroInterceptor) // sin CACAO_PAGOS se omiten los costos del lote
  availableLots(
    @Query('supplierId', ParseIntPipe) supplierId: number,
    @Req() req: any,
  ) {
    return this.service.getAvailableLots(supplierId, req.user.companyId);
  }

  @Get(':id')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO_PAGOS', 'view')
  findOne(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.findOne(id, req.user.companyId);
  }

  @Post()
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO_PAGOS', 'write')
  create(@Body() dto: CreateSettlementDto, @Req() req: any) {
    return this.service.create(dto, req.user.companyId, req.user.userId);
  }

  /** Aprueba varias liquidaciones; devuelve cuáles se aprobaron y cuáles no, con el motivo. */
  @Post('approve-bulk')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Section('CACAO_PAGOS', 'write')
  approveBulk(@Body() dto: ApproveManySettlementsDto, @Req() req: any) {
    return this.service.approveMany(
      dto.ids,
      req.user.companyId,
      req.user.userId,
      req.user.role,
    );
  }

  @Post(':id/approve')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Section('CACAO_PAGOS', 'write')
  approve(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.approve(
      id,
      req.user.companyId,
      req.user.userId,
      req.user.role,
    );
  }

  @Post(':id/reject')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Section('CACAO_PAGOS', 'write')
  reject(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SettlementDecisionDto,
    @Req() req: any,
  ) {
    return this.service.reject(
      id,
      req.user.companyId,
      req.user.userId,
      dto.reason,
    );
  }

  @Post(':id/cancel')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Section('CACAO_PAGOS', 'write')
  cancel(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SettlementDecisionDto,
    @Req() req: any,
  ) {
    return this.service.cancel(
      id,
      req.user.companyId,
      req.user.userId,
      dto.reason,
    );
  }
}
