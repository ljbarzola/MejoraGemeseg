import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpException, HttpStatus, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { PermissionsService } from '../permissions/permissions.service';
import { correosPruebaPermitidos } from '../custodias/custodias-documentos.util';
import { CorreoEnvioService, esModuloAlmacen, PANTALLA_CORREO, type DatosCasilla, type ModuloAlmacen } from './correo-envio.service';
import { GmailMailService } from './gmail-mail.service';
import { detectarCorreo, MENSAJE_NO_WORKSPACE, MENSAJE_SIN_MX } from './mail-deteccion.util';

/** Quién puede ver/editar la casilla de cada módulo: quien tenga ese permiso en el módulo (no solo el administrador). */
const SECCIONES_DEL_MODULO: Record<ModuloAlmacen | 'GENERAL', string[]> = {
  // La casilla general (respaldo) es de Mi Empresa.
  GENERAL: ['COMPANY_SETTINGS'],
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
const PRUEBAS_POR_MINUTO = 5;

@Controller('correo-envio')
@UseGuards(AuthGuard('jwt'))
export class CorreoEnvioController {
  /** Pruebas recientes por usuario (en memoria, por instancia): tope de PRUEBAS_POR_MINUTO por usuario. */
  private readonly pruebasRecientes = new Map<number, number[]>();

  constructor(
    private readonly correos: CorreoEnvioService,
    private readonly gmail: GmailMailService,
    private readonly permisos: PermissionsService,
  ) {}

  private async validar(req: any, modulo: string, acceso: 'view' | 'write'): Promise<ModuloAlmacen | 'GENERAL'> {
    if (modulo !== 'GENERAL' && !esModuloAlmacen(modulo)) throw new BadRequestException('Ese módulo no tiene correo de envío.');
    const user = req.user;
    if (!user?.companyId) throw new ForbiddenException('Usuario sin empresa asociada');
    for (const seccion of SECCIONES_DEL_MODULO[modulo]) {
      if (await this.permisos.hasSectionAccess(user, seccion, acceso)) return modulo as ModuloAlmacen | 'GENERAL';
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
    const tipo = body?.tipo === 'SMTP' ? 'SMTP' : 'GOOGLE';
    if (senderEmail) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail)) {
        throw new BadRequestException('Escribe un correo válido, por ejemplo ventas@tuempresa.com.');
      }
      // Antes de guardar: si la casilla no existe en el dominio, se avisa aquí y no se guarda. (Las de servidor de correo
      // se prueban dentro de `guardar`: conexión y contraseña, sin enviar nada.)
      if (tipo === 'GOOGLE') await this.gmail.verificarRemitente(senderEmail);
    } else if (tipo === 'SMTP') {
      throw new BadRequestException('Escribe el correo de envío.');
    }
    const s = body?.smtp && typeof body.smtp === 'object' ? body.smtp : {};
    const datos: DatosCasilla = {
      tipo,
      senderEmail,
      senderName,
      smtp: {
        host: typeof s.host === 'string' ? s.host : undefined,
        port: s.port === undefined || s.port === null || s.port === '' ? undefined : Number(s.port),
        usuario: typeof s.usuario === 'string' ? s.usuario : undefined,
        password: typeof s.password === 'string' && s.password !== '' ? s.password : undefined,
      },
    };
    return this.correos.guardar(req.user.companyId, m, datos, req.user.userId);
  }

  /**
   * Dice de qué tipo es el correo: usuario de nuestro Google Workspace (Gmail API, sin contraseña), Gmail personal (SMTP de
   * Google con contraseña de aplicación), servidor de correo por MX (pide contraseña; devuelve el servidor) o sin servidor. No guarda nada ni envía correo.
   */
  @Post(':modulo/detectar')
  async detectar(@Param('modulo') modulo: string, @Body() body: any, @Req() req: any) {
    await this.validar(req, modulo, 'write');
    const email = typeof body?.email === 'string' ? body.email.trim() : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('Escribe un correo válido, por ejemplo ventas@tuempresa.com.');
    const d = await detectarCorreo(email, undefined, (e) => this.gmail.esUsuarioWorkspace(e));
    const mensaje = d.tipo === 'SIN_MX' ? MENSAJE_SIN_MX : d.tipo === 'NO_WORKSPACE' ? MENSAJE_NO_WORKSPACE : null;
    return { tipo: d.tipo, host: d.host, mensaje };
  }

  private limitarPruebas(userId: number) {
    const ahora = Date.now();
    const recientes = (this.pruebasRecientes.get(userId) ?? []).filter((t) => ahora - t < 60_000);
    if (recientes.length >= PRUEBAS_POR_MINUTO) {
      throw new HttpException('Hiciste demasiadas pruebas seguidas. Espera un minuto y vuelve a intentar.', HttpStatus.TOO_MANY_REQUESTS);
    }
    recientes.push(ahora);
    this.pruebasRecientes.set(userId, recientes);
  }

  /**
   * Envía un correo de prueba por la casilla del módulo (la propia o, si no tiene, la general) a la dirección que elija quien
   * pulsa el botón (`para`; sin ella, a su propio correo). Solo con permiso de escribir esa configuración y máximo
   * 5 por minuto por usuario. En producción vale cualquier dirección válida; fuera de producción solo las
   * cuentas de prueba (CORREO_PRUEBA_PERMITIDOS).
   */
  @Post(':modulo/probar')
  async probar(@Param('modulo') modulo: string, @Body() body: any, @Req() req: any) {
    const m = await this.validar(req, modulo, 'write');
    const para = (typeof body?.para === 'string' ? body.para : String(req.user.email ?? '')).trim();
    if (!para) throw new BadRequestException('Escribe a qué correo enviar la prueba.');
    if (para.length > 200 || !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(para)) {
      throw new BadRequestException('Escribe un solo correo válido, por ejemplo nombre@empresa.com.');
    }
    if (process.env.NODE_ENV !== 'production') {
      const permitidos = correosPruebaPermitidos(process.env.CORREO_PRUEBA_PERMITIDOS);
      if (!permitidos.includes(para.toLowerCase())) {
        throw new BadRequestException(`Fuera de producción solo se puede enviar a las cuentas de prueba (${permitidos.join(', ')}). Elige una de ellas.`);
      }
    }
    const remitente = await this.correos.resolver(req.user.companyId, m);
    if (!remitente.from) throw new BadRequestException('Guarda primero el correo de envío para poder probarlo.');
    this.limitarPruebas(req.user.userId);

    const donde = m === 'GENERAL' ? 'Mi Empresa (correo general)' : PANTALLA_CORREO[m].split(' → ')[0];
    const fecha = new Date().toLocaleString('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'long', timeStyle: 'short' });
    const texto = `Prueba de envío desde Gemeseg — módulo ${donde}, remitente ${remitente.from}, ${fecha}.\n\nSi lo estás leyendo, esta casilla envía correctamente.`;
    await this.gmail.sendMail({
      to: [para],
      subject: `Prueba de envío desde Gemeseg — ${donde}`,
      bodyText: texto,
      bodyHtml: `<p><strong>Prueba de envío desde Gemeseg</strong></p><p>Módulo: ${donde}<br>Remitente: ${remitente.from}<br>Fecha: ${fecha}</p><p>Si lo estás leyendo, esta casilla envía correctamente.</p>`,
      companyId: req.user.companyId,
      modulo: m,
    });
    return { ok: true, enviadoA: [para], desde: remitente.from };
  }
}
