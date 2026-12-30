import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Logger,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { ContabilidadService, type AjusteDto, type CrearTarifaDto, type RegistrarPagosDto } from './contabilidad.service';
import { generarExcelNomina } from './nomina-excel.util';
import { NominaPdfService, type MarcaPdf } from './nomina-pdf.service';
import { EmisoresService } from './emisores.service';

/** Contabilidad (2026-11-16): tarifas, nómina y ganancias de las custodias. Sección CONTABILIDAD. */
@Controller('contabilidad')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class ContabilidadController {
  private readonly logger = new Logger(ContabilidadController.name);

  constructor(
    private readonly service: ContabilidadService,
    private readonly pdf: NominaPdfService,
    private readonly emisores: EmisoresService,
  ) {}

  /** Clave de la persona de un rol de pago: su cédula o, si no tiene, su nombre (mismo criterio que pagos, matriz y dashboard). */
  private clave(cedula?: string, persona?: string): string {
    return (cedula ?? '').trim() || (persona ?? '').trim().toLowerCase();
  }

  /**
   * Quién firma los PDF de pago: con una sola empresa en el filtro, su nombre, RUC y logo (si lo tiene); con varias,
   * el logo de Gemeseg. Si algo falla, el PDF sale igual con el logo de Gemeseg.
   */
  private async marcaPdf(companyId: number, ids: number[]): Promise<MarcaPdf | undefined> {
    if (ids.length !== 1) return undefined;
    try {
      const e = await this.emisores.fila(companyId, ids[0]);
      const logo = e.logoKey ? await this.emisores.leerLogo(companyId, e.id).catch(() => null) : null;
      return { nombre: e.nombre || e.razonSocial, ruc: e.ruc || null, logo: logo?.buffer ?? null };
    } catch (err: any) {
      this.logger.warn(`No se pudo leer la empresa emisora para el PDF: ${err?.message}`);
      return undefined;
    }
  }

  private empresa(req: any): number {
    if (!req.user.companyId) {
      throw new BadRequestException('Entra con un usuario de una empresa para ver Contabilidad.');
    }
    return req.user.companyId;
  }

  @Get('dashboard')
  @Section('CONTABILIDAD', 'view')
  async dashboard(
    @Req() req: any, @Query('mes') mes?: string, @Query('desde') desde?: string, @Query('hasta') hasta?: string,
    @Query('tipo') tipo?: string, @Query('cliente') cliente?: string, @Query('sector') sector?: string, @Query('tipoNegocio') tipoNegocio?: string,
    @Query('emisores') emisores?: string,
  ) {
    const companyId = this.empresa(req);
    const ids = await this.emisores.resolver(companyId, emisores);
    return this.service.getDashboard(companyId, mes, desde, hasta, {
      tipo: tipo || undefined, cliente: cliente || undefined, sector: sector || undefined, tipoNegocio: tipoNegocio || undefined,
    }, ids);
  }

  @Get('tarifas')
  @Section('CONTABILIDAD', 'view')
  tarifas(@Req() req: any) {
    return this.service.getTarifas(this.empresa(req));
  }

  @Post('tarifas')
  @Section('CONTABILIDAD', 'write')
  crearTarifa(@Req() req: any, @Body() dto: CrearTarifaDto) {
    return this.service.crearTarifa(this.empresa(req), req.user.userId, dto);
  }

  @Patch('tarifas/:id')
  @Section('CONTABILIDAD', 'write')
  actualizarTarifa(
    @Req() req: any,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: Partial<CrearTarifaDto>,
  ) {
    return this.service.actualizarTarifa(this.empresa(req), id, dto);
  }

  @Delete('tarifas/:id')
  @Section('CONTABILIDAD', 'write')
  eliminarTarifa(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.eliminarTarifa(this.empresa(req), id);
  }

  // Extras y descuentos de la liquidación (2026-11-16).
  @Get('ajustes')
  @Section('CONTABILIDAD', 'view')
  async ajustes(@Req() req: any, @Query('emisores') emisores?: string) {
    const companyId = this.empresa(req);
    return this.service.getAjustes(companyId, await this.emisores.resolver(companyId, emisores));
  }

  @Post('ajustes')
  @Section('CONTABILIDAD', 'write')
  crearAjuste(@Req() req: any, @Body() dto: AjusteDto) {
    return this.service.crearAjuste(this.empresa(req), req.user.userId, dto);
  }

  @Patch('ajustes/:id')
  @Section('CONTABILIDAD', 'write')
  actualizarAjuste(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: AjusteDto) {
    return this.service.actualizarAjuste(this.empresa(req), id, dto);
  }

  @Delete('ajustes/:id')
  @Section('CONTABILIDAD', 'write')
  eliminarAjuste(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.eliminarAjuste(this.empresa(req), id);
  }

  // Listado de pagos (una fila por persona y viaje); la pantalla filtra por columna.
  @Get('pagos')
  @Section('CONTABILIDAD', 'view')
  async pagos(@Req() req: any, @Query('emisores') emisores?: string) {
    const companyId = this.empresa(req);
    return this.service.getPagos(companyId, await this.emisores.resolver(companyId, emisores));
  }

  // Registro de pagos: marcar como pagado (con fecha y referencia), corregirlo y deshacerlo.
  @Post('pagos/registrar')
  @Section('CONTABILIDAD', 'write')
  registrarPagos(@Req() req: any, @Body() dto: RegistrarPagosDto) {
    return this.service.registrarPagos(this.empresa(req), req.user.userId, dto);
  }

  @Patch('pagos/registrados/:id')
  @Section('CONTABILIDAD', 'write')
  editarPagoRegistrado(
    @Req() req: any,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: { fecha?: string; referencia?: string },
  ) {
    return this.service.editarPagoRegistrado(this.empresa(req), id, dto);
  }

  @Post('pagos/deshacer')
  @Section('CONTABILIDAD', 'write')
  deshacerPagos(@Req() req: any, @Body() dto: { ids: number[] }) {
    return this.service.deshacerPagos(this.empresa(req), dto?.ids);
  }

  /** Qué contenido se pide (`resumen`, `persona`, `detalle` o `cronologica`); sin él, el comportamiento de antes. */
  private documento(valor?: string): 'resumen' | 'persona' | 'detalle' | 'cronologica' {
    return valor === 'resumen' || valor === 'persona' || valor === 'detalle' || valor === 'cronologica'
      ? valor
      : 'resumen';
  }

  // La misma nómina del PDF, en Excel: la primera hoja es lo que se pidió, con las mismas columnas que el PDF.
  @Get('nomina/excel')
  @Section('CONTABILIDAD', 'view')
  async nominaExcel(
    @Req() req: any,
    @Res() res: Response,
    @Query('fechaInicio') fechaInicio: string,
    @Query('fechaFin') fechaFin: string,
    @Query('cedula') cedula?: string,
    @Query('documento') documento?: string,
    @Query('persona') persona?: string,
    @Query('emisores') emisores?: string,
  ) {
    try {
      const companyId = this.empresa(req);
      const nomina = await this.service.getNomina(companyId, fechaInicio, fechaFin, await this.emisores.resolver(companyId, emisores));
      const clave = this.clave(cedula, persona);
      const emp = clave ? nomina.empleados_detalle?.find((e: any) => e.clave === clave) : undefined;
      if (clave && !emp) {
        throw new BadRequestException('Esa persona no tiene pagos en el período elegido.');
      }
      const doc = this.documento(documento);
      const buffer = await generarExcelNomina(nomina, { documento: doc, clave: clave || undefined });
      const quien = emp ? `rol_pago_${(emp.nombre || 'persona').replace(/[^\w]+/g, '_')}` : doc === 'detalle' ? 'detalle_viajes' : doc === 'cronologica' ? 'matriz_cronologica' : 'nomina';
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Length', buffer.length.toString());
      res.setHeader('Content-Disposition', `attachment; filename="${quien}_${fechaInicio}_${fechaFin}.xlsx"`);
      res.end(buffer);
    } catch (err: any) {
      this.logger.error(`No se pudo generar el Excel de nómina: ${err?.message}`);
      const msg = err instanceof BadRequestException ? err.message : 'No se pudo generar el Excel. Inténtalo de nuevo.';
      res.status(400).json({ error: msg, message: msg });
    }
  }

  @Get('nomina/pdf')
  @Section('CONTABILIDAD', 'view')
  async nominaPdf(
    @Req() req: any,
    @Res() res: Response,
    @Query('fechaInicio') fechaInicio: string,
    @Query('fechaFin') fechaFin: string,
    @Query('cedula') cedula?: string,
    @Query('todos') todos?: string,
    @Query('documento') documento?: string,
    @Query('persona') persona?: string,
    @Query('emisores') emisores?: string,
  ) {
    try {
      const companyId = this.empresa(req);
      const ids = await this.emisores.resolver(companyId, emisores);
      const nomina = await this.service.getNomina(companyId, fechaInicio, fechaFin, ids);
      const marca = await this.marcaPdf(companyId, ids);
      let buffer: Buffer;
      let nombre: string;
      const doc = this.documento(documento);
      const clave = this.clave(cedula, persona);
      if (!clave && doc === 'resumen' && documento) {
        buffer = await this.pdf.generarPdfResumen(nomina, marca);
        nombre = `matriz_personal_${fechaInicio}_${fechaFin}.pdf`;
      } else if (!clave && doc === 'detalle') {
        buffer = await this.pdf.generarPdfDetalle(nomina, marca);
        nombre = `detalle_viajes_${fechaInicio}_${fechaFin}.pdf`;
      } else if (clave) {
        buffer = await this.pdf.generarPdfIndividual(nomina, clave, marca);
        const emp = nomina.empleados_detalle?.find((e: any) => e.clave === clave);
        const slug = (emp?.nombre || 'empleado').replace(/[^\w]+/g, '_');
        nombre = `rol_pago_${slug}_${fechaInicio}_${fechaFin}.pdf`;
      } else if (todos === 'true') {
        buffer = await this.pdf.generarPdfTodosTrabajadores(nomina, marca);
        nombre = `nomina_todos_${fechaInicio}_${fechaFin}.pdf`;
      } else {
        buffer = await this.pdf.generarPdfNomina(nomina, marca);
        nombre = `nomina_gemeseg_${fechaInicio}_${fechaFin}.pdf`;
      }
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Length', buffer.length.toString());
      res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
      res.end(buffer);
    } catch (err: any) {
      // Los avisos pensados para la persona (BadRequest) se muestran; el resto, no.
      this.logger.error(`No se pudo generar el PDF de nómina: ${err?.message}`);
      const msg =
        err instanceof BadRequestException || err?.message?.startsWith('No hay datos') ||
        err?.message?.startsWith('Empleado no encontrado')
          ? err.message
          : 'No se pudo generar el PDF. Inténtalo de nuevo.';
      res.status(400).json({ error: msg, message: msg });
    }
  }
}
