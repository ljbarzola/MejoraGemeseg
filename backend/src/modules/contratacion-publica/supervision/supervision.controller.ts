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
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthGuard } from '@nestjs/passport';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { Section, SectionAny } from '../../../common/decorators/section.decorator';
import { PrismaService } from '../../../prisma/prisma.service';
import { ActorSupervision, SupervisionService } from './supervision.service';
import { SupervisionExcelService } from './supervision-excel.service';
import { SupervisoresService } from './supervisores.service';
import { RecorridosService } from './recorridos.service';
import { CumplimientoService } from './cumplimiento.service';
import {
  AsignarPuestosDto,
  SupervisoresPuestoDto,
  ConfigSupervisionDto,
  LlegadaRecorridoDto,
  PerfilSupervisorDto,
  SalidaRecorridoDto,
  UbicacionPuestoDto,
  UsoIndebidoDto,
  CrearCronogramaDto,
  EditarPuntoDto,
  ListarVisitasQueryDto,
  RegistrarVisitaDto,
  ReemplazarDiasDto,
} from './dto/supervision.dto';

const SECCION = 'OPERACIONES';

interface AuthedRequest {
  user: { userId: number; email: string; role: string; companyId: number };
}

/**
 * Supervisión: el cronograma de visitas a los puntos de servicio (qué días se planea visitar cada puesto y
 * quién supervisa) y el registro de las visitas que se hicieron. Ver = consultar; escribir = armar el
 * cronograma y registrar visitas.
 */
