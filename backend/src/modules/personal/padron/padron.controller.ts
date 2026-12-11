import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { Section, SectionAny } from '../../../common/decorators/section.decorator';
import { MovimientoPersonalService } from '../services/movimiento-personal.service';
import { PadronService } from './padron.service';
import { PadronCoreService } from './padron-core.service';
import { PadronDashboardService } from './padron-dashboard.service';
import { PadronPuestosService } from './padron-puestos.service';
import { DriveLecturaService } from './drive-lectura.service';

interface AuthedRequest {
  user: { userId: number; email: string; role: string; companyId: number };
}

/**
 * Padrón único de personal (RRHH es el dueño). Ver = leer; escribir = altas, cambios, salidas, catálogos y lectura de Drive.
 * Operaciones usa el mismo listado por `operaciones/guardias-listado` (misma tabla). Las rutas fijas van ANTES de `:id`.
 *
 * Alta y edición de una persona (2026-12-11): UN solo formulario y UN solo servicio para RRHH, Operaciones y Custodias.
 * Las rutas que usa ese formulario (`persona`, `cargos`, crear, editar y poner cédula) mandan con el permiso del módulo desde
 * donde se abre (cabecera X-Modulo, ver sectionParaPeticion); sin cabecera, con el de RRHH.
 */
const PERSONA_SECCIONES = ['RRHH', 'OPERACIONES', 'CUSTODIAS'];

