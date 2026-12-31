import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Section } from '../../common/decorators/section.decorator';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { CentralManualService } from './central-manual.service';
import { EventoManualDto } from './dto/central-manual.dto';
import type { UsuarioCentral } from './central.types';

interface Peticion {
  user: { userId: number; role: string; companyId: number | null };
}

@Controller('central')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CentralManualController {
  constructor(private readonly manual: CentralManualService) {}

  private usuario(req: Peticion): UsuarioCentral {
    if (!req.user.companyId)
      throw new BadRequestException(
        'La Central se usa desde la cuenta de una empresa.',
      );
    return {
      userId: req.user.userId,
      role: req.user.role,
      companyId: req.user.companyId,
    };
  }

  @Get('eventos-manuales/cuentas')
  @Section('CENTRAL', 'view')
  buscarCuentas(@Req() req: Peticion, @Query('q') q?: string) {
    return this.manual.buscarCuentas(this.usuario(req).companyId, q ?? '');
  }

  @Post('eventos-manuales')
  @Section('CENTRAL', 'write')
  generar(@Req() req: Peticion, @Body() dto: EventoManualDto) {
    return this.manual.generar(this.usuario(req), dto);
  }
}
