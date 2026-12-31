import {
  BadRequestException,
  Controller,
  Get,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Section } from '../../common/decorators/section.decorator';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { CentralReportesService } from './central-reportes.service';
import { HistoricoDto, PeriodoDto } from './dto/central-reportes.dto';

interface Peticion {
  user: { companyId: number | null };
}

@Controller('central')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CentralReportesController {
  constructor(private readonly reportes: CentralReportesService) {}

  private empresa(req: Peticion): number {
    if (!req.user.companyId)
      throw new BadRequestException(
        'La Central se usa desde la cuenta de una empresa.',
      );
    return req.user.companyId;
  }

  @Get('historico')
  @Section('CENTRAL', 'view')
  historico(@Req() req: Peticion, @Query() dto: HistoricoDto) {
    return this.reportes.historico(this.empresa(req), dto);
  }

  @Get('reportes')
  @Section('CENTRAL', 'view')
  resumenes(@Req() req: Peticion, @Query() dto: PeriodoDto) {
    return this.reportes.reportes(this.empresa(req), dto);
  }
}
