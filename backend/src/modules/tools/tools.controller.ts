import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Req,
  ParseIntPipe,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { ToolsService } from './tools.service';
import { CreateToolDto } from './dto/create-tool.dto';
import { AssignToolDto } from './dto/assign-tool.dto';
import { UpdateAssignmentDto } from './dto/update-assignment.dto';
import { CreateLicenciaDto, UpdateLicenciaDto } from './dto/licencia-renovacion.dto';

// Herramientas es una sub-pantalla de Sistemas (/sistemas/herramientas), no una
// sección propia: se gatea con SISTEMAS igual que Agentes y Soporte (decisión
// 2026-10-06). Antes exigía rol ADMIN a secas, y quien tenía Sistemas sin ser
// admin entraba a la pantalla y recibía 403 en todos sus datos.
@Controller('tools')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class ToolsController {
  constructor(private readonly toolsService: ToolsService) {}

  @Get()
  @Section('SISTEMAS', 'view')
  findAllTools(@Req() req: any) {
    return this.toolsService.findAllTools(req.user);
  }

  @Post()
  @Section('SISTEMAS', 'write')
  createTool(@Body() dto: CreateToolDto) {
    return this.toolsService.createTool(dto);
  }

  @Delete(':id')
  @Section('SISTEMAS', 'write')
  removeTool(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.toolsService.removeTool(id, req.user);
  }

  // Licencias con fecha de renovación (p. ej. el software contable). Van antes de ':id' para no confundirse con él.
  @Get('licencias')
  @Section('SISTEMAS', 'view')
  listarLicencias(@Req() req: any) {
    return this.toolsService.listarLicencias(req.user);
  }

  @Post('licencias')
  @Section('SISTEMAS', 'write')
  crearLicencia(@Body() dto: CreateLicenciaDto, @Req() req: any) {
    return this.toolsService.crearLicencia(dto, req.user);
  }

  @Patch('licencias/:id')
  @Section('SISTEMAS', 'write')
  actualizarLicencia(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateLicenciaDto,
    @Req() req: any,
  ) {
    return this.toolsService.actualizarLicencia(id, dto, req.user);
  }

  @Delete('licencias/:id')
  @Section('SISTEMAS', 'write')
  eliminarLicencia(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.toolsService.eliminarLicencia(id, req.user);
  }

  @Get('assignments')
  @Section('SISTEMAS', 'view')
  findAllAssignments(
    @Req() req: any,
    @Query('tool') toolFilter?: string,
    @Query('user') userFilter?: string,
  ) {
    return this.toolsService.findAllAssignments(
      req.user,
      toolFilter,
      userFilter,
    );
  }

  @Get('users')
  @Section('SISTEMAS', 'view')
  getUsersWithTools(@Req() req: any) {
    return this.toolsService.getUsersWithTools(req.user);
  }

  @Post('assign')
  @Section('SISTEMAS', 'write')
  assignTool(@Body() dto: AssignToolDto, @Req() req: any) {
    return this.toolsService.assignTool(dto, req.user, req.user.userId);
  }

  @Patch('assign/:id')
  @Section('SISTEMAS', 'write')
  updateAssignment(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateAssignmentDto,
    @Req() req: any,
  ) {
    return this.toolsService.updateAssignment(
      id,
      dto,
      req.user,
      req.user.userId,
    );
  }

  @Delete('assign/:id')
  @Section('SISTEMAS', 'write')
  removeAssignment(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.toolsService.removeAssignment(id, req.user, req.user.userId);
  }

  @Get('assign/:id/audit')
  @Section('SISTEMAS', 'view')
  getAuditLog(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.toolsService.getAuditLog(id, req.user);
  }
}
