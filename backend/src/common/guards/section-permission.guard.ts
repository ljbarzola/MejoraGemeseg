import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  PermissionsService,
  esAdminDeEmpresaEnSeccionBase,
  empleadoSinFilaEnSeccionBase,
  esAdminQueEscribeSinFila,
  esSeccionSiempreVisible,
  fijaDaAcceso,
  permiteEscribirSinFila,
  permiteSinFila,
  sectionParaPeticion,
  CABECERA_MODULO,
} from '../../modules/permissions/permissions.service';
import {
  SECTION_KEY,
  SectionRequirement,
} from '../decorators/section.decorator';

/**
 * Aplica en el backend el mismo sistema de permisos por sección que el frontend
 * usa en SectionRoute / usePermissions. La semántica replica exactamente
 * frontend/src/hooks/usePermissions.ts (canView/canWrite):
 *
 *   1. Super admin (companyId null) → pasa siempre.
 *   2. Sección no habilitada para la empresa → 403.
 *   3. Existe fila UserPermission para la sección → manda su canView/canWrite.
 *   4. No existe fila → se permite ver y escribir (el default es permisivo), salvo en las
 *      secciones cerradas por defecto (SISTEMAS…; ver permiteSinFila) y en las de «solo ver sin
 *      fila» (Contratación Pública, Operaciones, Custodias y Recursos Humanos: ahí sin fila no se
 *      escribe; en Recursos Humanos el administrador de la empresa sí).
 *   5. Rutas compartidas (@SectionAny): cada módulo manda con su propio permiso, según X-Modulo.
 *
 * El punto 4 es deliberado: invertirlo dejaría fuera a todos los usuarios que
 * hoy no tienen permisos explícitos cargados.
 */
/** Forma de req.user que produce JwtStrategy.validate(). */
interface AuthUser {
  userId: number;
  email: string;
  role: string;
  companyId: number | null;
}

@Injectable()
export class SectionPermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly permissionsService: PermissionsService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requirement = this.reflector.getAllAndOverride<SectionRequirement>(
      SECTION_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requirement) return true;

    const { user, headers } = context.switchToHttp().getRequest<{
      user?: AuthUser;
      headers?: Record<string, string | string[] | undefined>;
    }>();
    if (!user) throw new ForbiddenException('No autenticado');

    if (this.permissionsService.isSuperAdmin(user)) return true;

    // @SectionAny (pantallas compartidas por varios módulos): manda UNA sola sección, la del módulo
    // desde donde se trabaja (cabecera X-Modulo; ver sectionParaPeticion). Ya no basta «cualquiera».
    if (requirement.sections && requirement.sections.length > 1) {
      const elegida = sectionParaPeticion(requirement.sections, headers?.[CABECERA_MODULO]);
      if (await this.permissionsService.hasSectionAccess(user, elegida, requirement.access)) return true;
      throw new ForbiddenException(
        requirement.access === 'write'
          ? 'No tienes permiso para modificar esto'
          : 'No tienes acceso a esta información',
      );
    }

    if (!user.companyId) {
      throw new ForbiddenException('Usuario sin empresa asociada');
    }

    const companySections = await this.permissionsService.getCompanySections(
      user.companyId,
    );
    const enabled = companySections.some(
      (s) => s.key === requirement.section && s.enabled,
    );
    if (!enabled) {
      throw new ForbiddenException(
        `La sección ${requirement.section} no está habilitada para tu empresa`,
      );
    }

    // Fijas por código (Inicio, Proyectos) o marcadas por la empresa como
    // visibles para todos: no se niegan usuario por usuario.
    if (esSeccionSiempreVisible(requirement.section)) return true;
    // El administrador de la empresa no pierde Administración ni Mi Empresa (ver permissions.service).
    if (esAdminDeEmpresaEnSeccionBase(user, requirement.section)) return true;
    const fijas = await this.permissionsService.getFixedSections(user.companyId);
    if (fijas.includes(requirement.section) && fijaDaAcceso(requirement.section, requirement.access)) {
      return true;
    }

    const perms = await this.permissionsService.getUserPermissions(user.userId);
    const perm = perms.find((p) => p.section === requirement.section);
    if (!perm) {
      // Contratación Pública y Operaciones: sin fila se ve, pero no se escribe.
      // Empleado sin fila: no entra a Administración ni a Mi Empresa (ver permissions.service, 2026-12-21).
      if (
        !empleadoSinFilaEnSeccionBase(user, requirement.section) &&
        (requirement.access === 'write'
          ? permiteEscribirSinFila(requirement.section) || esAdminQueEscribeSinFila(user, requirement.section)
          : permiteSinFila(requirement.section))
      ) {
        return true;
      }
      throw new ForbiddenException(
        requirement.access === 'write'
          ? 'No tienes permiso para modificar esto'
          : 'No tienes acceso a esta información',
      );
    }

    const allowed =
      requirement.access === 'write' ? perm.canWrite : perm.canView;
    if (!allowed) {
      throw new ForbiddenException(
        requirement.access === 'write'
          ? 'No tienes permiso para modificar esto'
          : 'No tienes acceso a esta información',
      );
    }

    return true;
  }
}