@Controller('contratacion-publica/supervision')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class SupervisionController {
  constructor(
    private readonly service: SupervisionService,
    private readonly excel: SupervisionExcelService,
    private readonly prisma: PrismaService,
    private readonly supervisores: SupervisoresService,
    private readonly recorridos: RecorridosService,
    private readonly cumplimiento: CumplimientoService,
  ) {}

  private async actor(req: AuthedRequest): Promise<ActorSupervision> {
    const u = await this.prisma.user.findUnique({ where: { id: req.user.userId }, select: { fullName: true } });
    return { userId: req.user.userId, role: req.user.role, companyId: req.user.companyId, nombre: u?.fullName ?? req.user.email };
  }

  // ---- quién soy / supervisores del padrón / puestos fijos (2026-12-15)

  /** Quién es esta persona para Supervisión: su ficha de supervisor (si su usuario está enlazado) y si puede escribir o registrar. */
  @Get('yo')
  @Section(SECCION, 'view')
  async yo(@Req() req: AuthedRequest) {
    const actor = await this.actor(req);
    const supervisor = await this.service.supervisorDe(actor);
    const escribe = await this.service.puedeEscribir(actor);
    return { supervisor, puedeEscribir: escribe, puedeRegistrar: escribe || !!supervisor };
  }

  @Get('supervisores')
  @Section(SECCION, 'view')
  listarSupervisores(@Req() req: AuthedRequest) {
    return this.supervisores.listar(req.user.companyId);
  }

  /** «Supervisores y sus puestos»: el servicio que lee el Factor de supervisores del Resumen. */
  @Get('supervisores-y-puestos')
  @Section(SECCION, 'view')
  supervisoresYPuestos(@Req() req: AuthedRequest) {
    return this.supervisores.supervisoresYPuestos(req.user.companyId);
  }

  @Get('supervisores/usuarios')
  @Section(SECCION, 'write')
  usuariosParaEnlazar(@Req() req: AuthedRequest) {
    return this.supervisores.usuariosParaEnlazar(req.user.companyId);
  }

  @Get('supervisores/:id')
  @Section(SECCION, 'view')
  detalleSupervisor(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.supervisores.detalle(req.user.companyId, id);
  }

  @Patch('supervisores/:id/perfil')
  @Section(SECCION, 'write')
  guardarPerfil(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() dto: PerfilSupervisorDto) {
    return this.supervisores.guardarPerfil(req.user.companyId, id, dto);
  }

  @Post('supervisores/:id/puestos')
  @Section(SECCION, 'write')
  asignarPuestos(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() dto: AsignarPuestosDto) {
    return this.supervisores.asignar(req.user.companyId, id, dto.puestoIds);
  }

  @Delete('supervisores/:id/puestos/:puestoId')
  @Section(SECCION, 'write')
  quitarPuesto(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Param('puestoId', ParseIntPipe) puestoId: number) {
    return this.supervisores.quitar(req.user.companyId, id, puestoId);
  }

  /** Selector de supervisores: primero quienes tienen el cargo, después los guardias. Lo usa también la ficha del puesto (CP). */
  @Get('personas')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'view')
  personas(@Req() req: AuthedRequest) {
    return this.supervisores.personas(req.user.companyId);
  }

  @Get('puestos/:puestoId/supervisores')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'view')
  supervisoresDePuesto(@Req() req: AuthedRequest, @Param('puestoId', ParseIntPipe) puestoId: number) {
    return this.supervisores.dePuesto(req.user.companyId, puestoId);
  }

  @Put('puestos/:puestoId/supervisores')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'write')
  fijarSupervisoresDePuesto(@Req() req: AuthedRequest, @Param('puestoId', ParseIntPipe) puestoId: number, @Body() dto: SupervisoresPuestoDto) {
    return this.supervisores.fijarDePuesto(req.user.companyId, puestoId, dto.guardiaIds, dto.sinEnlazar);
  }

  /** Todos los puestos de contratos activos con quién los atiende (la lista «Puestos sin supervisor» sale de aquí). */
  @Get('puestos')
  @Section(SECCION, 'view')
  puestosFijos(@Req() req: AuthedRequest) {
    return this.supervisores.puestos(req.user.companyId);
  }

  @Put('puestos/:puestoId/ubicacion')
  @Section(SECCION, 'write')
  fijarUbicacion(@Req() req: AuthedRequest, @Param('puestoId', ParseIntPipe) puestoId: number, @Body() dto: UbicacionPuestoDto) {
    return this.supervisores.fijarUbicacion(req.user.companyId, puestoId, dto.lat, dto.lng);
  }

  @Delete('puestos/:puestoId/ubicacion')
  @Section(SECCION, 'write')
  quitarUbicacion(@Req() req: AuthedRequest, @Param('puestoId', ParseIntPipe) puestoId: number) {
    return this.supervisores.quitarUbicacion(req.user.companyId, puestoId);
  }

  @Get('config')
  @Section(SECCION, 'view')
  config(@Req() req: AuthedRequest) {
    return this.service.config(req.user.companyId);
  }

  @Put('config')
  @Section(SECCION, 'write')
  guardarConfig(@Req() req: AuthedRequest, @Body() dto: ConfigSupervisionDto) {
    return this.service.guardarConfig(req.user.companyId, dto);
  }

  /** % de cumplimiento (total y por supervisor) y puestos sin visita. Lo usa también el Resumen de Operaciones. */
  @Get('cumplimiento')
  @Section(SECCION, 'view')
  async cumplimientoDe(@Req() req: AuthedRequest, @Query('dias') dias?: string) {
    const actor = await this.actor(req);
    if (await this.service.puedeEscribir(actor)) void this.cumplimiento.avisarSiToca(req.user.companyId);
    return this.cumplimiento.cumplimiento(req.user.companyId, Number(dias) || 30);
  }

  @Get('propuesta')
  @Section(SECCION, 'view')
  propuesta(@Req() req: AuthedRequest, @Query('contratoId', ParseIntPipe) contratoId: number) {
    return this.service.propuestaDeContrato(req.user.companyId, contratoId);
  }

  // ---- camioneta

  @Get('recorridos/mio')
  @Section(SECCION, 'view')
  async recorridoMio(@Req() req: AuthedRequest) {
    return this.recorridos.mio(await this.actor(req));
  }

  @Get('recorridos')
  @Section(SECCION, 'view')
  async listarRecorridos(@Req() req: AuthedRequest, @Query('fecha') fecha?: string) {
    return this.recorridos.listar(await this.actor(req), { fecha });
  }

  @Post('recorridos/salida')
  @Section(SECCION, 'view')
  @UseInterceptors(FileInterceptor('foto', { storage: memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } }))
  async salidaRecorrido(@Req() req: AuthedRequest, @Body() dto: SalidaRecorridoDto, @UploadedFile() foto?: Express.Multer.File) {
    return this.recorridos.salida(await this.actor(req), dto, foto);
  }

  @Post('recorridos/:id/llegada')
  @Section(SECCION, 'view')
  @UseInterceptors(FileInterceptor('foto', { storage: memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } }))
  async llegadaRecorrido(
    @Req() req: AuthedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: LlegadaRecorridoDto,
    @UploadedFile() foto?: Express.Multer.File,
  ) {
    return this.recorridos.llegada(await this.actor(req), id, dto, foto);
  }

  @Get('recorridos/:id/foto/:tipo')
  @Section(SECCION, 'view')
  async fotoRecorrido(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Param('tipo') tipo: string, @Res() res: Response) {
    const { buffer, tipo: mime } = await this.recorridos.foto(await this.actor(req), id, tipo);
    res.setHeader('Content-Type', mime);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.end(buffer);
  }

  @Patch('recorridos/:id/uso-indebido')
  @Section(SECCION, 'write')
  async usoIndebido(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() dto: UsoIndebidoDto) {
    return this.recorridos.marcarUsoIndebido(await this.actor(req), id, dto);
  }

  @Get('candidatos')
  @Section(SECCION, 'view')
  candidatos(@Req() req: AuthedRequest) {
    return this.service.candidatos(req.user.companyId);
  }

  @Get('cronogramas')
  @Section(SECCION, 'view')
  listar(@Req() req: AuthedRequest, @Query('contratoId') contratoId?: string) {
    const id = Number(contratoId);
    return this.service.listarCronogramas(req.user.companyId, Number.isInteger(id) && id > 0 ? id : undefined);
  }

  @Post('cronogramas')
  @Section(SECCION, 'write')
  async crear(@Req() req: AuthedRequest, @Body() dto: CrearCronogramaDto) {
    return this.service.crearCronograma(await this.actor(req), dto);
  }

  @Get('cronogramas/:id')
  @Section(SECCION, 'view')
  obtener(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.service.obtener(id, req.user.companyId);
  }

  @Delete('cronogramas/:id')
  @Section(SECCION, 'write')
  eliminar(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.service.eliminarCronograma(id, req.user.companyId);
  }

  @Patch('cronogramas/:id/puntos/:puntoId')
  @Section(SECCION, 'write')
  editarPunto(
    @Req() req: AuthedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('puntoId', ParseIntPipe) puntoId: number,
    @Body() dto: EditarPuntoDto,
  ) {
    return this.service.editarPunto(id, puntoId, req.user.companyId, dto);
  }

  @Put('cronogramas/:id/puntos/:puntoId/dias')
  @Section(SECCION, 'write')
  reemplazarDias(
    @Req() req: AuthedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Param('puntoId', ParseIntPipe) puntoId: number,
    @Body() dto: ReemplazarDiasDto,
  ) {
    return this.service.reemplazarDias(id, puntoId, req.user.companyId, dto.fechas);
  }

  @Get('cronogramas/:id/excel')
  @Section(SECCION, 'view')
  async descargarExcel(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const c = await this.service.obtener(id, req.user.companyId);
    const buffer = await this.excel.generar(c);
    const limpio = (t: string) =>
      t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9-]+/g, '_').replace(/^_+|_+$/g, '');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Cronograma_supervision_${limpio(c.contratoNumero)}_${c.fechaInicio}_${c.fechaFin}.xlsx"`);
    res.end(buffer);
  }

  @Get('mis-visitas-hoy')
  @Section(SECCION, 'view')
  async misVisitasHoy(@Req() req: AuthedRequest) {
    return this.service.misVisitasHoy(await this.actor(req));
  }

  @Get('sin-visita')
  @Section(SECCION, 'view')
  sinVisita(@Req() req: AuthedRequest, @Query('dias') dias?: string) {
    return this.service.sinVisita(req.user.companyId, Number(dias) || 7);
  }

  @Get('visitas')
  @Section(SECCION, 'view')
  listarVisitas(@Req() req: AuthedRequest, @Query() q: ListarVisitasQueryDto) {
    return this.service.listarVisitas(req.user.companyId, q);
  }

  // Registrar y borrar la propia visita pide VER Operaciones; la regla fina (escritura, o supervisor enlazado con ese puesto) la aplica el servicio.
  @Post('visitas')
  @Section(SECCION, 'view')
  @UseInterceptors(FileInterceptor('foto', { storage: memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } }))
  async registrarVisita(
    @Req() req: AuthedRequest,
    @Body() dto: RegistrarVisitaDto,
    @UploadedFile() foto?: Express.Multer.File,
  ) {
    return this.service.registrarVisita(await this.actor(req), dto, foto);
  }

  @Get('visitas/:id/foto')
  @Section(SECCION, 'view')
  async foto(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Res() res: Response) {
    const { buffer, tipo } = await this.service.fotoDeVisita(id, req.user.companyId);
    res.setHeader('Content-Type', tipo);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.end(buffer);
  }

  @Delete('visitas/:id')
  @Section(SECCION, 'view')
  async eliminarVisita(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.service.eliminarVisita(await this.actor(req), id);
  }
}
