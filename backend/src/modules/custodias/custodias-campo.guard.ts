import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { CustodiasCampoAuthService, type SesionAutenticada } from './custodias-campo-auth.service';
import { tokenSesionDeCabecera } from './custodias-campo-seguridad.util';

/** Lo que las rutas de campo leen de la petición (el guard lo deja puesto). */
export interface PeticionCampo {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  sesion?: SesionAutenticada;
}

/**
 * La persona que entró con su cédula y su PIN (`X-Sesion-Custodio: cs_...`). No es una sesión de app.gemeseg: solo
 * sirve para las rutas de campo y se revalida en cada petición contra el viaje y el personal. Desde 2026-12-17 ya no
 * hay celulares registrados: cualquier celular sirve.
 */
@Injectable()
export class CampoSesionGuard implements CanActivate {
  constructor(private readonly auth: CustodiasCampoAuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<PeticionCampo>();
    const token = tokenSesionDeCabecera(req.headers['x-sesion-custodio']);
    const sesion = token ? await this.auth.autenticarSesion(token) : null;
    if (!sesion) throw this.auth.mensajeSesionInvalida();
    req.sesion = sesion;
    return true;
  }
}
