import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, Patch, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { PermissionsService } from '../permissions/permissions.service';
import { CorreoEnvioService, esModuloAlmacen, type ModuloAlmacen } from './correo-envio.service';
import { GmailMailService } from './gmail-mail.service';

/** Quién puede ver/editar la casilla de cada módulo: quien tenga ese permiso en el módulo (no solo el administrador). */
const SECCIONES_DEL_MODULO: Record<ModuloAlmacen, string[]> = {
  VENTAS: ['VENTAS'],
  // Una sola casilla «Operaciones y Custodias»: sirve el permiso de cualquiera de las dos pantallas de configuración.
  OPERACIONES: ['OPERACIONES', 'CUSTODIAS'],
  CONTRATACION_PUBLICA: ['CONTRATACION_PUBLICA'],
  RRHH: ['RRHH'],
  CONTABILIDAD: ['CONTABILIDAD'],
};

/**
 * Correo de envío de cada módulo (2026-12-09): `GET/PATCH /correo-envio/:modulo`. Al guardar se comprueba la casilla contra
 * Google (sin mandar ningún correo), igual que la general de Mi Empresa.
 */
@Controller('correo-envio')
@UseGuards(AuthGuard('jwt'))
export class CorreoEnvioController {
  constructor(
    private readonly correos: CorreoEnvioService,
    private readonly gmail: GmailMailService,
    private readonly permisos: PermissionsService,
  ) {}

  private async validar(req: any, modulo: string, acceso: 'view' | 'write'): Promise<ModuloAlmacen> {
    if (!esModuloAlmacen(modulo)) throw new BadRequestException('Ese módulo no tiene correo de envío.');
    const user = req.user;
    if (!user?.companyId) throw new ForbiddenException('Usuario sin empresa asociada');
    for (const seccion of SECCIONES_DEL_MODULO[modulo]) {
      if (await this.permisos.hasSectionAccess(user, seccion, acceso)) return modulo;
    }
    throw new ForbiddenException(acceso === 'write' ? 'No tienes permiso para modificar esto' : 'No tienes acceso a esta información');
  }

  @Get(':modulo')
  async obtener(@Param('modulo') modulo: string, @Req() req: any) {
    const m = await this.validar(req, modulo, 'view');
    return this.correos.obtener(req.user.companyId, m);
  }

  @Patch(':modulo')
  async guardar(@Param('modulo') modulo: string, @Body() body: any, @Req() req: any) {
    const m = await this.validar(req, modulo, 'write');
    const senderEmail = typeof body?.senderEmail === 'string' ? body.senderEmail.trim() : '';
    const senderName = typeof body?.senderName === 'string' ? body.senderName.trim() : '';
    if (senderEmail) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail)) {
        throw new BadRequestException('Escribe un correo válido, por ejemplo ventas@tuempresa.com.');
      }
      // Antes de guardar: si la casilla no existe en el dominio, se avisa aquí y no se guarda.
      await this.gmail.verificarRemitente(senderEmail);
    }
    return this.correos.guardar(req.user.companyId, m, { senderEmail, senderName }, req.user.userId);
  }
}
