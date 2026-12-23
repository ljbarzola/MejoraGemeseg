import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  ForbiddenException,
  Body,
  Param,
  ParseIntPipe,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { CustodiasService } from './custodias.service';
import { CustodiasPersonalService } from './custodias-personal.service';
import { PonerCedulaPersonaDto } from './dto/poner-cedula.dto';
import { CustodiasEnvioService } from './custodias-envio.service';
import { CustodiasConsolaService } from './custodias-consola.service';
import { EnviarGuiaDto } from './dto/custodias-config.dto';
import { CreateCustodiaDto } from './dto/create-custodia.dto';
import { UpdateEstadoDto } from './dto/update-estado.dto';
import { UpdateCustodiaDto } from './dto/update-custodia.dto';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section, SectionAny } from '../../common/decorators/section.decorator';

@Controller('custodias')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CustodiasController {
  constructor(
    private readonly custodiasService: CustodiasService,
    private readonly personalService: CustodiasPersonalService,
    private readonly envioService: CustodiasEnvioService,
    private readonly consolaService: CustodiasConsolaService,
  ) {}

  // «Nueva persona» ya no tiene camino propio aquí (2026-12-14): el formulario del viaje («¿No existe? Créalo aquí»), Guardias de
  // Operaciones, Guardias de Custodias y RRHH usan la MISMA ficha y el mismo servicio (POST /personal/padron).

  // Poner la cédula a quien aparece «Sin cédula» (selector del viaje y Guardias de Operaciones). Atajo: la ficha completa
  // se edita desde Guardias (Operaciones, Custodias y RRHH usan la misma).
  @Post('personal/cedula')
  @SectionAny(['CUSTODIAS', 'OPERACIONES'], 'write')
  ponerCedulaPersona(@Body() dto: PonerCedulaPersonaDto, @Req() req: any) {
    return this.personalService.ponerCedula(req.user.companyId, dto);
  }

  @Post()
  @Section('CUSTODIAS', 'write')
  create(@Body() dto: CreateCustodiaDto, @Req() req: any) {
    return this.custodiasService.create(
      dto,
      req.user.companyId,
      req.user.userId,
    );
  }

  @Get()
  @Section('CUSTODIAS', 'view')
  findAll(
    @Req() req: any,
    @Query('fechaInicio') fechaInicio?: string,
    @Query('fechaFin') fechaFin?: string,
    @Query('tipo') tipo?: string,
    @Query('estado') estado?: string,
  ) {
    return this.custodiasService.findAll(req.user.companyId, {
      fechaInicio,
      fechaFin,
      tipo,
      estado,
    });
  }

  @Get('available-custodios')
  @Section('CUSTODIAS', 'view')
  getAvailableCustodios(@Req() req: any) {
    return this.custodiasService.getAvailableCustodios(req.user.companyId);
  }

  @Get('dashboard')
  @Section('CUSTODIAS', 'view')
  getDashboard(@Req() req: any, @Query('mes') mes?: string) {
    return this.custodiasService.getDashboardStats(req.user.companyId, mes);
  }

  @Get(':id')
  @Section('CUSTODIAS', 'view')
  findOne(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    // Con la ruta, el cliente del Directorio y cuándo firma el cliente (2026-11-24).
    return this.custodiasService.detalle(id, req.user.companyId);
  }

  // Envío de la guía (PDF) al cliente por correo, con su historial.
  @Get(':id/envio')
  @Section('CUSTODIAS', 'view')
  sugerenciaEnvio(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.envioService.sugerencia(id, req.user.companyId);
  }

  @Get(':id/envios')
  @Section('CUSTODIAS', 'view')
  historialEnvios(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.envioService.historial(id, req.user.companyId);
  }

  // Correos para marcar con casilla en «Enviar al cliente» (cliente, contactos y usados antes).
  @Get(':id/destinatarios')
  @Section('CUSTODIAS', 'view')
  destinatariosEnvio(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.envioService.destinatarios(id, req.user.companyId);
  }

  @Post(':id/enviar')
  @Section('CUSTODIAS', 'write')
  enviar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: EnviarGuiaDto,
    @Req() req: any,
  ) {
    return this.envioService.enviar(id, req.user.companyId, req.user, dto);
  }

  // Reporte de trazabilidad (PDF): bitácora de trayecto, fotos y mapa de las marcaciones GPS.
  @Get(':id/trazabilidad.pdf')
  @Section('CUSTODIAS', 'view')
  async exportarTrazabilidad(
    @Param('id', ParseIntPipe) id: number,
    @Query('incluirNoRealizadas') incluirNoRealizadas: string | undefined,
    @Req() req: any,
    @Res() res: Response,
  ) {
    const { buffer, nombreArchivo } = await this.envioService.pdfDeTrazabilidad(
      id,
      req.user.companyId,
      incluirNoRealizadas === 'true',
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Length', buffer.length.toString());
    res.setHeader('Content-Disposition', `inline; filename="${nombreArchivo}"`);
    res.end(buffer);
  }

  @Get(':id/pdf')
  @Section('CUSTODIAS', 'view')
  async exportarPdf(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: any,
    @Res() res: Response,
  ) {
    try {
      const { viaje: custodia, buffer: pdfBuffer } =
        await this.envioService.pdfDeViaje(id, req.user.companyId);
      const filename = `orden_custodia_${custodia.numeroGuia.replace(/[^a-zA-Z0-9\-]/g, '_')}.pdf`;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Length', pdfBuffer.length.toString());
      res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
      res.end(pdfBuffer);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  }

  @Patch(':id')
  @Section('CUSTODIAS', 'write')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCustodiaDto,
    @Req() req: any,
  ) {
    return this.custodiasService.update(id, dto, req.user.companyId, req.user.userId);
  }

  // M-086: quien tiene «Escribir» marca cualquier estado; la consola (Ver + perfil «Consola») solo puede marcar la salida.
  @Patch(':id/estado')
  @Section('CUSTODIAS', 'view')
  async updateEstado(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateEstadoDto,
    @Req() req: any,
  ) {
    if (dto.estado === 'EN_CAMINO') await this.consolaService.exigirOperarConsola(req.user);
    else await this.permisosEscribir(req.user);
    const actualizada = await this.custodiasService.updateEstado(
      id,
      dto.estado,
      req.user.companyId,
      dto.fecha,
    );
    // Fase D: si la oficina marcó «Llegó», se envían solos los documentos al cliente (según la configuración de la
    // empresa). `alLlegar` nunca lanza ni retrasa el resultado más allá del envío.
    if (dto.estado === 'LLEGO') {
      await this.envioService.alLlegar(id, req.user.companyId);
    }
    return actualizada;
  }

  /** Exige «Escribir» en Custodias (lo que antes comprobaba @Section en esta ruta). */
  private async permisosEscribir(user: { userId: number; role: string; companyId: number | null }) {
    if (!(await this.consolaService.tieneEscritura(user))) {
      throw new ForbiddenException('No tienes permiso para modificar esto');
    }
  }

  // Anular un viaje con movimiento (2026-12-22): queda visible como «Anulado», con su motivo, y no cuenta para el cobro.
  @Get(':id/anulacion')
  @Section('CUSTODIAS', 'view')
  infoAnulacion(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.custodiasService.infoAnulacion(id, req.user.companyId);
  }

  @Post(':id/anular')
  @Section('CUSTODIAS', 'write')
  anular(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { motivo?: string },
    @Req() req: any,
  ) {
    return this.custodiasService.anular(id, req.user.companyId, req.user.userId, body?.motivo);
  }

  @Post(':id/reactivar')
  @Section('CUSTODIAS', 'write')
  reactivar(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.custodiasService.reactivar(id, req.user.companyId);
  }

  @Delete(':id')
  @Section('CUSTODIAS', 'write')
  remove(@Param('id', ParseIntPipe) id: number, @Query('confirmar') confirmar: string | undefined, @Req() req: any) {
    return this.custodiasService.remove(id, req.user.companyId, confirmar);
  }
}
