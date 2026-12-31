import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { randomUUID } from 'crypto';
import { Section } from '../../common/decorators/section.decorator';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { CentralDatosService } from './central-datos.service';
import { CentralEventosService } from './central-eventos.service';
import { CentralSenalesService } from './central-senales.service';
import {
  CatalogoDto,
  CerrarDto,
  CerrarVariosDto,
  CodigoDto,
  CuentaDto,
  LlamadaDto,
  ComentarioDto,
  MotivoDto,
  RecategorizarDto,
  SenalEjemploDto,
  TiemposDto,
  VariosDto,
} from './dto/central.dto';
import type { UsuarioCentral } from './central.types';

interface Peticion {
  user: { userId: number; role: string; companyId: number | null };
}

/** El botón de ejemplo solo existe fuera de producción (K_SERVICE lo pone Cloud Run). */
export const ejemploDisponible = () =>
  process.env.NODE_ENV !== 'production' && !process.env.K_SERVICE;

@Controller('central')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CentralController {
  constructor(
    private readonly eventos: CentralEventosService,
    private readonly senales: CentralSenalesService,
    private readonly datos: CentralDatosService,
  ) {}

  private usuario(req: Peticion): UsuarioCentral {
    if (!req.user.companyId)
      throw new BadRequestException(
        'La Central se usa desde la cuenta de una empresa.',
      );
    return {
      userId: req.user.userId,
      role: req.user.role,
      companyId: req.user.companyId,
    };
  }

  private empresa(req: Peticion): number {
    return this.usuario(req).companyId;
  }

  /** Cuentas y configuración: además de «Escribir», hay que ser administrador o supervisor de la Central. */
  private async exigirSupervisor(req: Peticion): Promise<UsuarioCentral> {
    const user = this.usuario(req);
    if (!(await this.senales.puedeConfigurar(user))) {
      throw new ForbiddenException(
        'Solo un supervisor de la Central o un administrador puede hacer este cambio.',
      );
    }
    return user;
  }

  // ───────────── Eventos ─────────────

  @Get('bandeja')
  @Section('CENTRAL', 'view')
  async bandeja(@Req() req: Peticion) {
    return {
      ...(await this.eventos.bandeja(this.usuario(req))),
      ejemploDisponible: ejemploDisponible(),
    };
  }

  @Get('resumen')
  @Section('CENTRAL', 'view')
  resumen(@Req() req: Peticion, @Query('dias') dias?: string) {
    const n = Number(dias);
    return this.eventos.resumen(
      this.empresa(req),
      [1, 7, 30].includes(n) ? n : 7,
    );
  }

  @Get('supervision')
  @Section('CENTRAL', 'view')
  supervision(@Req() req: Peticion) {
    return this.eventos.supervision(this.empresa(req));
  }

  @Get('eventos/:id')
  @Section('CENTRAL', 'view')
  detalle(@Req() req: Peticion, @Param('id', ParseIntPipe) id: number) {
    return this.eventos.detalle(this.empresa(req), id);
  }

  @Post('eventos/:id/tomar')
  @HttpCode(200)
  @Section('CENTRAL', 'write')
  tomar(@Req() req: Peticion, @Param('id', ParseIntPipe) id: number) {
    return this.eventos.tomar(this.usuario(req), id);
  }

  @Post('eventos/:id/llamadas')
  @Section('CENTRAL', 'write')
  llamada(
    @Req() req: Peticion,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: LlamadaDto,
  ) {
    return this.eventos.llamada(this.usuario(req), id, dto);
  }

  @Post('eventos/:id/espera')
  @HttpCode(200)
  @Section('CENTRAL', 'write')
  espera(
    @Req() req: Peticion,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: MotivoDto,
  ) {
    return this.eventos.espera(this.usuario(req), id, dto.motivo);
  }

  @Post('eventos/:id/soltar')
  @HttpCode(200)
  @Section('CENTRAL', 'write')
  soltar(
    @Req() req: Peticion,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: MotivoDto,
  ) {
    return this.eventos.soltar(this.usuario(req), id, dto.motivo);
  }

  @Post('eventos/:id/cerrar')
  @HttpCode(200)
  @Section('CENTRAL', 'write')
  cerrar(
    @Req() req: Peticion,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CerrarDto,
  ) {
    return this.eventos.cerrar(this.usuario(req), id, dto);
  }

  @Post('eventos/:id/recategorizar')
  @HttpCode(200)
  @Section('CENTRAL', 'write')
  recategorizar(
    @Req() req: Peticion,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: RecategorizarDto,
  ) {
    return this.eventos.recategorizar(this.usuario(req), id, dto);
  }

  @Post('eventos/:id/comentarios')
  @HttpCode(200)
  @Section('CENTRAL', 'write')
  comentar(
    @Req() req: Peticion,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ComentarioDto,
  ) {
    return this.eventos.comentar(this.usuario(req), id, dto.comentario);
  }

  @Post('eventos-varios/tomar')
  @HttpCode(200)
  @Section('CENTRAL', 'write')
  tomarVarios(@Req() req: Peticion, @Body() dto: VariosDto) {
    return this.eventos.tomarVarios(this.usuario(req), dto.ids);
  }

  @Post('eventos-varios/cerrar')
  @HttpCode(200)
  @Section('CENTRAL', 'write')
  cerrarVarios(@Req() req: Peticion, @Body() dto: CerrarVariosDto) {
    return this.eventos.cerrarVarios(this.usuario(req), dto);
  }

  // ───────────── Señales ─────────────

  @Get('senales')
  @Section('CENTRAL', 'view')
  listarSenales(@Req() req: Peticion) {
    return this.senales.listar(this.empresa(req));
  }

  @Post('senales/ejemplo')
  @Section('CENTRAL', 'write')
  ejemplo(@Req() req: Peticion, @Body() dto: SenalEjemploDto) {
    if (!ejemploDisponible())
      throw new ForbiddenException(
        'Las alarmas de ejemplo no existen en producción.',
      );
    return this.senales.recibir(this.empresa(req), {
      cuenta: dto.cuenta,
      codigo: dto.codigo,
      zona: dto.zona,
      hora: new Date(),
      origen: 'EJEMPLO',
      idExterno: randomUUID(),
    });
  }

  // ───────────── Cuentas ─────────────

  @Get('cuentas')
  @Section('CENTRAL', 'view')
  cuentas(@Req() req: Peticion) {
    return this.datos.cuentas(this.empresa(req));
  }

  @Get('clientes')
  @Section('CENTRAL', 'view')
  clientes(@Req() req: Peticion) {
    return this.datos.clientes(this.empresa(req));
  }

  @Get('clientes/:id/contratos')
  @Section('CENTRAL', 'view')
  contratosDeCliente(
    @Req() req: Peticion,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.datos.contratosDeCliente(this.empresa(req), id);
  }

  @Get('cuentas/:id/bitacora')
  @Section('CENTRAL', 'view')
  bitacora(@Req() req: Peticion, @Param('id', ParseIntPipe) id: number) {
    return this.datos.bitacora(this.empresa(req), id);
  }

  @Post('cuentas')
  @Section('CENTRAL', 'write')
  async crearCuenta(@Req() req: Peticion, @Body() dto: CuentaDto) {
    return this.datos.guardarCuenta(await this.exigirSupervisor(req), dto);
  }

  @Put('cuentas/:id')
  @Section('CENTRAL', 'write')
  async editarCuenta(
    @Req() req: Peticion,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CuentaDto,
  ) {
    return this.datos.guardarCuenta(await this.exigirSupervisor(req), dto, id);
  }

  // ───────────── Configuración ─────────────

  @Get('config')
  @Section('CENTRAL', 'view')
  config(@Req() req: Peticion) {
    return this.datos.config(this.empresa(req));
  }

  @Post('codigos')
  @Section('CENTRAL', 'write')
  async crearCodigo(@Req() req: Peticion, @Body() dto: CodigoDto) {
    return this.datos.guardarCodigo(
      (await this.exigirSupervisor(req)).companyId,
      dto,
    );
  }

  @Put('codigos/:id')
  @Section('CENTRAL', 'write')
  async editarCodigo(
    @Req() req: Peticion,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CodigoDto,
  ) {
    return this.datos.guardarCodigo(
      (await this.exigirSupervisor(req)).companyId,
      dto,
      id,
    );
  }

  @Delete('codigos/:id')
  @Section('CENTRAL', 'write')
  async borrarCodigo(
    @Req() req: Peticion,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.datos.borrarCodigo(
      (await this.exigirSupervisor(req)).companyId,
      id,
    );
  }

  @Post('catalogos')
  @Section('CENTRAL', 'write')
  async crearCatalogo(@Req() req: Peticion, @Body() dto: CatalogoDto) {
    return this.datos.guardarCatalogo(
      (await this.exigirSupervisor(req)).companyId,
      dto,
    );
  }

  @Put('catalogos/:id')
  @Section('CENTRAL', 'write')
  async editarCatalogo(
    @Req() req: Peticion,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CatalogoDto,
  ) {
    return this.datos.guardarCatalogo(
      (await this.exigirSupervisor(req)).companyId,
      dto,
      id,
    );
  }

  @Delete('catalogos/:id')
  @Section('CENTRAL', 'write')
  async borrarCatalogo(
    @Req() req: Peticion,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.datos.borrarCatalogo(
      (await this.exigirSupervisor(req)).companyId,
      id,
    );
  }

  @Put('tiempos')
  @Section('CENTRAL', 'write')
  async tiempos(@Req() req: Peticion, @Body() dto: TiemposDto) {
    return this.datos.guardarTiempos(await this.exigirSupervisor(req), dto);
  }
}
