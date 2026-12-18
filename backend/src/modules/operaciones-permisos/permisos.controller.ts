import {
  BadRequestException,
  Body,
  Controller,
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
import { SectionAny } from '../../common/decorators/section.decorator';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { PrismaService } from '../../prisma/prisma.service';
import { TraducirErroresSubidaInterceptor } from '../custodias/custodias-procedimientos.controller';
import { contentDisposition } from '../custodias/custodias-procedimientos.util';
import { ActualizarPermisoDto, CrearPermisoDto, TipoPermisoDto, UmbralPuestosDto } from './dto/permisos.dto';
import { PermisosAvisosService } from './permisos-avisos.service';
import { type ActorPermisos, PermisosService } from './permisos.service';
import { MAX_ARCHIVO_PERMISO_BYTES } from './permisos.util';

interface PeticionPermisos {
  user: { userId: number; email: string; role: string; companyId: number | null };
}

// Los permisos se ven desde Operaciones y desde Contratación Pública (la misma pantalla y los mismos datos): manda el
// permiso del módulo desde donde se trabaja (cabecera X-Modulo).
const SECCIONES = ['OPERACIONES', 'CONTRATACION_PUBLICA'];

const OPCIONES_SUBIDA = {
  storage: memoryStorage(),
  limits: { fileSize: MAX_ARCHIVO_PERMISO_BYTES, files: 1, fields: 12, fieldSize: 100_000, parts: 16 },
};

/**
 * Permisos de la empresa (operación, armas, uniformes, convenio marco…). Ver = mirar la lista, descargar el PDF y ver
 * «Por provincia»; escribir = agregar, actualizar (fecha y PDF nuevos), archivar y cambiar el umbral de puestos.
 */
@Controller('operaciones/permisos')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class PermisosController {
  constructor(
    private readonly permisos: PermisosService,
    private readonly avisos: PermisosAvisosService,
    private readonly prisma: PrismaService,
  ) {}

  private empresa(req: PeticionPermisos): number {
    if (!req.user.companyId) throw new BadRequestException('Tu usuario no tiene una empresa asignada.');
    return req.user.companyId;
  }

  private async actor(req: PeticionPermisos): Promise<ActorPermisos> {
    const companyId = this.empresa(req);
    const u = await this.prisma.user.findUnique({ where: { id: req.user.userId }, select: { fullName: true } });
    return { userId: req.user.userId, companyId, nombre: u?.fullName ?? req.user.email };
  }

  // ── Catálogo de tipos ──
  @Get('tipos')
  @SectionAny(SECCIONES, 'view')
  tipos(@Req() req: PeticionPermisos) {
    return this.permisos.listarTipos(this.empresa(req));
  }

  @Post('tipos')
  @SectionAny(SECCIONES, 'write')
  crearTipo(@Req() req: PeticionPermisos, @Body() dto: TipoPermisoDto) {
    return this.permisos.crearTipo(this.empresa(req), dto);
  }

  @Put('tipos/:id')
  @SectionAny(SECCIONES, 'write')
  actualizarTipo(@Req() req: PeticionPermisos, @Param('id', ParseIntPipe) id: number, @Body() dto: TipoPermisoDto) {
    return this.permisos.actualizarTipo(this.empresa(req), id, dto);
  }

  @Get('responsables')
  @SectionAny(SECCIONES, 'view')
  responsables(@Req() req: PeticionPermisos) {
    return this.permisos.responsables(this.empresa(req));
  }

  // ── Permisos ──
  @Get()
  @SectionAny(SECCIONES, 'view')
  async listar(@Req() req: PeticionPermisos, @Query('archivados') archivados?: string) {
    const companyId = this.empresa(req);
    // Mientras no exista el job diario de Cloud Scheduler, la primera persona que abre la lista cada día dispara la revisión.
    this.avisos.revisarSiToca(companyId);
    return this.permisos.listar(companyId, archivados === 'true');
  }

  @Post()
  @SectionAny(SECCIONES, 'write')
  async crear(@Req() req: PeticionPermisos, @Body() dto: CrearPermisoDto) {
    return this.permisos.crear(await this.actor(req), dto);
  }

  // Las rutas fijas van antes de «:id» para que no se confundan con un número.
  @Get('resumen')
  @SectionAny(SECCIONES, 'view')
  resumen(@Req() req: PeticionPermisos) {
    return this.permisos.resumen(this.empresa(req));
  }

  @Get('por-provincia')
  @SectionAny(SECCIONES, 'view')
  porProvincia(@Req() req: PeticionPermisos) {
    return this.permisos.porProvincia(this.empresa(req));
  }

  @Put('umbral-puestos')
  @SectionAny(SECCIONES, 'write')
  guardarUmbral(@Req() req: PeticionPermisos, @Body() dto: UmbralPuestosDto) {
    return this.permisos.guardarUmbral(this.empresa(req), dto.umbral);
  }

  @Get(':id')
  @SectionAny(SECCIONES, 'view')
  detalle(@Req() req: PeticionPermisos, @Param('id', ParseIntPipe) id: number) {
    return this.permisos.detalle(this.empresa(req), id);
  }

  @Patch(':id')
  @SectionAny(SECCIONES, 'write')
  async actualizar(@Req() req: PeticionPermisos, @Param('id', ParseIntPipe) id: number, @Body() dto: ActualizarPermisoDto) {
    return this.permisos.actualizar(await this.actor(req), id, dto);
  }

  @Post(':id/archivar')
  @HttpCode(200)
  @SectionAny(SECCIONES, 'write')
  async archivar(@Req() req: PeticionPermisos, @Param('id', ParseIntPipe) id: number) {
    return this.permisos.archivar(await this.actor(req), id, true);
  }

  @Post(':id/restaurar')
  @HttpCode(200)
  @SectionAny(SECCIONES, 'write')
  async restaurar(@Req() req: PeticionPermisos, @Param('id', ParseIntPipe) id: number) {
    return this.permisos.archivar(await this.actor(req), id, false);
  }

  // ── Archivo ──
  @Post(':id/archivo')
  @HttpCode(200)
  @SectionAny(SECCIONES, 'write')
  @UseInterceptors(TraducirErroresSubidaInterceptor, FileInterceptor('archivo', OPCIONES_SUBIDA))
  async subirArchivo(
    @Req() req: PeticionPermisos,
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() archivo?: { buffer: Buffer; originalname?: string },
  ) {
    if (!archivo) throw new BadRequestException('Elige el archivo del permiso.');
    return this.permisos.subirArchivo(await this.actor(req), id, archivo);
  }

  // El PDF del permiso; con `?descargar=1` se baja en vez de abrirse.
  @Get(':id/archivo')
  @SectionAny(SECCIONES, 'view')
  async archivo(
    @Req() req: PeticionPermisos,
    @Param('id', ParseIntPipe) id: number,
    @Query('descargar') descargar: string | undefined,
    @Res() res: Response,
  ) {
    const a = await this.permisos.archivo(this.empresa(req), id);
    res.setHeader('Content-Type', a.mime);
    res.setHeader('Content-Length', a.buffer.length.toString());
    res.setHeader('Content-Disposition', contentDisposition(descargar === '1' || descargar === 'true' ? 'attachment' : 'inline', a.nombre));
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(a.buffer);
  }
}

/**
 * Punto de entrada para Cloud Scheduler (una vez al día). Mismo patrón que los demás cron: sin sesión de usuario,
 * protegido con el secreto compartido CRON_SECRET (header `x-cron-secret`); sin CRON_SECRET el endpoint no existe
 * (404) y con uno equivocado responde 401. `?dryRun=true` calcula sin avisar ni anotar nada.
 */
@Controller('operaciones/permisos-cron')
export class PermisosCronController {
  constructor(private readonly avisos: PermisosAvisosService) {}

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
