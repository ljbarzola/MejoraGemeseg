import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Section } from '../../common/decorators/section.decorator';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { CustodiasPortalAccesosService } from './custodias-portal-accesos.service';
import { CrearAccesoPortalDto } from './dto/custodias-portal.dto';

interface AuthedRequest {
  user: { userId: number; companyId: number | null };
}

/**
 * Accesos de los clientes al portal, desde «Custodias › Clientes». Ver = mirar la lista; escribir = crear, reenviar el
 * enlace, activar y desactivar (permisos de OPERACIONES). Sin empresa (super admin) no hay clientes que gestionar.
 */
@Controller('custodias-clientes/:salesClientId/accesos')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CustodiasPortalAccesosController {
  constructor(private readonly accesos: CustodiasPortalAccesosService) {}

  private empresa(req: AuthedRequest): number {
    // Super admin (sin empresa): ningún cliente le pertenece, así que no hay nada que listar ni crear.
    return req.user.companyId ?? -1;
  }

  @Get()
  @Section('OPERACIONES', 'view')
  listar(
    @Req() req: AuthedRequest,
    @Param('salesClientId', ParseIntPipe) salesClientId: number,
  ) {
    return this.accesos.listar(this.empresa(req), salesClientId);
  }

  @Post()
  @Section('OPERACIONES', 'write')
  crear(
    @Req() req: AuthedRequest,
    @Param('salesClientId', ParseIntPipe) salesClientId: number,
    @Body() dto: CrearAccesoPortalDto,
  ) {
    return this.accesos.crear(
      this.empresa(req),
      req.user.userId,
      salesClientId,
      dto,
    );
  }

  @Post(':accesoId/reenviar')
  @HttpCode(200)
  @Section('OPERACIONES', 'write')
  reenviar(
    @Req() req: AuthedRequest,
    @Param('salesClientId', ParseIntPipe) salesClientId: number,
    @Param('accesoId', ParseIntPipe) accesoId: number,
  ) {
    return this.accesos.reenviar(this.empresa(req), salesClientId, accesoId);
  }

  @Post(':accesoId/desactivar')
  @HttpCode(200)
  @Section('OPERACIONES', 'write')
  desactivar(
    @Req() req: AuthedRequest,
    @Param('salesClientId', ParseIntPipe) salesClientId: number,
    @Param('accesoId', ParseIntPipe) accesoId: number,
  ) {
    return this.accesos.desactivar(
      this.empresa(req),
      req.user.userId,
      salesClientId,
      accesoId,
    );
  }

  @Post(':accesoId/activar')
  @HttpCode(200)
  @Section('OPERACIONES', 'write')
  activar(
    @Req() req: AuthedRequest,
    @Param('salesClientId', ParseIntPipe) salesClientId: number,
    @Param('accesoId', ParseIntPipe) accesoId: number,
  ) {
    return this.accesos.activar(this.empresa(req), salesClientId, accesoId);
  }
}
