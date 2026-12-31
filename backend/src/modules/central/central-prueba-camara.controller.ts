import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Section } from '../../common/decorators/section.decorator';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { CentralPruebaCamaraService } from './central-prueba-camara.service';
import { ejemploDisponible } from './central.controller';
import { AnalizarFotosDto } from './dto/prueba-camara.dto';

/** Banco de pruebas de cámaras. Solo fuera de producción: usa el modelo y los datos de ESTA computadora. */
@Controller('central/prueba-camara')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CentralPruebaCamaraController {
  constructor(private readonly prueba: CentralPruebaCamaraService) {}

  private soloLocal() {
    if (!ejemploDisponible()) throw new NotFoundException();
  }

  @Get('estado')
  @Section('CENTRAL', 'view')
  estado() {
    this.soloLocal();
    return this.prueba.estado();
  }

  @Get('recursos')
  @Section('CENTRAL', 'view')
  recursos() {
    this.soloLocal();
    return this.prueba.recursos();
  }

  @Post('analizar')
  @HttpCode(200)
  @Section('CENTRAL', 'write')
  analizar(
    @Req()
    req: { user: { userId: number; role: string; companyId: number | null } },
    @Body() dto: AnalizarFotosDto,
  ) {
    this.soloLocal();
    if (!req.user.companyId)
      throw new BadRequestException(
        'La Central se usa desde la cuenta de una empresa.',
      );
    return this.prueba.analizar(
      {
        userId: req.user.userId,
        role: req.user.role,
        companyId: req.user.companyId,
      },
      dto,
    );
  }
}
