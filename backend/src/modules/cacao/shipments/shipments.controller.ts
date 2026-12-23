import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { Section } from '../../../common/decorators/section.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { UserRole } from '@prisma/client';
import { CacaoShipmentsService } from './shipments.service';
import { CreateShipmentDto } from './dto/create-shipment.dto';
import { ReasonDto } from '../common/reason.dto';
import { UseInterceptors } from '@nestjs/common';
import { CacaoEmpresaInterceptor } from '../common/empresa.interceptor';
import { CacaoSinDineroInterceptor } from '../common/sin-dinero.interceptor';

@Controller('cacao/shipments')
@UseInterceptors(CacaoEmpresaInterceptor, CacaoSinDineroInterceptor)
export class CacaoShipmentsController {
  constructor(private readonly service: CacaoShipmentsService) {}

  @Get()
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO_PAGOS', 'view') // el embarque lleva cliente, precio y cobro: sin Pagos y cobros no se lista
  findAll(@Req() req: any) {
    return this.service.findAll(req.user.companyId);
  }

  @Get('next-id')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO_PAGOS', 'view')
  nextId(@Req() req: any) {
    return this.service.getNextId(req.user.companyId);
  }

  @Post()
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO_PAGOS', 'write') // el embarque lleva precio de venta, costo y cuenta por cobrar: es dinero
  create(@Body() dto: CreateShipmentDto, @Req() req: any) {
    return this.service.create(dto, req.user.companyId, req.user.userId);
  }

  /** Anula un embarque con motivo (solo administrador): devuelve los kilos a sus lotes. */
  @Post(':id/cancel')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO_PAGOS', 'write')
  cancel(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReasonDto,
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
