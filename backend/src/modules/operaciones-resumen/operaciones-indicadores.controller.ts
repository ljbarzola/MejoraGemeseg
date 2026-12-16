import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { IsNumber } from 'class-validator';
import { Type } from 'class-transformer';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { FactorSupervisoresService } from './factor-supervisores.service';

class UmbralFactorDto {
  @Type(() => Number)
  @IsNumber({}, { message: 'Escribe el umbral como número (por ejemplo 2).' })
  umbral: number;
}

/** Indicadores del Resumen de Operaciones (Fase 1). Ver = leerlos; escribir = cambiar el umbral de la empresa. */
@Controller('operaciones/indicadores')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class OperacionesIndicadoresController {
  constructor(private readonly factor: FactorSupervisoresService) {}

  @Get('factor-supervisores')
  @Section('OPERACIONES', 'view')
  obtener(@Req() req: { user: { companyId: number } }) {
    return this.factor.obtener(req.user.companyId);
  }

  @Put('factor-supervisores/umbral')
  @Section('OPERACIONES', 'write')
  guardarUmbral(@Req() req: { user: { companyId: number } }, @Body() dto: UmbralFactorDto) {
    return this.factor.guardarUmbral(req.user.companyId, dto.umbral);
  }
}
