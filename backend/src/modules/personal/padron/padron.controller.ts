import { BadRequestException, Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseIntPipe, Patch, Post, Query, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { Section, SectionAny } from '../../../common/decorators/section.decorator';
import { MovimientoPersonalService } from '../services/movimiento-personal.service';
import { PadronService } from './padron.service';
import { PadronCoreService } from './padron-core.service';
import { PadronDashboardService } from './padron-dashboard.service';
import { PadronPerfilService } from './padron-perfil.service';
import { PadronPuestosService } from './padron-puestos.service';
import { DriveLecturaService } from './drive-lectura.service';
import { PadronPuestosFichaService } from './padron-puestos-ficha.service';
import { FilaEntrada, PadronImportarService } from './padron-importar.service';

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
/** Quien solo consulta la ficha (Contratación Pública abre la ficha desde sus pantallas, sin poder cambiar nada). */
const PERSONA_VER = [...PERSONA_SECCIONES, 'CONTRATACION_PUBLICA'];
/** Poner o quitar puestos desde la ficha: escritura de RRHH u Operaciones según el módulo desde donde se abre. */
const PUESTOS_FICHA_SECCIONES = ['RRHH', 'OPERACIONES'];

@Controller('personal/padron')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class PadronController {
  constructor(
    private readonly padron: PadronService,
    private readonly core: PadronCoreService,
    private readonly dashboard: PadronDashboardService,
    private readonly perfil: PadronPerfilService,
    private readonly puestos: PadronPuestosService,
    private readonly lectura: DriveLecturaService,
    private readonly puestosFicha: PadronPuestosFichaService,
    private readonly movimientos: MovimientoPersonalService,
    private readonly importar: PadronImportarService,
  ) {}

  private actor(req: AuthedRequest) {
    return { userId: req.user.userId, companyId: req.user.companyId };
  }

  // ── Importar desde Excel (RRHH escribe; nada de esto toca Drive) ──
  /** Paso 1 y 2: lee el archivo (varias hojas, columnas en cualquier orden) y propone qué es cada columna. */
  @Post('importar/analizar') @HttpCode(200) @Section('RRHH', 'write')
  @UseInterceptors(FileInterceptor('archivo', { storage: memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } }))
  analizarImportacion(@Req() req: AuthedRequest, @UploadedFile() archivo?: { buffer: Buffer; originalname: string }) {
    return this.importar.analizar(this.actor(req), archivo);
  }

  /** Paso 3: arma el borrador con las hojas y el emparejamiento elegidos (estado de cada fila, errores, duplicados). */
  @Post('importar/borrador') @HttpCode(200) @Section('RRHH', 'write')
  borradorImportacion(@Req() req: AuthedRequest, @Body() b: { hojas?: { nombre: string; mapa: (string | null)[]; filas: { fila: number; celdas: string[] }[] }[] }) {
    return this.importar.borrador(this.actor(req), b?.hojas ?? []);
  }

  /** Vuelve a revisar el borrador tras editar celdas, excluir filas o cambiar la acción de las que ya existen. */
  @Post('importar/revisar') @HttpCode(200) @Section('RRHH', 'write')
  async revisarImportacion(@Req() req: AuthedRequest, @Body() b: { filas?: FilaEntrada[] }) {
    if (!Array.isArray(b?.filas)) throw new BadRequestException('No hay filas para revisar.');
    return { filas: await this.importar.revisar(this.actor(req), b.filas) };
  }

  /** Paso 4: crea y actualiza las fichas en masa (por lotes) y devuelve el resumen. */
  @Post('importar/crear') @HttpCode(200) @Section('RRHH', 'write')
  crearImportacion(@Req() req: AuthedRequest, @Body() b: { filas?: FilaEntrada[]; guardarGrupo?: boolean }) {
    if (!Array.isArray(b?.filas)) throw new BadRequestException('No hay filas para crear.');
    return this.importar.crear(this.actor(req), b.filas, b.guardarGrupo !== false);
  }

  // ── Listado ──
  @Get() @Section('RRHH', 'view')
  listar(@Req() req: AuthedRequest) {
    return this.padron.listar(req.user.companyId);
  }

  /** Una persona por id o por clave (`?id=12` o `?clave=0912345678`): para abrir su ficha desde cualquier pantalla. */
  @Get('persona') @SectionAny(PERSONA_VER, 'view')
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

  // ── Puestos de una persona (ficha): RRHH y Operaciones ponen y quitan; Custodias y Contratación Pública solo ven ──
  /** Entidades → contratos activos → puestos, para el botón «Asignar puesto». */
  @Get('puestos-asignables') @SectionAny(PERSONA_VER, 'view')
  puestosAsignables(@Req() req: AuthedRequest) {
    return this.puestosFicha.asignables(req.user.companyId);
  }

  /** Periodos de la persona en la empresa (ingresos y salidas; los reingresos suman uno), con su primer ingreso. */
  @Get(':id/periodos') @SectionAny(PERSONA_VER, 'view')
  periodos(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.padron.periodos(req.user.companyId, id);
  }

  /** Historial de puestos de la persona (también lo ve Contratación Pública y Custodias: es solo lectura). */
  @Get(':id/historial-puestos') @SectionAny(PERSONA_VER, 'view')
  historialPuestos(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.puestosFicha.historial(req.user.companyId, id);
  }

  // Corregir o cargar el pasado: las fechas de una fila, un puesto pasado a mano y borrar uno anotado a mano.
  @Post(':id/historial-puestos') @HttpCode(200) @SectionAny(PUESTOS_FICHA_SECCIONES, 'write')
  agregarHistorial(@Req() req: AuthedRequest, @Headers('x-modulo') modulo: string | undefined, @Param('id', ParseIntPipe) id: number, @Body() b: Record<string, unknown>) {
    PadronPuestosFichaService.moduloDeEscritura(modulo);
    return this.puestosFicha.agregarFila(this.actor(req), id, b ?? {});
  }

  @Patch(':id/historial-puestos/:filaId') @SectionAny(PUESTOS_FICHA_SECCIONES, 'write')
  editarHistorial(
    @Req() req: AuthedRequest, @Headers('x-modulo') modulo: string | undefined,
    @Param('id', ParseIntPipe) id: number, @Param('filaId', ParseIntPipe) filaId: number, @Body() b: Record<string, unknown>,
  ) {
    PadronPuestosFichaService.moduloDeEscritura(modulo);
    return this.puestosFicha.editarFila(this.actor(req), id, filaId, b ?? {});
  }

  @Delete(':id/historial-puestos/:filaId') @SectionAny(PUESTOS_FICHA_SECCIONES, 'write')
  borrarHistorial(
    @Req() req: AuthedRequest, @Headers('x-modulo') modulo: string | undefined,
    @Param('id', ParseIntPipe) id: number, @Param('filaId', ParseIntPipe) filaId: number,
  ) {
    PadronPuestosFichaService.moduloDeEscritura(modulo);
    return this.puestosFicha.borrarFila(this.actor(req), id, filaId);
  }

  @Post(':id/puestos') @HttpCode(200) @SectionAny(PUESTOS_FICHA_SECCIONES, 'write')
  asignarPuesto(
    @Req() req: AuthedRequest,
    @Headers('x-modulo') modulo: string | undefined,
    @Param('id', ParseIntPipe) id: number,
    @Body() b: Record<string, unknown>,
  ) {
    const m = PadronPuestosFichaService.moduloDeEscritura(modulo);
    const puestoId = Number(b?.puestoId);
    if (!Number.isInteger(puestoId) || puestoId <= 0) throw new BadRequestException('Elige el puesto.');
    return this.puestosFicha.asignar(this.actor(req), m, id, puestoId, typeof b?.desde === 'string' && b.desde.trim() ? b.desde : undefined);
  }

  /** Antes de quitar: cuántos turnos de hoy en adelante tiene en ese puesto (para el diálogo de confirmación). */
  @Get(':id/puestos/:asignacionId/aviso-quitar') @SectionAny(PUESTOS_FICHA_SECCIONES, 'write')
  avisoQuitarPuesto(
    @Req() req: AuthedRequest,
    @Headers('x-modulo') modulo: string | undefined,
    @Param('id', ParseIntPipe) id: number,
    @Param('asignacionId', ParseIntPipe) asignacionId: number,
  ) {
    PadronPuestosFichaService.moduloDeEscritura(modulo);
    return this.puestosFicha.avisoQuitar(this.actor(req), id, asignacionId);
  }

  @Delete(':id/puestos/:asignacionId') @SectionAny(PUESTOS_FICHA_SECCIONES, 'write')
  quitarPuesto(
    @Req() req: AuthedRequest,
    @Headers('x-modulo') modulo: string | undefined,
    @Param('id', ParseIntPipe) id: number,
    @Param('asignacionId', ParseIntPipe) asignacionId: number,
    @Query('hasta') hasta?: string,
  ) {
    const m = PadronPuestosFichaService.moduloDeEscritura(modulo);
    return this.puestosFicha.quitar(this.actor(req), m, id, asignacionId, typeof hasta === 'string' && hasta.trim() ? hasta : undefined);
  }

  // ── Dashboard ──
  /** Reparto de PUESTOS (no de personas): por turno, provincia, contrato, entidad y tipo de negocio, con guardias requeridos frente a asignados. */
  @Get('dashboard/puestos') @Section('RRHH', 'view')
  repartoPuestos(@Req() req: AuthedRequest) {
    return this.puestos.reparto(req.user.companyId);
  }

  /** Reportes de RRHH: perfil del personal (sexo, edad, antigüedad…) y altas y salidas por mes. Filtros: estado, entidad, provincia, año. */
  @Get('dashboard/perfil') @Section('RRHH', 'view')
  verPerfil(@Req() req: AuthedRequest, @Query('estado') estado?: string, @Query('entidad') entidad?: string, @Query('provincia') provincia?: string, @Query('anio') anio?: string) {
    return this.perfil.perfil(req.user.companyId, { estado, entidad, provincia, anio });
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

  @Get('cargos') @SectionAny(PERSONA_VER, 'view')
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
    const movimiento = await this.movimientos.crearSalidaDePadron(req.user.companyId, req.user.userId, r.persona);
    return { ok: true, movimientoId: movimiento.id };
  }

  /** Reingreso: abre un periodo laboral nuevo desde `fecha` (hoy si no viene) y conserva la salida anterior. */
  @Post(':id/reactivar') @HttpCode(200) @Section('RRHH', 'write')
  reactivar(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() b?: Record<string, unknown>) {
    return this.padron.reactivar(req.user.companyId, id, b?.fecha);
  }
}
