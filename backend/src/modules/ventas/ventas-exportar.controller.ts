import { Body, Controller, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AuthGuard } from '@nestjs/passport';
import { ArrayMaxSize, IsArray } from 'class-validator';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { VentasHistorialExportService } from './ventas-historial-export.service';
import { enviarTablaExportada } from '../../common/utils/tabla-export.util';
import { ExportarTablaDto } from '../exportar-tabla/exportar-tabla.dto';

// Sigue saliendo de aquí para quien ya lo importaba desde este archivo.
export { ExportarTablaDto };

export class HistorialExportarDto {
  // Una entrada por fila de la tabla: dice de qué oportunidad, posible cliente o
  // empresa/persona es, para traer su historial. La forma se revisa en el servicio.
  @IsArray()
  @ArrayMaxSize(20000)
  filas: {
    fila: string;
    leadId?: number | null;
    oportunidadId?: number | null;
    clienteId?: number | null;
  }[];
}

// Lo de Ventas y CRM para exportar. Lo que se exporta (la tabla) ya lo tiene la pantalla; el
// historial sí se lee de la base, por eso exige VENTAS. El formato en sí (Excel/PDF) lo da
// ahora la ruta común `POST /exportar-tabla`, que sirve a todos los módulos sin pedir Ventas.
@Controller('ventas/exportar-tabla')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class VentasExportarController {
  constructor(private readonly historial: VentasHistorialExportService) {}

  // Columna «Historial» del exportador: cambios de etapa, notas, llamadas y motivos de cierre de cada fila.
  @Post('historial')
  @Section('VENTAS', 'view')
  historiales(@Req() req: any, @Body() dto: HistorialExportarDto) {
    return this.historial.historiales(
      req.user.companyId,
      dto.filas.map((f) => ({
        fila: String(f.fila),
        leadId: Number(f.leadId) || null,
        oportunidadId: Number(f.oportunidadId) || null,
        clienteId: Number(f.clienteId) || null,
      })),
    );
  }

  // Alias antiguo de `POST /exportar-tabla`: lo siguen llamando las pantallas que aún no se
  // recargaron tras el despliegue. Solo da formato (no lee datos), así que pide sesión pero ya no VENTAS.
  @Post()
  exportar(@Body() dto: ExportarTablaDto, @Res() res: Response) {
    return enviarTablaExportada(res, dto);
  }
}
