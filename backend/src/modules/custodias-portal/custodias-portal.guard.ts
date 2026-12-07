import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { CustodiasPortalAuthService } from './custodias-portal-auth.service';
import {
  tokenPortalDeCabecera,
  type ClientePortal,
} from './custodias-portal.util';

/** Lo que las rutas del portal leen de la petición (el guard lo deja puesto). */
export interface PeticionPortal {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  portal?: ClientePortal;
}

/**
 * Identifica al cliente del portal por su token (`Authorization: Bearer cp_...`). NO es un JWT de app.gemeseg ni usa la
 * tabla User: el token solo existe en `CustodiaPortalSesion` (como sha256), y un JWT interno no pasa este guard
 * (no lleva el prefijo `cp_`). Las rutas internas, a su vez, usan `AuthGuard('jwt')` y rechazan un `cp_`.
 */
@Injectable()
export class PortalClienteGuard implements CanActivate {
  constructor(private readonly auth: CustodiasPortalAuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<PeticionPortal>();
    const token = tokenPortalDeCabecera(req.headers['authorization']);
    const cliente = token ? await this.auth.autenticar(token) : null;
    if (!cliente) throw this.auth.mensajeSesionInvalida();
    req.portal = cliente;
    return true;
  }
}
