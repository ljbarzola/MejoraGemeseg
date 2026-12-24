import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import { timingSafeEqual } from 'crypto';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { PrismaService } from '../../prisma/prisma.service';
import { PermissionsService } from '../permissions/permissions.service';
import { TraducirErroresSubidaInterceptor } from '../custodias/custodias-procedimientos.controller';
import { contentDisposition } from '../custodias/custodias-procedimientos.util';
import { ActualizarDocumentoDto, CrearDocumentoDto, MovidoTipoDto, RestaurarDocumentoDto, TipoDocumentoDto, UmbralPuestosDto } from './dto/documentos.dto';
import { DocumentosAvisosService } from './documentos-avisos.service';
import { type ActorDocumentos, DocumentosService } from './documentos.service';
import { MAX_ARCHIVO_BYTES } from './documentos.util';

interface PeticionDocumentos {
  user: { userId: number; email: string; role: string; companyId: number | null };
}

const OPCIONES_SUBIDA = {
  storage: memoryStorage(),
  limits: { fileSize: MAX_ARCHIVO_BYTES, files: 1, fields: 16, fieldSize: 100_000, parts: 20 },
};

/**
 * Documentos de la empresa que vencen o se renuevan (pestañas «Documentos» y «Por provincia» de la página Documentos). La
 * página es para toda la empresa, así que el permiso se comprueba aquí: ver = Operaciones o Contratación Pública con «ver»;
 * cargar, actualizar y archivar = Operaciones o Contratación Pública con «escribir». Los TIPOS (leerlos y crear uno nuevo) y la
 * lista de vigentes que se pueden usar en un pedido los usa cualquiera que pida o entregue documentos.
 */
@Controller('documentos')
@UseGuards(AuthGuard('jwt'))
export class DocumentosController {
  constructor(
    private readonly documentos: DocumentosService,
    private readonly avisos: DocumentosAvisosService,
    private readonly permissions: PermissionsService,
    private readonly prisma: PrismaService,
  ) {}

  private empresa(req: PeticionDocumentos): number {
    if (!req.user.companyId) throw new BadRequestException('Tu usuario no tiene una empresa asignada.');
    return req.user.companyId;
  }

  private async acceso(req: PeticionDocumentos, acceso: 'view' | 'write'): Promise<number> {
    const companyId = this.empresa(req);
    const ok =
      (await this.permissions.hasSectionAccess(req.user, 'OPERACIONES', acceso)) ||
      (await this.permissions.hasSectionAccess(req.user, 'CONTRATACION_PUBLICA', acceso));
    if (!ok) {
      throw new ForbiddenException(acceso === 'write' ? 'No tienes permiso para modificar esto' : 'No tienes acceso a esta información');
    }
    return companyId;
  }

  private async actor(req: PeticionDocumentos, companyId: number): Promise<ActorDocumentos> {
    const u = await this.prisma.user.findUnique({ where: { id: req.user.userId }, select: { fullName: true } });
    return { userId: req.user.userId, companyId, nombre: u?.fullName ?? req.user.email };
  }

  @Get()
  async listar(@Req() req: PeticionDocumentos) {
    const companyId = await this.acceso(req, 'view');
    // Mientras no exista el job diario de Cloud Scheduler, la primera persona que abre la lista cada día dispara la revisión.
    this.avisos.revisarSiToca(companyId);
    return this.documentos.listar(companyId);
  }

  // ── Tipos (cualquiera que pida documentos los usa y puede crear uno nuevo) ──
  // Las rutas fijas van antes de «:id» para que no se lean como un número.
  @Get('tipos')
  tipos(@Req() req: PeticionDocumentos) {
    return this.documentos.listarTipos(this.empresa(req));
  }

  @Post('tipos')
  @HttpCode(201)
  async crearTipo(@Req() req: PeticionDocumentos, @Body() dto: TipoDocumentoDto) {
    return this.documentos.crearTipo(await this.actor(req, this.empresa(req)), dto);
  }

  @Put('tipos/:id')
  async actualizarTipo(@Req() req: PeticionDocumentos, @Param('id', ParseIntPipe) id: number, @Body() dto: TipoDocumentoDto) {
    return this.documentos.actualizarTipo(await this.acceso(req, 'write'), id, dto);
  }

  // Dónde se usa (alimenta el aviso de «Eliminar»).
  @Get('tipos/:id/uso')
  async usoDeTipo(@Req() req: PeticionDocumentos, @Param('id', ParseIntPipe) id: number) {
    return this.documentos.usoDeTipo(await this.acceso(req, 'write'), id);
  }

  // `?reemplazarPor=<id>`: lo que usa el tipo pasa a ese otro antes de eliminarlo.
  @Delete('tipos/:id')
  async eliminarTipo(@Req() req: PeticionDocumentos, @Param('id', ParseIntPipe) id: number, @Query('reemplazarPor') reemplazarPor: string | undefined) {
    const n = Number(reemplazarPor);
    return this.documentos.eliminarTipo(await this.acceso(req, 'write'), id, Number.isInteger(n) && n > 0 ? n : null);
  }

  @Post('tipos/:id/restaurar')
  @HttpCode(200)
  async restaurarTipo(@Req() req: PeticionDocumentos, @Param('id', ParseIntPipe) id: number, @Body() dto: MovidoTipoDto) {
    return this.documentos.restaurarTipo(await this.acceso(req, 'write'), id, dto);
  }

  // Documentos vigentes de un tipo, para «Adjuntar el vigente» (al pedir) y «Usar el vigente» (al entregar).
  @Get('vigentes')
  vigentes(@Req() req: PeticionDocumentos, @Query('tipoId') tipoId: string | undefined) {
    const id = Number(tipoId);
    if (!Number.isInteger(id) || id < 1) throw new BadRequestException('Elige el tipo de documento.');
    return this.documentos.vigentes(this.empresa(req), id);
  }

