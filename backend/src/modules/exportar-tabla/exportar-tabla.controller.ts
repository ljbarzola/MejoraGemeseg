import { Body, Controller, HttpCode, Post, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard } from '@nestjs/passport';
import { ExportarTablaDto, LibroPdfDto } from './exportar-tabla.dto';
import { libroExcelAPdf } from '../../common/utils/libro-pdf.util';
import { enviarTablaExportada } from '../../common/utils/tabla-export.util';

// Da formato (Excel o PDF) a lo que ya muestra una tabla de CUALQUIER módulo
// (Contabilidad, Custodias, Marketing, Documentos, Ventas...). Los datos ya los
// tiene la pantalla, con sus filtros y con lo que esa persona puede ver; aquí no
// se lee nada de la base. Por eso pide sesión iniciada pero NO el permiso de una
// sección: antes la ruta vivía en Ventas y quien no tenía Ventas no podía
// exportar en ningún otro módulo. El CSV se arma en el navegador.
@Controller('exportar-tabla')
@UseGuards(AuthGuard('jwt'))
export class ExportarTablaController {
  @Post()
  @HttpCode(200)
  exportar(@Body() dto: ExportarTablaDto, @Res() res: Response) {
    return enviarTablaExportada(res, dto);
  }

  // El PDF de un informe que ya es un Excel (se arma en el navegador o lo entregó la ruta de su módulo, con su
  // permiso): aquí solo se le da formato, igual que arriba.
  @Post('libro-pdf')
  @HttpCode(200)
  async libroPdf(@Body() dto: LibroPdfDto, @Res() res: Response) {
    const pdf = await libroExcelAPdf(dto.titulo, Buffer.from(dto.archivo, 'base64'));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', pdf.length.toString());
    res.end(pdf);
  }
}