@Controller('personal/padron')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class PadronController {
  constructor(
    private readonly padron: PadronService,
    private readonly core: PadronCoreService,
    private readonly dashboard: PadronDashboardService,
    private readonly puestos: PadronPuestosService,
    private readonly lectura: DriveLecturaService,
    private readonly movimientos: MovimientoPersonalService,
  ) {}

  private actor(req: AuthedRequest) {
    return { userId: req.user.userId, companyId: req.user.companyId };
  }

  // ── Listado ──
  @Get() @Section('RRHH', 'view')
  listar(@Req() req: AuthedRequest) {
    return this.padron.listar(req.user.companyId);
  }

  /** Una persona por id o por clave (`?id=12` o `?clave=0912345678`): para abrir su ficha desde cualquier pantalla. */
  @Get('persona') @SectionAny(PERSONA_SECCIONES, 'view')
  persona(@Req() req: AuthedRequest, @Query('id') id?: string, @Query('clave') clave?: string) {
    const n = id !== undefined && /^\d+$/.test(id) ? Number(id) : null;
    return this.padron.obtener(req.user.companyId, n, clave?.trim() || null);
  }

  /** Poner la cédula a quien aún no la tiene (desde su ficha). Misma lógica que el antiguo botón «Poner cédula»; ver PadronService.ponerCedula. */
  @Post(':id/cedula') @HttpCode(200) @SectionAny(PERSONA_SECCIONES, 'write')
  ponerCedula(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() b: Record<string, unknown>) {
    return this.padron.ponerCedula(this.actor(req), id, b?.cedula);
  }

  @Post() @SectionAny(PERSONA_SECCIONES, 'write')
  crear(@Req() req: AuthedRequest, @Body() b: Record<string, unknown>) {
    return this.padron.crear(this.actor(req), b ?? {});
  }

  // ── Dashboard ──
  /** Reparto de PUESTOS (no de personas): por turno, provincia, contrato, entidad y tipo de negocio, con guardias requeridos frente a asignados. */
  @Get('dashboard/puestos') @Section('RRHH', 'view')
  repartoPuestos(@Req() req: AuthedRequest) {
    return this.puestos.reparto(req.user.companyId);
  }

  @Get('dashboard') @Section('RRHH', 'view')
  verDashboard(@Req() req: AuthedRequest, @Query('mes') mes?: string) {
    return this.dashboard.dashboard(req.user.companyId, mes);
  }

  // ── Catálogos: motivos de salida y cargo → área ──
  @Get('motivos-salida') @Section('RRHH', 'view')
  motivos(@Req() req: AuthedRequest) {
    return this.core.listarMotivos(req.user.companyId);
  }
  @Post('motivos-salida') @Section('RRHH', 'write')
  crearMotivo(@Req() req: AuthedRequest, @Body() b: Record<string, unknown>) {
    return this.core.crearMotivo(req.user.companyId, b ?? {});
  }
  @Patch('motivos-salida/:id') @Section('RRHH', 'write')
  editarMotivo(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() b: Record<string, unknown>) {
    return this.core.editarMotivo(req.user.companyId, id, b ?? {});
  }
  @Delete('motivos-salida/:id') @Section('RRHH', 'write')
  quitarMotivo(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.core.quitarMotivo(req.user.companyId, id);
  }

  @Get('cargos') @SectionAny(PERSONA_SECCIONES, 'view')
  cargos(@Req() req: AuthedRequest) {
    return this.core.listarCargos(req.user.companyId);
  }
  @Post('cargos') @Section('RRHH', 'write')
  crearCargo(@Req() req: AuthedRequest, @Body() b: Record<string, unknown>) {
    return this.core.crearCargo(req.user.companyId, b ?? {});
  }
  @Patch('cargos/:id') @Section('RRHH', 'write')
  editarCargo(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() b: Record<string, unknown>) {
    return this.core.editarCargo(req.user.companyId, id, b ?? {});
  }
  @Delete('cargos/:id') @Section('RRHH', 'write')
  quitarCargo(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.core.quitarCargo(req.user.companyId, id);
  }

  // ── Conflictos de la unión con los datos de RRHH ──
  @Get('conflictos') @Section('RRHH', 'view')
  conflictos(@Req() req: AuthedRequest, @Query('todos') todos?: string) {
    return this.padron.listarConflictos(req.user.companyId, todos === 'true');
  }
  @Patch('conflictos/:id') @Section('RRHH', 'write')
  marcarConflicto(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() b: Record<string, unknown>) {
    return this.padron.marcarConflicto(req.user.companyId, id, b?.resuelto !== false);
  }
  /** Vuelve a unir las carpetas de RRHH con el padrón (idempotente). */
  @Post('unir') @HttpCode(200) @Section('RRHH', 'write')
  unir(@Req() req: AuthedRequest) {
    return this.padron.migrarEmpresa(req.user.companyId);
  }

  // ── Lectura de Drive (solo lectura) ──
  @Get('drive/estado') @Section('RRHH', 'view')
  estadoLectura(@Req() req: AuthedRequest) {
    return this.lectura.estado(req.user.companyId);
  }
  /** Qué está bien y qué no en lo último leído: con/sin carpeta e inconsistencias, agrupadas. */
  @Get('drive/detalle') @Section('RRHH', 'view')
  detalleLectura(@Req() req: AuthedRequest) {
    return this.lectura.detalle(req.user.companyId);
  }
  @Post('drive/leer') @HttpCode(200) @Section('RRHH', 'write')
  leerDrive(@Req() req: AuthedRequest, @Body() b: Record<string, unknown>) {
    return this.lectura.iniciar(req.user.companyId, req.user.userId, b?.completa === true);
  }

  // ── Una persona ──
  @Patch(':id') @SectionAny(PERSONA_SECCIONES, 'write')
  editar(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() b: Record<string, unknown>) {
    return this.padron.editar(this.actor(req), id, b ?? {});
  }

  /**
   * Salida con fecha real y motivo. Deja a la persona fuera del padrón y abre el movimiento de salida (la lista de
   * sistemas por dar de baja: IESS, SUT…), igual que antes; devuelve su id para abrirlo.
   */
  @Post(':id/salida') @HttpCode(200) @Section('RRHH', 'write')
  async salida(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() b: Record<string, unknown>) {
    const r = await this.padron.registrarSalida(req.user.companyId, id, b ?? {});
    const movimiento = await this.movimientos.crearSalida({
      cedula: r.persona.claveRrhh ?? r.persona.cedula ?? `ID-P${r.persona.id}`,
      nombreGuardia: r.persona.nombre,
      companyId: req.user.companyId,
      userId: req.user.userId,
      origen: 'PADRON_SALIDA',
    });
    return { ok: true, movimientoId: movimiento.id };
  }

  @Post(':id/reactivar') @HttpCode(200) @Section('RRHH', 'write')
  reactivar(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.padron.reactivar(req.user.companyId, id);
  }
}
