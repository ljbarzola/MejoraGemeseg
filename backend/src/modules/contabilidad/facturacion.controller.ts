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
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Response } from 'express';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { FacturacionService, type CobroDto, type FacturaDto } from './facturacion.service';
import { FacturaPdfService } from './factura-pdf.service';
import { FacturacionMesService } from './facturacion-mes.service';
import { FacturacionFase2Service } from './facturacion-fase2.service';
import { FacturacionFase3Service, type NotaCreditoDto, type RetencionDto } from './facturacion-fase3.service';
import { excelAnexo, excelCartera, excelEstadoCuenta, excelNotasCredito, excelRetenciones, excelVentas } from './reportes-excel.util';
import { EmisoresService } from './emisores.service';

/** Facturación propia (Fase 1, 2026-11-27): facturas internas, cobros y dashboard. Sección CONTABILIDAD. */
@Controller('contabilidad')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class FacturacionController {
  private readonly logger = new Logger(FacturacionController.name);

  constructor(
    private readonly service: FacturacionService,
    private readonly pdf: FacturaPdfService,
    private readonly fase2: FacturacionFase2Service,
    private readonly fase3: FacturacionFase3Service,
    private readonly mes: FacturacionMesService,
    private readonly emisores: EmisoresService,
  ) {}

  /** Lo marcado en el filtro «Empresas» (`?emisores=1,2`); sin nada = todas las de la cuenta. Solo ids de la cuenta de la sesión. */
  private ids(req: any, emisores?: string): Promise<number[]> {
    return this.emisores.resolver(this.empresa(req), emisores);
  }

  private empresa(req: any): number {
    if (!req.user.companyId) {
      throw new BadRequestException('Entra con un usuario de una empresa para ver Contabilidad.');
    }
    return req.user.companyId;
  }

  @Get('facturacion/dashboard')
  @Section('CONTABILIDAD', 'view')
  async dashboard(
    @Req() req: any, @Query('mes') mes?: string, @Query('desde') desde?: string, @Query('hasta') hasta?: string,
    @Query('sector') sector?: string, @Query('tipoNegocio') tipoNegocio?: string, @Query('origen') origen?: string, @Query('clienteId') clienteId?: string,
    @Query('emisores') emisores?: string,
  ) {
    const id = Number(clienteId);
    return this.service.dashboard(this.empresa(req), mes, desde, hasta, {
      sector: sector || undefined, tipoNegocio: tipoNegocio || undefined, origen: origen || undefined, clienteId: Number.isInteger(id) && id > 0 ? id : undefined,
    }, await this.ids(req, emisores));
  }

  // Las rutas fijas van antes que `facturas/:id`.
  @Get('facturas/por-facturar')
  @Section('CONTABILIDAD', 'view')
  async porFacturar(@Req() req: any, @Query('emisores') emisores?: string) {
    return this.service.porFacturar(this.empresa(req), await this.ids(req, emisores));
  }

  // Datos del cliente del Directorio (RUC, razón social, público/privado, tipo de negocio…). Son LOS MISMOS datos que
  // edita Ventas: Contabilidad los completa y se ven en los dos lados. Se gobiernan con la sección CONTABILIDAD.
  // M8 y M9 (auditoría 2026-12-07): con permiso de CONTABILIDAD (no el de Ventas), y solo con los campos fiscales.
  @Get('clientes')
  @Section('CONTABILIDAD', 'view')
  buscarClientes(@Req() req: any, @Query('q') q?: string) {
    return this.service.buscarClientes(this.empresa(req), q);
  }

  @Get('clientes/lista')
  @Section('CONTABILIDAD', 'view')
  async listaClientes(@Req() req: any, @Query('emisores') emisores?: string) {
    return this.service.listarClientes(this.empresa(req), await this.ids(req, emisores));
  }

  @Get('clientes/campos')
  @Section('CONTABILIDAD', 'view')
  camposClientes(@Req() req: any) {
    return this.service.camposFiscales(this.empresa(req));
  }

  @Get('clientes/:id')
  @Section('CONTABILIDAD', 'view')
  cliente(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.getClienteFiscal(this.empresa(req), id);
  }

  @Patch('clientes/:id')
  @Section('CONTABILIDAD', 'write')
  actualizarCliente(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: Record<string, unknown>) {
    return this.service.actualizarClienteFiscal(this.empresa(req), id, dto ?? {});
  }

  // Fase 2: contratos del mes, viajes de custodia y correo.
  @Get('facturas/contratos')
  @Section('CONTABILIDAD', 'view')
  async contratos(@Req() req: any, @Query('mes') mes?: string, @Query('emisores') emisores?: string) {
    return this.fase2.contratosDelMes(this.empresa(req), mes, await this.ids(req, emisores));
  }

  @Post('facturas/contratos/generar')
  @Section('CONTABILIDAD', 'write')
  generarContratos(@Req() req: any, @Body() body: { mes?: string; agreementIds?: number[]; emisorId?: number }) {
    return this.fase2.generarDeContratos(this.empresa(req), req.user.userId, body?.mes ?? '', body?.agreementIds ?? [], body?.emisorId);
  }

  // «Facturar el mes» (2026-12-09): vista previa por cliente y creación de los borradores.
  @Get('facturas/mes/propuesta')
  @Section('CONTABILIDAD', 'view')
  async propuestaMes(@Req() req: any, @Query('mes') mes?: string, @Query('emisores') emisores?: string) {
    return this.mes.propuesta(this.empresa(req), mes ?? '', await this.ids(req, emisores));
  }

  @Post('facturas/mes/generar')
  @Section('CONTABILIDAD', 'write')
  generarMes(@Req() req: any, @Body() body: { mes?: string; clientes?: { salesClientId?: number; emisorId?: number; contratos?: { agreementId?: number; valor?: number }[] }[] }) {
    return this.mes.generar(this.empresa(req), req.user.userId, body?.mes ?? '', body?.clientes ?? []);
  }

  @Get('facturas/viajes')
  @Section('CONTABILIDAD', 'view')
  async viajes(@Req() req: any, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('cliente') cliente?: string, @Query('emisores') emisores?: string) {
    return this.fase2.viajesPorFacturar(this.empresa(req), desde, hasta, cliente, await this.ids(req, emisores));
  }

  @Post('facturas/viajes')
  @Section('CONTABILIDAD', 'write')
  facturarViajes(@Req() req: any, @Body() body: { cliente?: string; custodiaIds?: number[]; precios?: Record<string, number>; emisorId?: number }) {
    return this.fase2.facturarViajes(this.empresa(req), req.user.userId, body ?? {});
  }

  // ───────── Fase 3: notas de crédito, retenciones recibidas, reportes y anexo ─────────
  @Get('notas-credito')
  @Section('CONTABILIDAD', 'view')
  async notasCredito(@Req() req: any, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('emisores') emisores?: string) {
    return this.fase3.listarNotasCredito(this.empresa(req), desde, hasta, await this.ids(req, emisores));
  }

  @Post('facturas/:id/notas-credito')
  @Section('CONTABILIDAD', 'write')
  crearNotaCredito(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: NotaCreditoDto) {
    return this.fase3.crearNotaCredito(this.empresa(req), req.user.userId, id, dto ?? {});
  }

  @Get('notas-credito/:id/pdf')
  @Section('CONTABILIDAD', 'view')
  async notaCreditoPdf(@Req() req: any, @Res() res: Response, @Param('id', ParseIntPipe) id: number) {
    try {
      const { nota, factura, empresa } = await this.fase3.notaCreditoParaPdf(this.empresa(req), id);
      const buffer = await this.pdf.generar(
        {
          ...nota, estado: 'EMITIDA', fechaEmision: nota.fecha, fechaVencimiento: null, observaciones: '',
          clienteNombre: factura.clienteNombre, clienteTipoId: factura.clienteTipoId, clienteIdentificacion: factura.clienteIdentificacion,
          clienteDireccion: factura.clienteDireccion, clienteEmail: factura.clienteEmail, clienteTelefono: factura.clienteTelefono,
        },
        empresa,
        { titulo: 'NOTA DE CRÉDITO', numero: nota.numero, estado: 'EMITIDA', modifica: factura.numero ?? '', motivo: nota.motivo },
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Length', buffer.length.toString());
      res.setHeader('Content-Disposition', `attachment; filename="NotaCredito-${nota.numero}.pdf"`);
      res.end(buffer);
    } catch (err: any) {
      this.logger.error(`No se pudo generar el PDF de la nota de crédito ${id}: ${err?.message}`);
      const conocido = typeof err?.status === 'number' && err.status < 500;
      const msg = conocido ? err.message : 'No se pudo generar el PDF. Inténtalo de nuevo.';
      res.status(err?.status === 404 ? 404 : 400).json({ error: msg, message: msg });
    }
  }

  @Post('facturas/:id/viajes/:custodiaId/quitar')
  @Section('CONTABILIDAD', 'write')
  quitarViaje(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Param('custodiaId', ParseIntPipe) custodiaId: number) {
    return this.service.quitarViaje(this.empresa(req), id, custodiaId);
  }

  @Get('facturas/:id/bases-retencion')
  @Section('CONTABILIDAD', 'view')
  basesRetencion(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.fase3.basesRetencion(this.empresa(req), id);
  }

  @Post('facturas/:id/retenciones')
  @Section('CONTABILIDAD', 'write')
  registrarRetencion(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: RetencionDto) {
    return this.fase3.registrarRetencion(this.empresa(req), req.user.userId, id, dto ?? {});
  }

  @Get('retenciones')
  @Section('CONTABILIDAD', 'view')
  async retenciones(@Req() req: any, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('emisores') emisores?: string) {
    return this.fase3.listarRetenciones(this.empresa(req), desde, hasta, await this.ids(req, emisores));
  }

  @Get('reportes/ventas')
  @Section('CONTABILIDAD', 'view')
  async reporteVentas(@Req() req: any, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('emisores') emisores?: string) {
    return this.fase3.reporteVentas(this.empresa(req), desde, hasta, await this.ids(req, emisores));
  }

  @Get('reportes/cartera')
  @Section('CONTABILIDAD', 'view')
  async reporteCartera(@Req() req: any, @Query('emisores') emisores?: string) {
    return this.fase3.reporteCartera(this.empresa(req), await this.ids(req, emisores));
  }

  @Get('reportes/clientes')
  @Section('CONTABILIDAD', 'view')
  async reporteClientes(@Req() req: any, @Query('emisores') emisores?: string) {
    return this.fase3.clientesConFacturas(this.empresa(req), await this.ids(req, emisores));
  }

  @Get('reportes/estado-cuenta')
  @Section('CONTABILIDAD', 'view')
  async estadoCuenta(@Req() req: any, @Query('cliente') cliente?: string, @Query('identificacion') identificacion?: string, @Query('emisores') emisores?: string) {
    return this.fase3.estadoCuenta(this.empresa(req), cliente ?? '', identificacion, await this.ids(req, emisores));
  }

  @Get('reportes/anexo')
  @Section('CONTABILIDAD', 'view')
  async anexo(@Req() req: any, @Query('mes') mes?: string, @Query('emisores') emisores?: string) {
    return this.fase3.anexoMensual(this.empresa(req), mes, await this.ids(req, emisores));
  }

  /** Excel de un reporte: ventas, cartera, estado-cuenta, notas-credito, retenciones o anexo (mismos filtros que la pantalla). */
  @Get('reportes/:tipo/excel')
  @Section('CONTABILIDAD', 'view')
  async reporteExcel(
    @Req() req: any, @Res() res: Response, @Param('tipo') tipo: string, @Query('desde') desde?: string, @Query('hasta') hasta?: string,
    @Query('mes') mes?: string, @Query('cliente') cliente?: string, @Query('identificacion') identificacion?: string, @Query('emisores') emisores?: string,
  ) {
    try {
      const empresa = this.empresa(req);
      // El Excel respeta el filtro de empresas de la pantalla y lo dice dentro del archivo.
      const ids = await this.emisores.resolver(empresa, emisores);
      const nombres = await this.fase3.nombresEmpresas(empresa, ids);
      let buffer: Buffer;
      if (tipo === 'ventas') buffer = await excelVentas(await this.fase3.reporteVentas(empresa, desde, hasta, ids));
      else if (tipo === 'cartera') buffer = await excelCartera(await this.fase3.reporteCartera(empresa, ids));
      else if (tipo === 'estado-cuenta') buffer = await excelEstadoCuenta(await this.fase3.estadoCuenta(empresa, cliente ?? '', identificacion, ids));
      else if (tipo === 'notas-credito') buffer = await excelNotasCredito((await this.fase3.listarNotasCredito(empresa, desde, hasta, ids)) as any[], nombres);
      else if (tipo === 'retenciones') buffer = await excelRetenciones((await this.fase3.listarRetenciones(empresa, desde, hasta, ids)) as any[], nombres);
      else if (tipo === 'anexo') buffer = await excelAnexo(await this.fase3.anexoMensual(empresa, mes, ids));
      else throw new BadRequestException('Ese reporte no existe.');
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Length', buffer.length.toString());
      res.setHeader('Content-Disposition', `attachment; filename="reporte-${tipo}.xlsx"`);
      res.end(buffer);
    } catch (err: any) {
      this.logger.error(`No se pudo generar el Excel «${tipo}»: ${err?.message}`);
      const conocido = typeof err?.status === 'number' && err.status < 500;
      const msg = conocido ? err.message : 'No se pudo generar el archivo. Inténtalo de nuevo.';
      res.status(400).json({ error: msg, message: msg });
    }
  }

  @Get('facturas/:id/envios')
  @Section('CONTABILIDAD', 'view')
  envios(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.fase2.envios(this.empresa(req), id);
  }

  @Post('facturas/:id/enviar')
  @Section('CONTABILIDAD', 'write')
  enviar(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { destinatario?: string }) {
    return this.fase2.enviar(this.empresa(req), req.user.userId, id, body?.destinatario);
  }

  /** 2026-12-22: emitir y enviar varias facturas del mes de una vez (ruta propia: no choca con facturas/:id). */
  @Post('facturas-lote/emitir')
  @Section('CONTABILIDAD', 'write')
  emitirLote(@Req() req: any, @Body() body: { ids?: number[] }) {
    return this.fase2.emitirLote(this.empresa(req), req.user.userId, body?.ids);
  }

  @Post('facturas-lote/enviar')
  @Section('CONTABILIDAD', 'write')
  enviarLote(@Req() req: any, @Body() body: { ids?: number[]; reenviar?: boolean }) {
    return this.fase2.enviarLote(this.empresa(req), req.user.userId, body?.ids, !!body?.reenviar);
  }

  @Post('facturas/desde-oportunidad/:opportunityId')
  @Section('CONTABILIDAD', 'write')
  desdeOportunidad(@Req() req: any, @Param('opportunityId', ParseIntPipe) opportunityId: number, @Body() body?: { emisorId?: number }) {
    return this.service.crearBorradorDesdeOportunidad(this.empresa(req), opportunityId, req.user.userId, body?.emisorId);
  }

  @Get('facturas')
  @Section('CONTABILIDAD', 'view')
  async listar(
    @Req() req: any,
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
    @Query('estado') estado?: string,
    @Query('emisores') emisores?: string,
  ) {
    return this.service.listar(this.empresa(req), desde, hasta, estado, await this.ids(req, emisores));
  }

  @Post('facturas')
  @Section('CONTABILIDAD', 'write')
  crear(@Req() req: any, @Body() dto: FacturaDto) {
    return this.service.crear(this.empresa(req), req.user.userId, dto);
  }

  @Get('facturas/:id')
  @Section('CONTABILIDAD', 'view')
  detalle(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.detalle(this.empresa(req), id);
  }

  @Patch('facturas/:id')
  @Section('CONTABILIDAD', 'write')
  actualizar(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: FacturaDto) {
    return this.service.actualizar(this.empresa(req), id, dto);
  }

  @Delete('facturas/:id')
  @Section('CONTABILIDAD', 'write')
  eliminar(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.eliminar(this.empresa(req), id);
  }

  @Post('facturas/:id/emitir')
  @Section('CONTABILIDAD', 'write')
  emitir(@Req() req: any, @Param('id', ParseIntPipe) id: number) {
    return this.service.emitir(this.empresa(req), req.user.userId, id);
  }

  @Post('facturas/:id/anular')
  @Section('CONTABILIDAD', 'write')
  anular(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() body: { motivo?: string }) {
    return this.service.anular(this.empresa(req), id, body?.motivo);
  }

  @Get('facturas/:id/pdf')
  @Section('CONTABILIDAD', 'view')
  async facturaPdf(@Req() req: any, @Res() res: Response, @Param('id', ParseIntPipe) id: number) {
    try {
      const { factura, empresa } = await this.service.datosParaPdf(this.empresa(req), id);
      const buffer = await this.pdf.generar(factura, empresa);
      const nombre = `Factura-${factura.numero ?? 'borrador'}.pdf`;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Length', buffer.length.toString());
      res.setHeader('Content-Disposition', `attachment; filename="${nombre}"`);
      res.end(buffer);
    } catch (err: any) {
      this.logger.error(`No se pudo generar el PDF de la factura ${id}: ${err?.message}`);
      const conocido = typeof err?.status === 'number' && err.status < 500;
      const msg = conocido ? err.message : 'No se pudo generar el PDF. Inténtalo de nuevo.';
      res.status(err?.status === 404 ? 404 : 400).json({ error: msg, message: msg });
    }
  }

  @Post('facturas/:id/cobros')
  @Section('CONTABILIDAD', 'write')
  registrarCobro(@Req() req: any, @Param('id', ParseIntPipe) id: number, @Body() dto: CobroDto) {
    return this.service.registrarCobro(this.empresa(req), req.user.userId, id, dto);
  }

  @Delete('cobros/:cobroId')
  @Section('CONTABILIDAD', 'write')
  eliminarCobro(@Req() req: any, @Param('cobroId', ParseIntPipe) cobroId: number) {
    return this.service.eliminarCobro(this.empresa(req), cobroId);
  }

  @Get('cobros')
  @Section('CONTABILIDAD', 'view')
  async cobros(@Req() req: any, @Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('emisores') emisores?: string) {
    return this.service.listarCobros(this.empresa(req), desde, hasta, await this.ids(req, emisores));
  }
}
