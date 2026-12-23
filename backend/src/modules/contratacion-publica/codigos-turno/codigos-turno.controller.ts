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
import { Section } from '../../../common/decorators/section.decorator';
import { CPCodigosTurnoService } from './codigos-turno.service';
import { CreateCodigoTurnoDto } from './dto/create-codigo-turno.dto';
import { UpdateCodigoTurnoDto } from './dto/update-codigo-turno.dto';

@Controller('contratacion-publica/codigos-turno')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CPCodigosTurnoController {
  constructor(private readonly service: CPCodigosTurnoService) {}

  @Get()
  @Section('OPERACIONES', 'view')
  findAll(@Req() req: any) {
    return this.service.findAll(req.user.companyId);
  }

  @Post()
  @Section('OPERACIONES', 'write')
  create(@Body() dto: CreateCodigoTurnoDto, @Req() req: any) {
    return this.service.create(dto, req.user.companyId);
  }

  @Patch(':id')
  @Section('OPERACIONES', 'write')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCodigoTurnoDto,
    @Req() req: any,
  ) {
    return this.service.update(id, dto, req.user.companyId);
  }

  // Dónde se usa el código (alimenta el aviso de «Eliminar»). Antes de `:id` por claridad; solo lectura.
  @Get(':id/uso')
  @Section('OPERACIONES', 'view')
  uso(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.uso(id, req.user.companyId);
  }

  // `?reemplazarPor=<id>`: si algún horario usa el código, pasa a ese otro antes de borrar.
  @Delete(':id')
  @Section('OPERACIONES', 'write')
  remove(@Param('id', ParseIntPipe) id: number, @Query('reemplazarPor') reemplazarPor: string | undefined, @Req() req: any) {
    const n = reemplazarPor ? Number(reemplazarPor) : null;
    return this.service.remove(id, req.user.companyId, n && Number.isInteger(n) ? n : null);
  }
}
