import {
  Body,
  Controller,
  HttpCode,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { Section } from '../../common/decorators/section.decorator';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import {
  exportarTablaExcel,
  exportarTablaPdf,
} from '../../common/utils/tabla-export.util';
import { ExportarTablaDto } from '../ventas/ventas-exportar.controller';

/** Da formato (Excel o PDF) a lo que ya muestra una tabla. La ruta de Ventas exige permiso de Ventas y un operador no lo tiene. */
@Controller('central/exportar-tabla')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CentralExportarController {
  @Post()
  @HttpCode(200)
  @Section('CENTRAL', 'view')
  async exportar(@Body() dto: ExportarTablaDto, @Res() res: Response) {
    const excel = dto.formato === 'xlsx';
    const archivo = await (excel ? exportarTablaExcel : exportarTablaPdf)(
      dto.titulo,
      dto.columns,
      dto.rows,
    );
    res.setHeader(
      'Content-Type',
      excel
        ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : 'application/pdf',
    );
    res.setHeader('Content-Length', archivo.length.toString());
    res.end(archivo);
  }
}
