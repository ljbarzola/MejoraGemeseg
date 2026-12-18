import { Controller, Get, Query, Req, Res, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Matches, Max, Min } from 'class-validator';
import type { Response } from 'express';
import { SectionPermissionGuard } from '../../../../common/guards/section-permission.guard';
import { Section } from '../../../../common/decorators/section.decorator';
import { CPEconomistaService } from './cp-economista.service';
import { CPEconomistaExportService } from './cp-economista-export.service';

export class EconomistaQueryDto {
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'El mes debe ser AAAA-MM' })
  mes?: string;

  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'El mes de inicio debe ser AAAA-MM' })
  desde?: string;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha de corte debe ser AAAA-MM-DD' })
  corte?: string;

  @IsOptional()
  @IsIn(['PUBLICA', 'PRIVADA'], { message: 'El tipo de entidad no es válido' })
  tipo?: string;

  @IsOptional()
  @IsIn(['COSTA', 'SIERRA', 'AMAZONIA', 'INSULAR', 'SIN_REGION'], { message: 'La región no es válida' })
  region?: string;

  @IsOptional()
  @IsIn(['24', '12', '10', '8', 'OTRO'], { message: 'Las horas del servicio no son válidas' })
  horas?: string;

  @IsOptional()
  @IsIn(['LETAL', 'FOGUEO', 'TRAUMATICO', 'SIN_ARMA', 'MOVIL', 'REVOLVER', 'PISTOLA', 'ESCOPETA', 'SIN_DATO', 'OTRO'], { message: 'El tipo de arma no es válido' })
  armamento?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(3)
  @Max(36)
  meses?: number;
}

/**
 * Informe mensual para Gerencia / Economista y evolución mes a mes (2026-12-15). Solo lectura (más la foto del mes en curso).
 * Permiso: ver Contratación Pública, igual que el Dashboard.
 */
@Controller('contratacion-publica/informe-economista')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CPEconomistaController {
  constructor(
    private readonly service: CPEconomistaService,
    private readonly exportar: CPEconomistaExportService,
  ) {}

  @Get()
  @Section('CONTRATACION_PUBLICA', 'view')
  informe(@Query() q: EconomistaQueryDto, @Req() req: any) {
    return this.service.informe(req.user, q);
  }

  @Get('evolucion')
  @Section('CONTRATACION_PUBLICA', 'view')
  evolucion(@Query() q: EconomistaQueryDto, @Req() req: any) {
    return this.service.evolucion(req.user, q);
  }

  @Get('excel')
  @Section('CONTRATACION_PUBLICA', 'view')
  async excel(@Query() q: EconomistaQueryDto, @Req() req: any, @Res() res: Response) {
    const datos = await this.service.paraExportar(req.user, q);
    const buf = await this.exportar.excel(datos);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="informe-contratacion-publica-${datos.informe.mes}.xlsx"`);
    res.setHeader('Content-Length', buf.length.toString());
    res.end(buf);
  }

  @Get('pdf')
  @Section('CONTRATACION_PUBLICA', 'view')
  async pdf(@Query() q: EconomistaQueryDto, @Req() req: any, @Res() res: Response) {
    const datos = await this.service.paraExportar(req.user, q);
    const buf = await this.exportar.pdf(datos);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="informe-contratacion-publica-${datos.informe.mes}.pdf"`);
    res.setHeader('Content-Length', buf.length.toString());
    res.end(buf);
  }
}
