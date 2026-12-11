import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import type { CorreoAdjunto } from './gmail-mail.service';

/** Datos para conectarse a un servidor de correo (DirectAdmin u otro). La contraseña va ya descifrada, solo en memoria. */
export interface SmtpConfig {
  host: string;
  port: number;
  /** Usuario del buzón; casi siempre el correo completo. */
  user: string;
  pass: string;
}

const ERRORES_DE_CONEXION = ['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'ECONNREFUSED', 'ENOTFOUND', 'EDNS', 'ECONNRESET', 'EHOSTUNREACH'];

export const SMTP_HOST_DEFECTO = 'mail.gemeseg.com';
export const SMTP_PUERTO_DEFECTO = 465;

/** Servidores internos: en producción no se permite apuntar el envío a la propia red del servidor. */
const HOST_INTERNO = /^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|0\.0\.0\.0|\[?::1\]?$|metadata\.)/i;

export const hostSmtpValido = (host: string, produccion: boolean = process.env.NODE_ENV === 'production'): boolean => {
  const h = host.trim();
  if (!h || h.length > 253 || !/^[A-Za-z0-9.-]+$/.test(h)) return false;
  return !(produccion && HOST_INTERNO.test(h));
};

/**
 * Envío por SMTP con nodemailer (2026-12-10), para casillas creadas en DirectAdmin: Google no puede impersonarlas
 * (no son usuarios de Workspace). 465 = SSL directo; 587 = STARTTLS obligatorio; otro puerto = se negocia si el servidor
 * lo ofrece (solo útil para pruebas locales).
 *
 * Los errores que salen de aquí son cortos y accionables. El detalle técnico va al log, SIN la contraseña.
 */
@Injectable()
export class SmtpMailService {
  private readonly logger = new Logger(SmtpMailService.name);

  private transporte(cfg: SmtpConfig) {
    return nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.port === 465,
      requireTLS: cfg.port === 587,
      auth: { user: cfg.user, pass: cfg.pass },
      // mail.gemeseg.com (Exim/DirectAdmin) tarda ~20 s en saludar a las IP de Google Cloud; desde la oficina responde al instante.
      connectionTimeout: 45_000,
      greetingTimeout: 45_000,
      socketTimeout: 60_000,
      logger: false,
      debug: false,
    });
  }

  /** Traduce el error del servidor de correo a algo que se pueda accionar. */
  explicarError(err: any, cfg: Pick<SmtpConfig, 'host' | 'port'>): string {
    const codigo = String(err?.code ?? '');
    const respuesta = Number(err?.responseCode ?? 0);
    const texto = `${err?.message ?? ''} ${err?.response ?? ''}`;
    if (codigo === 'EAUTH' || respuesta === 535 || respuesta === 534) return 'Usuario o contraseña incorrectos.';
    if (/certificate|altnames|self[- ]signed|CERT_|ERR_TLS/i.test(texto) || /CERT|TLS/i.test(codigo)) {
      return `El certificado del servidor ${cfg.host} no es válido para ese nombre. Revisa que el servidor esté bien escrito.`;
    }
    if (respuesta === 553 || respuesta === 550 || respuesta === 551 || respuesta === 554 || codigo === 'EENVELOPE') {
      return 'El servidor de correo no permite enviar desde ese correo o a ese destinatario. Usa como usuario el mismo correo del remitente.';
    }
    if (ERRORES_DE_CONEXION.includes(codigo)) {
      return `No se pudo conectar a ${cfg.host}:${cfg.port}. Revisa el servidor y el puerto.`;
    }
    return 'El servidor de correo rechazó la operación. Revisa los datos de conexión.';
  }

  private registrar(accion: string, err: any, cfg: SmtpConfig) {
    // Nunca se escribe la contraseña: solo servidor, usuario y el detalle que devolvió el servidor.
    this.logger.warn(
      `SMTP ${accion} falló (${cfg.user} @ ${cfg.host}:${cfg.port}): código=${err?.code ?? '-'} respuesta=${err?.responseCode ?? '-'} ${String(err?.message ?? err).slice(0, 300)}`,
    );
  }

  /** Comprueba la conexión y el usuario/contraseña SIN enviar ningún correo. */
  async verificar(cfg: SmtpConfig): Promise<void> {
    const t = this.transporte(cfg);
    try {
      await t.verify();
    } catch (err) {
      this.registrar('verificación', err, cfg);
      throw new BadRequestException(this.explicarError(err, cfg));
    } finally {
      t.close();
    }
  }

  /**
   * Sin puerto elegido: prueba 465 (SSL) y, si no se puede conectar, 587 (STARTTLS). Devuelve el puerto que funcionó.
   * Si el servidor respondió pero rechazó la contraseña (o el certificado), no se prueba el otro puerto: daría lo mismo.
   */
  async verificarAuto(cfg: Omit<SmtpConfig, 'port'>): Promise<number> {
    for (const port of [465, 587]) {
      const completo = { ...cfg, port };
      const t = this.transporte(completo);
      try {
        await t.verify();
        return port;
      } catch (err: any) {
        this.registrar('verificación', err, completo);
        // Solo «no se pudo conectar» justifica probar el otro puerto (un certificado malo, por ejemplo, también llega como ESOCKET).
        const mensaje = this.explicarError(err, completo);
        if (!mensaje.startsWith('No se pudo conectar')) throw new BadRequestException(mensaje);
      } finally {
        t.close();
      }
    }
    throw new BadRequestException(`No se pudo conectar a ${cfg.host} (puertos 465 y 587). Revisa el servidor en Opciones avanzadas.`);
  }

  async enviar(
    cfg: SmtpConfig,
    params: {
      to: string | string[];
      cc?: string[];
      subject: string;
      bodyText: string;
      bodyHtml?: string;
      attachments?: CorreoAdjunto[];
      from: string;
      fromName?: string | null;
    },
  ): Promise<void> {
    const t = this.transporte(cfg);
    const nombre = (params.fromName || '').trim();
    try {
      await t.sendMail({
        from: nombre ? { name: nombre, address: params.from } : params.from,
        to: params.to,
        cc: params.cc?.length ? params.cc : undefined,
        subject: params.subject,
        text: params.bodyText,
        html: params.bodyHtml || undefined,
        attachments: (params.attachments ?? []).map((a) => ({ filename: a.filename, contentType: a.contentType, content: a.content })),
      });
    } catch (err) {
      this.registrar('envío', err, cfg);
      throw new BadRequestException(`No se pudo enviar el correo. ${this.explicarError(err, cfg)}`);
    } finally {
      t.close();
    }
  }
}
