import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { CustodiasClientesListaService } from './custodias-clientes-lista.service';
import {
  AgregarClienteCustodiasDto,
  EditarContactoClienteDto,
} from './dto/custodias-clientes-lista.dto';

interface AuthedRequest {
  user: { userId: number; companyId: number | null };
}

/**
 * Clientes de Custodias. Ver = mirar la lista y la ficha; escribir = agregar, quitar/restaurar y editar el
 * contacto. Nunca devuelve ni cambia datos comerciales (etapa, montos, cotizaciones, notas de ventas).
 */
// Ruta propia (no `custodias/clientes`): GET/POST `custodias/clientes` ya son el buscador del Directorio para armar guías.
@Controller('custodias-clientes')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CustodiasClientesListaController {
  constructor(private readonly service: CustodiasClientesListaService) {}

  @Get()
  @Section('OPERACIONES', 'view')
  listar(@Req() req: AuthedRequest) {
    return this.service.listar(req.user.companyId);
  }

  @Get(':salesClientId/viajes')
  @Section('OPERACIONES', 'view')
  viajes(
    @Req() req: AuthedRequest,
    @Param('salesClientId', ParseIntPipe) salesClientId: number,
  ) {
    return this.service.viajesDe(req.user.companyId, salesClientId);
  }

  @Post()
  @Section('OPERACIONES', 'write')
  agregar(@Req() req: AuthedRequest, @Body() dto: AgregarClienteCustodiasDto) {
    return this.service.agregar(req.user.companyId, req.user.userId, dto);
  }

  @Patch(':salesClientId')
  @Section('OPERACIONES', 'write')
  editarContacto(
    @Req() req: AuthedRequest,
    @Param('salesClientId', ParseIntPipe) salesClientId: number,
    @Body() dto: EditarContactoClienteDto,
  ) {
    return this.service.editarContacto(
      req.user.companyId,
      req.user.userId,
      salesClientId,
      dto,
    );
  }

  @Post(':salesClientId/quitar')
  @Section('OPERACIONES', 'write')
  quitar(
    @Req() req: AuthedRequest,
    @Param('salesClientId', ParseIntPipe) salesClientId: number,
  ) {
    return this.service.quitar(
      req.user.companyId,
      req.user.userId,
      salesClientId,
    );
  }

  @Post(':salesClientId/restaurar')
  @Section('OPERACIONES', 'write')
  restaurar(
    @Req() req: AuthedRequest,
    @Param('salesClientId', ParseIntPipe) salesClientId: number,
  ) {
    return this.service.restaurar(req.user.companyId, salesClientId);
  }
}
