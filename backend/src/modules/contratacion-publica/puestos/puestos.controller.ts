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
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { SectionAny } from '../../../common/decorators/section.decorator';
import { CPPuestosService } from './puestos.service';
import { CreatePuestoDto } from './dto/create-puesto.dto';
import { UpdatePuestoDto } from './dto/update-puesto.dto';
import { AsignarGuardiaDto } from './dto/asignar-guardia.dto';
import { CPPatronRotacionService } from './patron-rotacion.service';
import {
  PatronRotacionConfigDto,
  PreviewPatronDto,
} from './dto/patron-rotacion.dto';

@Controller('contratacion-publica/puestos')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CPPuestosController {
  constructor(
    private readonly service: CPPuestosService,
    private readonly patronRotacionService: CPPatronRotacionService,
  ) {}

  @Get()
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'view')
  findAllByContrato(
    @Query('contratoId', ParseIntPipe) contratoId: number,
    @Req() req: any,
  ) {
    return this.service.findAllByContrato(contratoId, req.user.companyId);
  }

  /** Puestos y guardias requeridos por tipo de turno (8, 12 y 24 h) de los contratos activos: bloque del Resumen de Operaciones. */
  @Get('por-turno')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'view')
  resumenPorTurno(@Req() req: any) {
    return this.service.resumenPorTurno(req.user.companyId);
  }

  /** Dónde está asignado cada guardia hoy (para avisar «ya está en otro puesto» al elegirlo). Va antes de «:id». */
  @Get('guardias-asignados')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA', 'RRHH'], 'view')
  guardiasAsignados(@Query('excluirPuestoId') excluir: string | undefined, @Req() req: any) {
    const id = Number(excluir);
    return this.service.guardiasAsignados(req.user.companyId, Number.isInteger(id) && id > 0 ? id : undefined);
  }

  /** ¿Se cruzan los horarios ya armados de este guardia entre este puesto y otro? Va antes de «:id». */
  @Get('guardias-coincidencias')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'view')
  guardiasCoincidencias(@Query('puestoId', ParseIntPipe) puestoId: number, @Query('cedula') cedula: string, @Req() req: any) {
    return this.service.coincidenciasGuardia(req.user.companyId, puestoId, String(cedula ?? '').trim());
  }

  @Get(':id')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'view')
  findOne(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.findOne(id, req.user.companyId);
  }

  @Post()
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'write')
  create(@Body() dto: CreatePuestoDto, @Req() req: any) {
    return this.service.create(dto, req.user.companyId);
  }

  @Patch(':id')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'write')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePuestoDto,
    @Req() req: any,
  ) {
    return this.service.update(id, dto, req.user.companyId);
  }

  /** Qué se pierde al eliminar el puesto (guardias, horario, armas y equipo): lo muestra el diálogo antes de pedir el nombre. */
  @Get(':id/impacto-eliminacion')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'view')
  impactoEliminacion(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.impactoEliminacion(id, req.user.companyId);
  }

  @Delete(':id')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'write')
  remove(@Param('id', ParseIntPipe) id: number, @Query('confirmar') confirmar: string | undefined, @Req() req: any) {
    return this.service.remove(id, req.user.companyId, req.user.userId, confirmar);
  }

  // RRHH también puede asignar y quitar guardias (2026-12-14), solo estas dos rutas: NO crear ni editar puestos.
  @Post(':id/guardias')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA', 'RRHH'], 'write')
  asignarGuardia(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AsignarGuardiaDto,
    @Req() req: any,
  ) {
    return this.service.asignarGuardia(id, dto, req.user.companyId, { userId: req.user.userId ?? req.user.id, origen: 'EDITAR_ASIGNAR' });
  }

  @Delete(':id/guardias/:guardiaId')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA', 'RRHH'], 'write')
  removeGuardia(
    @Param('id', ParseIntPipe) id: number,
    @Param('guardiaId', ParseIntPipe) guardiaId: number,
    @Req() req: any,
  ) {
    return this.service.removeGuardia(id, guardiaId, req.user.companyId, [], { userId: req.user.userId ?? req.user.id, origen: 'EDITAR_ASIGNAR' });
  }

  @Get(':id/patron-rotacion')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'view')
  getPatronRotacion(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.patronRotacionService.getPatron(id, req.user.companyId);
  }

  @Put(':id/patron-rotacion')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'write')
  guardarPatronRotacion(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: PatronRotacionConfigDto,
    @Req() req: any,
  ) {
    return this.patronRotacionService.guardarPatron(
      id,
      dto,
      req.user.companyId,
    );
  }

  @Post(':id/patron-rotacion/preview')
  @SectionAny(['OPERACIONES', 'CONTRATACION_PUBLICA'], 'write')
  previewPatronRotacion(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: PreviewPatronDto,
    @Req() req: any,
  ) {
    return this.patronRotacionService.preview(id, dto, req.user.companyId);
  }
}
