import {
  BadRequestException,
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
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { Section } from '../../../common/decorators/section.decorator';
import { PermissionsService } from '../../permissions/permissions.service';
import { Actor, EntregasService } from './entregas.service';
import {
  AprobarEntregaDto,
  CreateEntregaDto,
  CreatePedidoDto,
  CreateSolicitudDto,
  CreateSolicitudSinRegistrarDto,
  EntregarDto,
  RechazarEntregaDto,
  SaveCarpetaEntregasDto,
  UpdateEntregaDto,
  VincularSolicitudDto,
  AtrasadosQueryDto,
} from './dto/entregas.dto';

const SECCION = 'CONTRATACION_PUBLICA';

/** Lo que deja JwtStrategy.validate() en la petición. */
interface AuthedRequest {
  user: { userId: number; email: string; role: string; companyId: number };
}

/**
 * Entregas de documentos de otras áreas. Las personas de otras áreas entran con
 * "ver"; lo que cada una puede tocar lo decide el servicio (solo sus
 * documentos), no la sección. Aprobar, rechazar y armar la solicitud piden "escribir".
 */
@Controller('contratacion-publica/entregas')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class EntregasController {
  constructor(
    private readonly service: EntregasService,
    private readonly permissions: PermissionsService,
  ) {}

  private async actor(req: AuthedRequest): Promise<Actor> {
    return {
      userId: req.user.userId,
      companyId: req.user.companyId,
      puedeEscribir: await this.permissions.hasSectionAccess(
        req.user,
        SECCION,
        'write',
      ),
    };
  }

  // --- carpeta de Drive donde se guardan los archivos ---

  @Get('carpeta')
  @Section(SECCION, 'view')
  obtenerCarpeta(@Req() req: AuthedRequest) {
    return this.service.obtenerCarpeta(req.user.companyId);
  }

  @Put('carpeta')
  @Section(SECCION, 'write')
  guardarCarpeta(
    @Body() dto: SaveCarpetaEntregasDto,
    @Req() req: AuthedRequest,
  ) {
    return this.service.guardarCarpeta(req.user.companyId, dto.driveFolderId);
  }

  // --- bandejas (todas las entidades juntas) ---
  // Van antes de las rutas con :id para que "mis-documentos" y "por-revisar"
  // no se lean como un id.

  // Sin @Section: lo usa cualquier persona que reciba un pedido, tenga o no acceso a Contratación Pública. El servicio
  // solo devuelve los documentos de los que la persona es responsable.
  @Get('mis-documentos')
  async misDocumentos(@Req() req: AuthedRequest) {
    return this.service.misDocumentos(await this.actor(req));
  }

  // «Para mí» → Entregados: lo que ya entregó (por revisar o aprobado). Sin @Section, igual que mis-documentos.
  @Get('mis-entregados')
  async misEntregados(@Req() req: AuthedRequest) {
    return this.service.misEntregados(await this.actor(req));
  }

  // Pedir un documento: cualquier persona (cada área pide lo suyo). Sin @Section: el servicio decide si el pedido puede
  // ser de un proceso (solo personal de CP) o es general.
  @Post('pedidos')
  async crearPedido(@Body() dto: CreatePedidoDto, @Req() req: AuthedRequest) {
    return this.service.crearPedido(dto, await this.actor(req));
  }

  // Lo que pedí yo (de cualquier área), para aprobarlo, rechazarlo o recordarlo.
  @Get('pedidos/mios')
  async pedidosMios(@Req() req: AuthedRequest) {
    return this.service.listarPedidosMios(await this.actor(req));
  }

  // Eliminar un pedido o apagar su «Repetir»: quien lo pidió o el personal de CP (lo comprueba el servicio).
  @Delete('pedidos/:id')
  async eliminarPedido(@Param('id', ParseIntPipe) id: number, @Query('detenerRepeticion') detener: string | undefined, @Req() req: AuthedRequest) {
    return this.service.eliminarPedido(id, await this.actor(req), detener === 'true');
  }

  @Post('pedidos/:id/no-repetir')
  async noRepetir(@Param('id', ParseIntPipe) id: number, @Req() req: AuthedRequest) {
    return this.service.dejarDeRepetir(id, await this.actor(req));
  }

  // Todos los pedidos en curso de Contratación Pública, para su personal.
  @Get('pedidos')
  @Section(SECCION, 'write')
  async pedidos(@Req() req: AuthedRequest) {
    return this.service.listarPedidos(await this.actor(req));
  }

  // Lo que no se entregó a tiempo, con la misma regla y los mismos filtros del Dashboard (periodo y tipo de entidad).
  @Get('pedidos/atrasados')
  @Section(SECCION, 'write')
  async atrasados(@Query() q: AtrasadosQueryDto, @Req() req: AuthedRequest) {
    return this.service.listarAtrasados(await this.actor(req), q);
  }

  @Get('por-revisar')
  @Section(SECCION, 'write')
  async porRevisar(@Req() req: AuthedRequest) {
    return this.service.porRevisar(await this.actor(req));
  }

  // --- solicitudes mensuales ---

  // Ficha de la entidad: lo pedido para ella (bloque «Documentos de esta entidad»).
  @Get('entidades/:entidadId/pedidos')
  @Section(SECCION, 'view')
  async pedidosDeEntidad(@Param('entidadId', ParseIntPipe) entidadId: number, @Req() req: AuthedRequest) {
    return this.service.pedidosDeEntidad(entidadId, await this.actor(req));
  }

  @Get('entidades/:entidadId/solicitudes')
  @Section(SECCION, 'view')
  async listar(
    @Param('entidadId', ParseIntPipe) entidadId: number,
    @Req() req: AuthedRequest,
  ) {
    return this.service.listarSolicitudes(entidadId, await this.actor(req));
  }

  @Post('entidades/:entidadId/solicitudes')
  @Section(SECCION, 'write')
  async crear(
    @Param('entidadId', ParseIntPipe) entidadId: number,
    @Body() dto: CreateSolicitudDto,
    @Req() req: AuthedRequest,
  ) {
    return this.service.crearSolicitud(entidadId, dto, await this.actor(req));
  }

  // Pedidos a nombre de una entidad que NO está registrada («Otra» en Por entregar › Nuevo documento).
  @Get('solicitudes-sin-registrar')
  @Section(SECCION, 'write')
  async listarSinRegistrar(@Req() req: AuthedRequest) {
    return this.service.listarSolicitudesSinRegistrar(await this.actor(req));
  }

  @Post('solicitudes-sin-registrar')
  @Section(SECCION, 'write')
  async crearSinRegistrar(
    @Body() dto: CreateSolicitudSinRegistrarDto,
    @Req() req: AuthedRequest,
  ) {
    return this.service.crearSolicitudSinRegistrar(dto, await this.actor(req));
  }

  @Post('solicitudes/:id/vincular')
  @Section(SECCION, 'write')
  async vincular(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: VincularSolicitudDto,
    @Req() req: AuthedRequest,
  ) {
    return this.service.vincularSolicitud(id, dto.entidadId, await this.actor(req));
  }

  @Get('solicitudes/:id')
  @Section(SECCION, 'view')
  async obtener(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthedRequest,
  ) {
    return this.service.obtenerSolicitud(id, await this.actor(req));
  }

  @Delete('solicitudes/:id')
  @Section(SECCION, 'write')
  async eliminar(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthedRequest,
  ) {
    return this.service.eliminarSolicitud(id, await this.actor(req));
  }

  @Post('solicitudes/:id/enviar')
  @Section(SECCION, 'write')
  async enviar(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthedRequest,
  ) {
    return this.service.enviarSolicitud(id, await this.actor(req));
  }

  @Post('solicitudes/:id/documentos')
  @Section(SECCION, 'write')
  async agregarDocumento(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CreateEntregaDto,
    @Req() req: AuthedRequest,
  ) {
    return this.service.agregarEntrega(id, dto, await this.actor(req));
  }

  // --- documentos de una solicitud ---

  @Patch('documentos/:id')
  @Section(SECCION, 'write')
  async actualizarDocumento(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateEntregaDto,
    @Req() req: AuthedRequest,
  ) {
    return this.service.actualizarEntrega(id, dto, await this.actor(req));
  }

  @Delete('documentos/:id')
  @Section(SECCION, 'write')
  async eliminarDocumento(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthedRequest,
  ) {
    return this.service.eliminarEntrega(id, await this.actor(req));
  }

  // Entregar (subir archivo, ver lo entregado, historial, entregar): sin @Section, el servicio comprueba que la persona
  // es responsable del documento (o personal de Contratación Pública).
  @Post('documentos/:id/archivo')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      // Tope duro; el límite real (10 MB, el mismo de «Subir documento») lo revisa el servicio con un mensaje en español.
      limits: { fileSize: 25 * 1024 * 1024 },
    }),
  )
  async subirArchivo(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: AuthedRequest,
  ) {
    if (!file) throw new BadRequestException('No se recibió ningún archivo.');
    return this.service.subirArchivo(id, file, await this.actor(req));
  }

  // Vista previa o descarga del archivo entregado (ver EntregasService.obtenerArchivo).
  @Get('documentos/:id/archivo')
  async verArchivo(
    @Param('id', ParseIntPipe) id: number,
    @Query('descargar') descargar: string | undefined,
    @Query('formato') formato: string | undefined,
    @Req() req: AuthedRequest,
    @Res() res: Response,
  ) {
    const { buffer, mimeType, nombre } = await this.service.obtenerArchivo(
      id,
      await this.actor(req),
      !descargar, // vista previa: Word sale convertido a PDF y Excel (.xlsx) como cuadrícula de hojas (JSON)
      formato === 'pdf', // ?formato=pdf: Excel también como PDF
    );
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Content-Length', buffer.length);
    res.setHeader(
      'Content-Disposition',
      `${descargar ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(nombre)}`,
    );
    res.send(buffer);
  }

  @Get('documentos/:id/historial')
  async historial(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthedRequest,
  ) {
    return this.service.historial(id, await this.actor(req));
  }

  @Post('documentos/:id/entregar')
  async entregar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: EntregarDto,
    @Req() req: AuthedRequest,
  ) {
    return this.service.entregar(id, dto, await this.actor(req));
  }

  // Vuelve a avisar, a mano, a los responsables de un documento pendiente o rechazado.
  // Recordar, aprobar y rechazar: sin @Section; el servicio comprueba que la persona pidió el documento (o es personal
  // de CP en un pedido de CP).
  @Post('documentos/:id/recordar')
  async recordar(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthedRequest,
  ) {
    return this.service.recordarEntrega(id, await this.actor(req));
  }

  @Post('documentos/:id/aprobar')
  async aprobar(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthedRequest,
    @Body() dto: AprobarEntregaDto,
  ) {
    return this.service.aprobar(id, await this.actor(req), dto);
  }

  @Post('documentos/:id/rechazar')
  async rechazar(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RechazarEntregaDto,
    @Req() req: AuthedRequest,
  ) {
    return this.service.rechazar(id, dto, await this.actor(req));
  }
}
