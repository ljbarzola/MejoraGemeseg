import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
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
import { CacaoPriceFixingsService } from './price-fixings.service';
import { CreatePriceFixingDto } from './dto/create-price-fixing.dto';
import { UpdatePriceFixingDto } from './dto/update-price-fixing.dto';
import { ReasonDto } from '../common/reason.dto';
import { UseInterceptors } from '@nestjs/common';
import { CacaoEmpresaInterceptor } from '../common/empresa.interceptor';

@Controller('cacao/price-fixings')
@UseInterceptors(CacaoEmpresaInterceptor)
export class CacaoPriceFixingsController {
  constructor(private readonly service: CacaoPriceFixingsService) {}

  @Get()
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO_PAGOS', 'view')
  findAll(@Req() req: any) {
    return this.service.findAll(req.user.companyId);
  }

  /** Lotes con precio provisional y sin liquidar: la «Exposición abierta» y la lista de «Nueva fijación». */
  @Get('por-fijar')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO_PAGOS', 'view')
  porFijar(@Req() req: any) {
    return this.service.porFijar(req.user.companyId);
  }

  /** Lotes que no se pueden fijar, con el motivo: la pantalla los explica cuando se busca uno que no está en «por fijar». */
  @Get('por-fijar/excluidos')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO_PAGOS', 'view')
  porFijarExcluidos(@Req() req: any) {
    return this.service.porFijarExcluidos(req.user.companyId);
  }

  @Post()
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO_PAGOS', 'write')
  create(@Body() dto: CreatePriceFixingDto, @Req() req: any) {
    return this.service.create(dto, req.user.companyId, req.user.userId);
  }

  @Patch(':id')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO_PAGOS', 'write')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePriceFixingDto,
    @Req() req: any,
  ) {
    return this.service.update(id, dto, req.user.companyId);
  }

  /** Borra (anula) una fijación con motivo. */
  @Post(':id/void')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO_PAGOS', 'write')
  void(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReasonDto,
    @Req() req: any,
  ) {
    return this.service.void(id, req.user.companyId, req.user.userId, dto.reason);
  }
}
