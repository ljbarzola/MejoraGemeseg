import { Module } from '@nestjs/common';
import { GmailMailService } from './gmail-mail.service';
import { CorreoEnvioService } from './correo-envio.service';
import { SmtpMailService } from './smtp-mail.service';
import { CorreoEnvioController } from './correo-envio.controller';
import { PermissionsModule } from '../permissions/permissions.module';

/**
 * Envío de correo, en su propio módulo para que lo puedan usar tanto RRHH
 * (recordatorios de cumplimiento a guardias) como Auth (código de recuperación
 * de contraseña) sin que uno dependa del otro.
 *
 * Usa UNA sola cuenta de servicio para todo el correo del sistema: la que
 * tiene la delegación de dominio autorizada en Google Workspace. Ver
 * GmailMailService.loadServiceAccountKey.
 *
 * Desde 2026-12-09 cada módulo (Ventas, Operaciones y Custodias, Contratación pública, RRHH) puede tener su propia
 * casilla de envío; ver CorreoEnvioService. Desde 2026-12-10 esa casilla puede ser de Google Workspace (Gmail API) o de un
 * servidor de correo propio (SMTP / DirectAdmin, SmtpMailService); GmailMailService.sendMail elige por dónde sale.
 */
@Module({
  imports: [PermissionsModule],
  controllers: [CorreoEnvioController],
  providers: [GmailMailService, CorreoEnvioService, SmtpMailService],
  exports: [GmailMailService, CorreoEnvioService, SmtpMailService],
})
export class MailModule {}
