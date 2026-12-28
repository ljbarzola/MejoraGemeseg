import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { NoSectionCheck, Section, SectionAny } from '../../common/decorators/section.decorator';
import { PrismaService } from '../../prisma/prisma.service';
import { ActorInventario, InventarioService } from './inventario.service';
import { InventarioImportService } from './inventario-import.service';
import { DotacionService } from './inventario-dotacion.service';
import { PermissionsService } from '../permissions/permissions.service';
import {
  ActualizarArmaDto,
  ActualizarArticuloDto,
  AsignarArmaDto,
  ConfigInventarioDto,
  CrearArmaDto,
  DevolverArmaDto,
  CrearArticuloDto,
  CrearMovimientoDto,
  InspeccionArmaDto,
  ListarArmasQueryDto,
  ListarMovimientosQueryDto,
  MantenimientoArmaDto,
  MotivoArmaDto,
  ReactivarArmaDto,
  EnviarAPuestoDto,
  InspeccionLoteDto,
  MoverArmaDto,
  RetirarDePuestoDto,
  TenenciasQueryDto,
  AgregarDotacionDto,
  EditarDotacionDto,
  ArmaDeFilaDto,
  ArmaNuevaDeFilaDto,
  DeshacerAsignacionDto,
  DeshacerDevolucionDto,
  CorregirArmaDeFilaDto
} from './dto/inventario.dto';

const SECCION = 'OPERACIONES';
const MAX_BYTES_EXCEL = 5 * 1024 * 1024;

interface AuthedRequest {
  user: { userId: number; email: string; role: string; companyId: number };
}

/**
 * Inventario de Operaciones: uniformes, implementos, municiones (con kardex) y armas (por serie).
 * Ver = mirar existencias, movimientos y armas; escribir = registrar movimientos y armas.
 */
