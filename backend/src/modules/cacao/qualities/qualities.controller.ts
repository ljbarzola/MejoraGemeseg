import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Patch,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { Section } from '../../../common/decorators/section.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { UserRole } from '@prisma/client';
import { CacaoQualitiesService } from './qualities.service';
import { CreateQualityDto, UpdateQualityDto } from './dto/quality.dto';
import { UseInterceptors } from '@nestjs/common';
import { PermissionsService } from '../../permissions/permissions.service';
import { CacaoEmpresaInterceptor } from '../common/empresa.interceptor';
import { CacaoSinDineroInterceptor } from '../common/sin-dinero.interceptor';

@Controller('cacao/qualities')
@UseInterceptors(CacaoEmpresaInterceptor, CacaoSinDineroInterceptor)
export class CacaoQualitiesController {
  constructor(
    private readonly service: CacaoQualitiesService,
    private readonly permisos: PermissionsService,
  ) {}

  /** Los precios de una calidad son dinero: sin el permiso de Pagos y cobros no se leen ni se escriben. */
  private async sinPrecios<T extends object>(req: any, dto: T): Promise<T> {
    const conDinero = await this.permisos.hasSectionAccess(req.user, 'CACAO_PAGOS', 'write');
    if (conDinero) return dto;
    const limpio: any = { ...dto };
    delete limpio.isFixedPrice;
    delete limpio.fixedPrice;
    delete limpio.minPrice;
    delete limpio.maxPrice;
    return limpio as T;
  }

  @Get()
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO', 'view')
  findAll(@Req() req: any) {
    return this.service.findAll(req.user.companyId);
  }

  @Post()
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO', 'write')
  async create(@Body() dto: CreateQualityDto, @Req() req: any) {
    return this.service.create(await this.sinPrecios(req, dto), req.user.companyId);
  }

  @Patch(':id')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO', 'write')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateQualityDto,
    @Req() req: any,
  ) {
    return this.service.update(id, await this.sinPrecios(req, dto), req.user.companyId);
  }

  @Delete(':id')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO', 'write')
  remove(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.remove(id, req.user.companyId);
  }
}
