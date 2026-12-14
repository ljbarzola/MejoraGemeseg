import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { SectionAny } from '../../../common/decorators/section.decorator';
import { GuardiasListadoService } from './guardias-listado.service';

interface AuthedRequest {
  user: { userId: number; email: string; role: string; companyId: number };
}

/**
 * Listado propio de guardias de Operaciones y Custodias (2026-12-08). Ver = leer la lista y las opciones de los
 * selectores; escribir = bajas, reactivar y traer de puestos y viajes.
 */
@Controller('operaciones/guardias-listado')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class GuardiasListadoController {
  constructor(private readonly service: GuardiasListadoService) {}

  private actor(req: AuthedRequest) {
    return { userId: req.user.userId, companyId: req.user.companyId };
  }

  @Get() @SectionAny(['OPERACIONES', 'CUSTODIAS'], 'view')
  lista(@Req() req: AuthedRequest) { return this.service.lista(req.user.companyId); }

  // `opciones` también lo usa el formulario de puestos del contrato, que se abre desde Contratación Pública.
  @Get('opciones') @SectionAny(['OPERACIONES', 'CUSTODIAS', 'CONTRATACION_PUBLICA', 'RRHH'], 'view')
  opciones(@Req() req: AuthedRequest) { return this.service.opciones(req.user.companyId); }

  // Motivos de salida: el catálogo es de RRHH (Configuración); Operaciones lo lee para dar de baja con motivo.
  @Get('motivos-salida') @SectionAny(['OPERACIONES', 'CUSTODIAS'], 'view')
  motivos(@Req() req: AuthedRequest) { return this.service.motivosSalida(req.user.companyId); }

  @Post('sembrar') @HttpCode(200) @SectionAny(['OPERACIONES', 'CUSTODIAS'], 'write')
  sembrar(@Req() req: AuthedRequest) { return this.service.sembrar(this.actor(req)); }

  @Post(':id/baja') @HttpCode(200) @SectionAny(['OPERACIONES', 'CUSTODIAS'], 'write')
  baja(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number, @Body() b: Record<string, unknown>) { return this.service.darDeBaja(this.actor(req), id, b ?? {}); }

  @Post(':id/reactivar') @HttpCode(200) @SectionAny(['OPERACIONES', 'CUSTODIAS'], 'write')
  reactivar(@Req() req: AuthedRequest, @Param('id', ParseIntPipe) id: number) { return this.service.reactivar(req.user.companyId, id); }
}