@Controller('operaciones/inventario')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class InventarioController {
  constructor(
    private readonly service: InventarioService,
    private readonly importador: InventarioImportService,
    private readonly prisma: PrismaService,
    private readonly dotacion: DotacionService,
    private readonly permisos: PermissionsService,
  ) {}

  private async actor(req: AuthedRequest): Promise<ActorInventario> {
    const u = await this.prisma.user.findUnique({
      where: { id: req.user.userId },
      select: { fullName: true },
    });
    return { userId: req.user.userId, companyId: req.user.companyId, nombre: u?.fullName ?? req.user.email };
  }

  /**
   * Carga desde el Excel de inventario de Operaciones (TEMPORAL, 2026-11-19). Sin `confirmar=true` solo
   * muestra qué se cargaría; con él escribe. Ver inventario-import.util.ts.
   */
  @Post('importar-excel')
  @Section(SECCION, 'write')
  @UseInterceptors(FileInterceptor('archivo', { storage: memoryStorage(), limits: { fileSize: MAX_BYTES_EXCEL } }))
  async importarExcel(
    @Req() req: AuthedRequest,
    @UploadedFile() archivo: { buffer: Buffer; originalname: string } | undefined,
    @Query('confirmar') confirmar?: string,
  ) {
    if (!archivo?.buffer?.length) throw new BadRequestException('Elige el archivo de Excel del inventario.');
    if (!/\.xlsx$/i.test(archivo.originalname ?? '')) {
      throw new BadRequestException('El archivo debe ser un Excel en formato .xlsx.');
    }
    return this.importador.importar(await this.actor(req), archivo.buffer, confirmar === 'true');
  }

  @Get('resumen')
  @Section(SECCION, 'view')
  resumen(@Req() req: AuthedRequest) {
    return this.service.resumen(req.user.companyId);
  }

  // ── Artículos ──
  @Get('articulos')
  @Section(SECCION, 'view')
  articulos(@Req() req: AuthedRequest) {
    return this.service.listarArticulos(req.user.companyId);
  }

  @Post('articulos')
  @Section(SECCION, 'write')
  crearArticulo(@Req() req: AuthedRequest, @Body() dto: CrearArticuloDto) {
    return this.service.crearArticulo(req.user.companyId, dto);
  }

  @Patch('articulos/:id')
  @Section(SECCION, 'write')
  actualizarArticulo(
    @Req() req: AuthedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarArticuloDto,
  ) {
    return this.service.actualizarArticulo(req.user.companyId, id, dto);
  }

  // ── Movimientos ──
  @Get('movimientos')
  @Section(SECCION, 'view')
  movimientos(@Req() req: AuthedRequest, @Query() q: ListarMovimientosQueryDto) {
    return this.service.listarMovimientos(req.user.companyId, q);
  }

  @Post('movimientos')
  @Section(SECCION, 'write')
  async registrarMovimiento(@Req() req: AuthedRequest, @Body() dto: CrearMovimientoDto) {
    return this.service.registrarMovimiento(await this.actor(req), dto);
  }

  /** Lotes con caducidad (chalecos…) y plan de reposición: vencidas, por vencer en 30 y 90 días. */
  @Get('caducidad')
  @Section(SECCION, 'view')
  caducidad(@Req() req: AuthedRequest) {
    return this.service.caducidad(req.user.companyId);
  }

  /** Lotes de un artículo que caduca, con lo que hay en el rastrillo de cada uno (para elegir de cuál se entrega). */
  @Get('articulos/:id/lotes')
  @Section(SECCION, 'view')
  lotesDisponibles(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.service.lotesDisponibles(req.user.companyId, id);
  }

  @Get('tenencias')
  @Section(SECCION, 'view')
  tenencias(@Req() req: AuthedRequest, @Query() q: TenenciasQueryDto) {
    return this.service.tenencias(req.user.companyId, q.articuloId);
  }

  /** Todos los contratos con sus totales de armas y equipo (pestaña «Por contrato» de Inventario). */
  @Get('por-contratos')
  @Section(SECCION, 'view')
  porContratos(@Req() req: AuthedRequest) {
    return this.service.inventarioPorContratos(req.user.companyId);
  }

  /** Armas y equipo de cada puesto de un contrato (pestaña «Armas y equipo» del contrato en Operaciones). */
  @Get('por-contrato/:contratoId')
  @Section(SECCION, 'view')
  porContrato(@Req() req: AuthedRequest, @Param('contratoId', ParseIntPipe) contratoId: number) {
    return this.service.inventarioPorContrato(req.user.companyId, contratoId);
  }

  // ── Puestos: lo que tiene cada uno, enviarle armas y material, retirarle todo ──
  /** También lo ve Contratación Pública (solo lectura): cada módulo manda con su propio permiso (cabecera X-Modulo). */
  @Get('puestos')
  @SectionAny([SECCION, 'CONTRATACION_PUBLICA'], 'view')
  puestos(@Req() req: AuthedRequest) {
    return this.service.inventarioPorPuestos(req.user.companyId);
  }

  /** Armas entregadas que no están en un puesto de la aplicación, con su observación (vista de Contratación Pública y de Operaciones). */
  @Get('sin-puesto')
  @SectionAny([SECCION, 'CONTRATACION_PUBLICA'], 'view')
  armasSinPuesto(@Req() req: AuthedRequest) {
    return this.service.armasSinPuesto(req.user.companyId);
  }

  /** Armas por tipo y por contrato (pestaña Inventario del Dashboard de Contratación Pública). Mismos filtros que el Dashboard. */
  @Get('por-contrato-cp')
  @SectionAny([SECCION, 'CONTRATACION_PUBLICA'], 'view')
  armasPorContratoCP(@Req() req: AuthedRequest, @Query('tipo') tipo?: string, @Query('region') region?: string) {
    return this.dotacion.armasPorContratoCP(req.user.companyId, {
      tipo: tipo === 'PUBLICA' || tipo === 'PRIVADA' ? tipo : undefined,
      region: ['COSTA', 'SIERRA', 'AMAZONIA', 'INSULAR', 'SIN_REGION'].includes(region ?? '') ? region : undefined,
    });
  }

  // ── Dotación del contrato: un solo listado que ven y completan Contratación Pública y Operaciones ──
  /** Para escribir basta el permiso de UNO de los dos módulos (aquí no decide desde dónde se trabaja). */
  private async actorDotacion(req: AuthedRequest): Promise<ActorInventario> {
    const puede =
      (await this.permisos.hasSectionAccess(req.user, 'CONTRATACION_PUBLICA', 'write')) ||
      (await this.permisos.hasSectionAccess(req.user, SECCION, 'write'));
    if (!puede) throw new ForbiddenException('No tienes permiso para modificar esto');
    return this.actor(req);
  }

  @Get('dotacion')
  @SectionAny([SECCION, 'CONTRATACION_PUBLICA'], 'view')
  dotacionDeContrato(@Req() req: AuthedRequest, @Query('contratoId', ParseIntPipe) contratoId: number) {
    return this.dotacion.deContrato(req.user.companyId, contratoId);
  }

  @Post('dotacion')
  @NoSectionCheck()
  async agregarDotacion(@Req() req: AuthedRequest, @Body() dto: AgregarDotacionDto) {
    return this.dotacion.agregar(await this.actorDotacion(req), dto);
  }

  @Patch('dotacion/:id')
  @NoSectionCheck()
  async editarDotacion(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() dto: EditarDotacionDto) {
    return this.dotacion.editar(await this.actorDotacion(req), id, dto);
  }

  /** Quitar una fila sin nada asignado: CP u Operaciones. Con arma asignada, solo Operaciones (el servicio responde 403 a CP). */
  @Delete('dotacion/:id')
  @NoSectionCheck()
  async quitarFilaDotacion(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    const actor = await this.actorDotacion(req);
    return this.dotacion.quitarFila(actor, id, await this.permisos.hasSectionAccess(req.user, SECCION, 'write'));
  }

  /** Corregir marca, modelo, calibre o caducidad del arma asignada a la fila (CP u Operaciones; queda en el historial del arma). */
  @Patch('dotacion/:id/arma')
  @NoSectionCheck()
  async corregirArmaDotacion(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() dto: CorregirArmaDeFilaDto) {
    return this.dotacion.corregirArma(await this.actorDotacion(req), id, dto);
  }

  @Post('dotacion/:id/arma')
  @NoSectionCheck()
  async elegirArmaDotacion(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() dto: ArmaDeFilaDto) {
    return this.dotacion.elegirArma(await this.actorDotacion(req), id, dto);
  }

  @Post('dotacion/:id/arma-nueva')
  @NoSectionCheck()
  async crearArmaDotacion(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() dto: ArmaNuevaDeFilaDto) {
    return this.dotacion.crearArma(await this.actorDotacion(req), id, dto);
  }

  /** Devolver un arma al rastrillo es un movimiento físico de la armería: solo Operaciones (Contratación Pública no, aunque escriba). */
  private async actorRastrillo(req: AuthedRequest): Promise<ActorInventario> {
    if (!(await this.permisos.hasSectionAccess(req.user, SECCION, 'write')))
      throw new ForbiddenException('Devolver un arma al rastrillo lo hace Operaciones.');
    return this.actor(req);
  }

  @Delete('dotacion/:id/arma')
  @NoSectionCheck()
  async quitarArmaDotacion(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.dotacion.quitarArma(await this.actorRastrillo(req), id);
  }

  /** Deshacer la asignación recién hecha (quien la hizo, en los 2 minutos siguientes). */
  @Post('dotacion/:id/deshacer-asignacion')
  @NoSectionCheck()
  async deshacerAsignacionDotacion(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() dto: DeshacerAsignacionDto) {
    return this.dotacion.deshacerAsignacion(await this.actorDotacion(req), id, dto.armaId);
  }

  /** Deshacer una devolución al rastrillo: solo Operaciones. */
  @Post('dotacion/deshacer-devolucion')
  @NoSectionCheck()
  async deshacerDevolucionDotacion(@Req() req: AuthedRequest, @Body() dto: DeshacerDevolucionDto) {
    return this.dotacion.deshacerDevolucion(await this.actorRastrillo(req), dto);
  }

  @Get('dotacion/historial')
  @SectionAny([SECCION, 'CONTRATACION_PUBLICA'], 'view')
  historialDotacion(@Req() req: AuthedRequest, @Query('contratoId', ParseIntPipe) contratoId: number) {
    return this.dotacion.historial(req.user.companyId, contratoId);
  }

  /** Armas libres en el rastrillo (armería de Gemeseg), para la pestaña Rastrillo de Inventario en Contratación Pública. Solo lectura y pocos datos. */
  @Get('rastrillo')
  @SectionAny([SECCION, 'CONTRATACION_PUBLICA'], 'view')
  rastrilloCP(@Req() req: AuthedRequest) {
    return this.service.rastrilloCP(req.user.companyId);
  }

  /** Material guardado en la armería (municiones, chalecos…) y armas en mantenimiento. Solo lectura. */
  @Get('rastrillo/material')
  @SectionAny([SECCION, 'CONTRATACION_PUBLICA'], 'view')
  materialRastrillo(@Req() req: AuthedRequest) {
    return this.service.materialRastrillo(req.user.companyId);
  }

  @Post('puestos/retirar')
  @Section(SECCION, 'write')
  async retirarDePuesto(@Req() req: AuthedRequest, @Body() dto: RetirarDePuestoDto) {
    return this.service.retirarDePuesto(await this.actor(req), dto);
  }

  @Post('puestos/:puestoId/enviar')
  @Section(SECCION, 'write')
  async enviarAPuesto(@Req() req: AuthedRequest, @Param('puestoId', ParseIntPipe) puestoId: number, @Body() dto: EnviarAPuestoDto) {
    return this.service.enviarAPuesto(await this.actor(req), puestoId, dto);
  }

  // ── Armas ──
  @Get('armas')
  @Section(SECCION, 'view')
  armas(@Req() req: AuthedRequest, @Query() q: ListarArmasQueryDto) {
    return this.service.listarArmas(req.user.companyId, q.estado);
  }

  @Post('armas')
  @Section(SECCION, 'write')
  async crearArma(@Req() req: AuthedRequest, @Body() dto: CrearArmaDto) {
    return this.service.crearArma(await this.actor(req), dto);
  }

  /** La misma inspección para varias armas a la vez. */
  @Post('armas/inspecciones-lote')
  @Section(SECCION, 'write')
  async inspeccionarLote(@Req() req: AuthedRequest, @Body() dto: InspeccionLoteDto) {
    return this.service.inspeccionarLote(await this.actor(req), dto);
  }

  /** Pasar un arma asignada a otro guardia u otro puesto, sin pasar por el rastrillo. */
  @Post('armas/:id/mover')
  @Section(SECCION, 'write')
  async moverArma(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() dto: MoverArmaDto) {
    return this.service.moverArma(await this.actor(req), id, dto);
  }

  @Patch('armas/:id')
  @Section(SECCION, 'write')
  async actualizarArma(
    @Req() req: AuthedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarArmaDto,
  ) {
    return this.service.actualizarArma(await this.actor(req), id, dto);
  }

  @Get('armas/:id/eventos')
  @Section(SECCION, 'view')
  eventosArma(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.service.eventosArma(req.user.companyId, id);
  }

  // ── Inspección del arma (al recibirla de matriz, al asignarla o en cualquier revisión) ──
  @Get('armas/:id/inspecciones')
  @Section(SECCION, 'view')
  inspeccionesArma(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.service.inspeccionesArma(req.user.companyId, id);
  }

  @Post('armas/:id/inspecciones')
  @Section(SECCION, 'write')
  async registrarInspeccion(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() dto: InspeccionArmaDto) {
    return this.service.registrarInspeccion(await this.actor(req), id, dto);
  }

  @Post('armas/:id/asignar')
  @Section(SECCION, 'write')
  async asignarArma(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() dto: AsignarArmaDto) {
    return this.service.asignarArma(await this.actor(req), id, dto);
  }

  @Post('armas/:id/devolver')
  @Section(SECCION, 'write')
  async devolverArma(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() dto: DevolverArmaDto) {
    return this.service.devolverArma(await this.actor(req), id, dto.motivo, dto.inspeccion);
  }

  @Post('armas/:id/mantenimiento')
  @Section(SECCION, 'write')
  async mantenimientoArma(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() dto: MotivoArmaDto) {
    return this.service.cambiarEstadoArma(await this.actor(req), id, 'MANTENIMIENTO', dto.motivo);
  }

  @Post('armas/:id/reactivar')
  @Section(SECCION, 'write')
  async reactivarArma(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() dto: ReactivarArmaDto) {
    return this.service.cambiarEstadoArma(await this.actor(req), id, 'REACTIVAR', undefined, dto);
  }

  // ── Mantenimientos de armas (la revisión a fondo; no cambian el estado del arma) ──
  @Get('armas/:id/mantenimientos')
  @Section(SECCION, 'view')
  mantenimientosArma(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.service.mantenimientosArma(req.user.companyId, id);
  }

  @Post('armas/:id/mantenimientos')
  @Section(SECCION, 'write')
  async registrarMantenimiento(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() dto: MantenimientoArmaDto) {
    return this.service.registrarMantenimiento(await this.actor(req), id, dto);
  }

  @Patch('armas/:id/mantenimientos/:mid')
  @Section(SECCION, 'write')
  async corregirMantenimiento(
    @Req() req: AuthedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('mid', ParseIntPipe) mid: number,
    @Body() dto: MantenimientoArmaDto,
  ) {
    return this.service.corregirMantenimiento(await this.actor(req), id, mid, dto);
  }

  @Delete('armas/:id/mantenimientos/:mid')
  @Section(SECCION, 'write')
  async borrarMantenimiento(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Param('mid', ParseIntPipe) mid: number) {
    return this.service.borrarMantenimiento(await this.actor(req), id, mid);
  }

  // ── Ajustes del inventario (plazo del mantenimiento) ──
  @Get('config')
  @Section(SECCION, 'view')
  config(@Req() req: AuthedRequest) {
    return this.service.configInventario(req.user.companyId);
  }

  @Put('config')
  @Section(SECCION, 'write')
  guardarConfig(@Req() req: AuthedRequest, @Body() dto: ConfigInventarioDto) {
    return this.service.guardarConfigInventario(req.user.companyId, dto.mantenimientoMeses, dto.inspeccionMeses);
  }

  @Post('armas/:id/baja')
  @Section(SECCION, 'write')
  async bajaArma(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() dto: MotivoArmaDto) {
    return this.service.cambiarEstadoArma(await this.actor(req), id, 'BAJA', dto.motivo);
  }
}
