import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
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
import { CacaoLotsService } from './lots.service';
import { SetDryWeightDto } from './dto/dry-weight.dto';
import { UseInterceptors } from '@nestjs/common';
import { CacaoEmpresaInterceptor } from '../common/empresa.interceptor';
import { CacaoSinDineroInterceptor } from '../common/sin-dinero.interceptor';

@Controller('cacao/lots')
@UseInterceptors(CacaoEmpresaInterceptor, CacaoSinDineroInterceptor)
export class CacaoLotsController {
  constructor(private readonly service: CacaoLotsService) {}

  @Get()
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO', 'view')
  findAll(
    @Req() req: any,
    @Query()
    query: { status?: string; qualityId?: string; supplierId?: string },
  ) {
    return this.service.findAll(req.user.companyId, query);
  }

  @Get('next-code')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO', 'view')
  nextCode(@Req() req: any) {
    return this.service.getNextCode(req.user.companyId);
  }

  @Get(':id')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO', 'view')
  findOne(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.findOne(id, req.user.companyId);
  }

  /** Registra (o borra, con null) el peso del lote después de secar, para medir la merma. */
  @Patch(':id/dry-weight')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO', 'write')
  setDryWeight(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SetDryWeightDto,
    @Req() req: any,
  ) {
    return this.service.setDryWeight(id, req.user.companyId, dto.dryWeight);
  }
}
