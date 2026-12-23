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
import { UserRole } from '@prisma/client';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { Section } from '../../../common/decorators/section.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { VoidPaymentDto } from '../common/payment.dto';
import { CacaoSupplierAdvancesService } from './advances.service';
import { CreateAdvanceDto } from './dto/advance.dto';
import { UseInterceptors } from '@nestjs/common';
import { CacaoEmpresaInterceptor } from '../common/empresa.interceptor';

@Controller('cacao/anticipos')
@UseInterceptors(CacaoEmpresaInterceptor)
export class CacaoSupplierAdvancesController {
  constructor(private readonly service: CacaoSupplierAdvancesService) {}

  /** Todos los proveedores con anticipos: anticipado, descontado y saldo (pantalla de Anticipos). */
  @Get('resumen')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO_PAGOS', 'view')
  resumen(@Req() req: any) {
    return this.service.resumen(req.user.companyId);
  }

  /** Movimientos y saldo de anticipos de un proveedor. */
  @Get()
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO_PAGOS', 'view')
  list(@Query('supplierId', ParseIntPipe) supplierId: number, @Req() req: any) {
    return this.service.list(supplierId, req.user.companyId);
  }

  @Post()
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO_PAGOS', 'write')
  create(@Body() dto: CreateAdvanceDto, @Req() req: any) {
    return this.service.create(dto, req.user.companyId, req.user.userId);
  }

  @Post(':id/void')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO_PAGOS', 'write')
  void(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: VoidPaymentDto,
    @Req() req: any,
  ) {
    return this.service.void(
      id,
      dto.reason,
      req.user.companyId,
      req.user.userId,
    );
  }
}
