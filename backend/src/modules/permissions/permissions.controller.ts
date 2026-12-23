import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Roles } from '../../common/decorators/roles.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { UserRole } from '@prisma/client';
import { PermissionsService } from './permissions.service';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import {
  SetCompanySectionsDto,
  SetFixedSectionsDto,
  SetUserPermissionsDto,
} from './dto/permission.dto';

@Controller('permissions')
export class PermissionsController {
  constructor(private readonly service: PermissionsService) {}

  @Get('my')
  @UseGuards(AuthGuard('jwt'))
  getMyPermissions(@Req() req: any) {
    return this.service.getMyPermissions(req.user.userId, req.user.companyId, req.user.role);
  }

  // Las dos lecturas (secciones y permisos por usuario) las ve también el
  // Gerente, en modo solo lectura. Todo lo que escribe sigue siendo solo ADMIN.
  @Get('sections/:companyId')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('ADMIN', 'view')
  getCompanySections(
    @Param('companyId', ParseIntPipe) companyId: number,
    @Req() req: any,
  ) {
    if (this.service.isSuperAdmin(req.user)) {
      return this.service.getCompanySections(companyId);
    }
    if (req.user.companyId !== companyId) {
      throw new ForbiddenException('No tienes acceso a esta empresa');
    }
    return this.service.getCompanySections(companyId);
  }

  @Post('sections/:companyId')
  @UseGuards(AuthGuard('jwt'), RolesGuard)
  @Roles(UserRole.ADMIN)
  setCompanySections(
    @Param('companyId', ParseIntPipe) companyId: number,
    @Body() dto: SetCompanySectionsDto,
    @Req() req: any,
  ) {
    if (!this.service.isSuperAdmin(req.user)) {
      throw new ForbiddenException(
        'Solo el super administrador puede gestionar secciones de empresa',
      );
    }
    return this.service.setCompanySections(companyId, dto.sections);
  }

  // Módulos fijos (visibles para todos) de una empresa. Lo gestiona el
  // administrador de esa empresa, no el super admin: es una decisión de cómo
  // trabaja cada organización, no de qué tiene contratado.
  @Post('sections/:companyId/fixed')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('ADMIN', 'write')
  setFixedSections(
    @Param('companyId', ParseIntPipe) companyId: number,
    @Body() dto: SetFixedSectionsDto,
    @Req() req: any,
  ) {
    if (
      !this.service.isSuperAdmin(req.user) &&
      req.user.companyId !== companyId
    ) {
      throw new ForbiddenException('No tienes acceso a esta empresa');
    }
    return this.service.setFixedSections(companyId, dto.sections);
  }

  @Get('users/:companyId')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('ADMIN', 'view')
  getUserPermissionsForCompany(
    @Param('companyId', ParseIntPipe) companyId: number,
    @Req() req: any,
  ) {
    if (this.service.isSuperAdmin(req.user)) {
      return this.service.getUserPermissionsForCompany(companyId);
    }
    if (req.user.companyId !== companyId) {
      throw new ForbiddenException('No tienes acceso a esta empresa');
    }
    return this.service.getUserPermissionsForCompany(companyId);
  }

  @Post('users/:userId')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('ADMIN', 'write')
  async setUserPermissions(
    @Param('userId', ParseIntPipe) userId: number,
    @Body() dto: SetUserPermissionsDto,
    @Req() req: any,
  ) {
    await this.service.assertPuedeGestionarUsuario(userId, req.user);
    await this.service.assertPuedeOtorgar(req.user, dto.permissions);
    return this.service.setUserPermissions(userId, dto.permissions);
  }
}