  // ── Listas de apoyo para la ventana de cargar ──
  @Get('responsables')
  async responsables(@Req() req: PeticionDocumentos) {
    return this.documentos.responsables(await this.acceso(req, 'view'));
  }

  @Get('entidades')
  async entidades(@Req() req: PeticionDocumentos) {
    return this.documentos.entidades(await this.acceso(req, 'view'));
  }

  @Get('armas')
  async armas(@Req() req: PeticionDocumentos) {
    return this.documentos.armas(await this.acceso(req, 'view'));
  }

  // ── Resumen y «Por provincia» ──
  @Get('resumen')
  async resumen(@Req() req: PeticionDocumentos) {
    return this.documentos.resumen(await this.acceso(req, 'view'));
  }

  @Get('por-provincia')
  async porProvincia(@Req() req: PeticionDocumentos) {
    return this.documentos.porProvincia(await this.acceso(req, 'view'));
  }

  @Put('umbral-puestos')
  async guardarUmbral(@Req() req: PeticionDocumentos, @Body() dto: UmbralPuestosDto) {
    return this.documentos.guardarUmbral(await this.acceso(req, 'write'), dto.umbral);
  }

  @Get('por-entidad/:entidadId')
  async porEntidad(@Req() req: PeticionDocumentos, @Param('entidadId', ParseIntPipe) entidadId: number) {
    return this.documentos.porEntidad(await this.acceso(req, 'view'), entidadId);
  }

  // ── Documentos ──
  @Post()
  @HttpCode(201)
  @UseInterceptors(TraducirErroresSubidaInterceptor, FileInterceptor('archivo', OPCIONES_SUBIDA))
  async crear(
    @Req() req: PeticionDocumentos,
    @Body() dto: CrearDocumentoDto,
    @UploadedFile() archivo?: { buffer: Buffer; originalname?: string },
  ) {
    const companyId = await this.acceso(req, 'write');
    return this.documentos.crear(await this.actor(req, companyId), dto, archivo);
  }

  @Get(':id/versiones')
  async versiones(@Req() req: PeticionDocumentos, @Param('id', ParseIntPipe) id: number) {
    return this.documentos.versiones(await this.acceso(req, 'view'), id);
  }

  // El archivo vigente (o el de una versión anterior con `?version=`); con `?descargar=1` se baja en vez de abrirse.
  @Get(':id/archivo')
  async archivo(
    @Req() req: PeticionDocumentos,
    @Param('id', ParseIntPipe) id: number,
    @Query('version') version: string | undefined,
    @Query('descargar') descargar: string | undefined,
    @Res() res: Response,
  ) {
    const companyId = await this.acceso(req, 'view');
    const versionId = version ? Number(version) : undefined;
    if (versionId !== undefined && !Number.isInteger(versionId)) throw new BadRequestException('Versión no válida.');
    const a = await this.documentos.archivo(companyId, id, versionId);
    res.setHeader('Content-Type', a.mime);
    res.setHeader('Content-Length', a.buffer.length.toString());
    res.setHeader('Content-Disposition', contentDisposition(descargar === '1' || descargar === 'true' ? 'attachment' : 'inline', a.nombre));
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(a.buffer);
  }

  @Get(':id')
  async detalle(@Req() req: PeticionDocumentos, @Param('id', ParseIntPipe) id: number) {
    return this.documentos.detalle(await this.acceso(req, 'view'), id);
  }

  @Patch(':id')
  @UseInterceptors(TraducirErroresSubidaInterceptor, FileInterceptor('archivo', OPCIONES_SUBIDA))
  async actualizar(
    @Req() req: PeticionDocumentos,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ActualizarDocumentoDto,
    @UploadedFile() archivo?: { buffer: Buffer; originalname?: string },
  ) {
    const companyId = await this.acceso(req, 'write');
    return this.documentos.actualizar(await this.actor(req, companyId), id, dto, archivo);
  }

  @Post(':id/archivar')
  @HttpCode(200)
  async archivar(@Req() req: PeticionDocumentos, @Param('id', ParseIntPipe) id: number) {
    return this.documentos.archivar(await this.acceso(req, 'write'), id, true);
  }

  @Post(':id/restaurar')
  @HttpCode(200)
  async restaurar(@Req() req: PeticionDocumentos, @Param('id', ParseIntPipe) id: number, @Body() dto: RestaurarDocumentoDto) {
    return this.documentos.archivar(await this.acceso(req, 'write'), id, false, dto?.reglas ?? []);
  }
}

/**
 * Punto de entrada para Cloud Scheduler (una vez al día). Mismo patrón que los demás cron: sin sesión de usuario,
 * protegido con el secreto compartido CRON_SECRET (header `x-cron-secret`); sin CRON_SECRET el endpoint no existe
 * (404) y con uno equivocado responde 401. `?dryRun=true` calcula sin avisar ni anotar nada.
 */
@Controller('documentos-cron')
export class DocumentosCronController {
  constructor(private readonly avisos: DocumentosAvisosService) {}

  @Post('run')
  @HttpCode(200)
  ejecutar(@Headers('x-cron-secret') recibido?: string, @Query('dryRun') dryRun?: string) {
    const esperado = process.env.CRON_SECRET;
    if (!esperado) throw new NotFoundException();
    if (!recibido || !this.iguales(recibido, esperado)) throw new UnauthorizedException();
    return this.avisos.procesar({ dryRun: dryRun === 'true' });
  }

  private iguales(a: string, b: string): boolean {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
  }
}
