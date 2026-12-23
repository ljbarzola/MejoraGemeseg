import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { Section } from '../../../common/decorators/section.decorator';
import { CacaoKardexService } from './kardex.service';
import { UseInterceptors } from '@nestjs/common';
import { CacaoEmpresaInterceptor } from '../common/empresa.interceptor';
import { CacaoSinDineroInterceptor } from '../common/sin-dinero.interceptor';

@Controller('cacao/kardex')
@UseInterceptors(CacaoEmpresaInterceptor, CacaoSinDineroInterceptor)
export class CacaoKardexController {
  constructor(private readonly service: CacaoKardexService) {}

  @Get()
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO', 'view')
  findAll(@Req() req: any, @Query() query: { lotId?: string }) {
    return this.service.findAll(req.user.companyId, query);
  }

  @Get(':lotId')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO', 'view')
  findByLot(@Param('lotId', ParseIntPipe) lotId: number, @Req() req: any) {
    return this.service.findByLot(lotId, req.user.companyId);
  }
}
