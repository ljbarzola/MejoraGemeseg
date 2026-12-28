import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { Section, SectionAny } from '../../../common/decorators/section.decorator';
import { CPEntidadesService } from './entidades.service';
import { EntidadEliminacionService } from './entidad-eliminacion.service';
import {
  CreateEntidadDto,
  CrearEntidadDesdeCarpetaDto,
} from './dto/create-entidad.dto';
import { UpdateEntidadDto } from './dto/update-entidad.dto';

@Controller('contratacion-publica/entidades')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CPEntidadesController {
  constructor(
    private readonly service: CPEntidadesService,
    private readonly eliminacion: EntidadEliminacionService,
  ) {}

  // `?archivadas=true` incluye las archivadas (checkbox "Mostrar archivadas").
  // Operaciones también necesita la lista y poder crear una entidad al armar o importar un contrato.
  // RRHH también (2026-12-28): edita los datos de una entidad con la misma ventana, desde «Entidades y Requisitos».
  @Get()
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA', 'RRHH'], 'view')
  findAll(@Req() req: any, @Query('archivadas') archivadas?: string) {
    return this.service.findAll(req.user.companyId, archivadas === 'true');
  }

  // Solo número, nombre y tipo (pública o privada), para el filtro «Tipo» de las pantallas de CP y Operaciones.
  @Get('tipos')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'view')
  tipos(@Req() req: any) {
    return this.service.tipos(req.user.companyId);
  }

  @Get('tipos-puesto')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'view')
  tiposPorPuesto(@Req() req: any) {
    return this.service.tiposPorPuesto(req.user.companyId);
  }

  // Compara la lista de entidades con la carpeta de Drive y devuelve las
  // diferencias; no crea nada (solo enlaza por nombre exacto), pero escribe en
  // la base, por eso pide "write".
  @Post('sincronizar-drive')
  @Section('CONTRATACION_PUBLICA', 'write')
  sincronizarDrive(@Req() req: any) {
    return this.service.sincronizarConDrive(req.user.companyId);
  }

  @Post('desde-carpeta')
  @Section('CONTRATACION_PUBLICA', 'write')
  crearDesdeCarpeta(@Body() dto: CrearEntidadDesdeCarpetaDto, @Req() req: any) {
    return this.service.crearEntidadDesdeCarpeta(dto.folderId, req.user.companyId);
  }

  @Post(':id/drive/crear-carpeta')
  @Section('CONTRATACION_PUBLICA', 'write')
  crearCarpeta(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.crearCarpeta(id, req.user.companyId);
  }

  @Post(':id/archivar')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'write')
  archivar(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.archivar(id, req.user.companyId);
  }

  @Post(':id/reactivar')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'write')
  reactivar(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.reactivar(id, req.user.companyId);
  }

  @Post(':id/drive/usar-nombre-de-drive')
  @Section('CONTRATACION_PUBLICA', 'write')
  usarNombreDeDrive(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.usarNombreDeDrive(id, req.user.companyId);
  }

  @Post(':id/drive/usar-nombre-del-sistema')
  @Section('CONTRATACION_PUBLICA', 'write')
  usarNombreDelSistema(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: any,
  ) {
    return this.service.usarNombreDelSistema(id, req.user.companyId);
  }

  @Post(':id/drive/recrear-carpeta')
  @Section('CONTRATACION_PUBLICA', 'write')
  recrearCarpeta(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.recrearCarpeta(id, req.user.companyId);
  }

  // Resumen de la vista de una entidad (contratos, documentos por resolver, historial). Es de Contratación Pública.
  @Get(':id/resumen')
  @Section('CONTRATACION_PUBLICA', 'view')
  resumen(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.resumen(id, req.user.companyId);
  }

  // Eliminar la entidad EN SU TOTALIDAD (2026-12-16). Solo Contratación Pública con permiso de escritura (más estricto que
  // archivar: es irreversible). `impacto-eliminacion` alimenta el diálogo.
  @Get(':id/impacto-eliminacion')
  @Section('CONTRATACION_PUBLICA', 'write')
  impactoEliminacion(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.eliminacion.impacto(id, req.user.companyId);
  }

  @Delete(':id')
  @Section('CONTRATACION_PUBLICA', 'write')
  eliminar(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.eliminacion.eliminar(id, req.user.companyId, { userId: req.user.userId, email: req.user.email });
  }

  @Get(':id')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA', 'RRHH'], 'view')
  findOne(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.findOne(id, req.user.companyId);
  }

  @Post()
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'write')
  create(@Body() dto: CreateEntidadDto, @Req() req: any) {
    return this.service.create(dto, req.user.companyId);
  }

  // RRHH solo EDITA datos (con escritura en RRHH y X-Modulo: RRHH); crear, archivar y eliminar siguen sin RRHH.
  @Patch(':id')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA', 'RRHH'], 'write')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateEntidadDto,
    @Req() req: any,
  ) {
    return this.service.update(id, dto, req.user.companyId);
  }
}
