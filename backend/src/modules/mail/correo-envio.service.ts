import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { cifradoCorreoDisponible, cifrarSecreto, descifrarSecreto } from './mail-cred.util';
import { detectarCorreo, MENSAJE_NO_WORKSPACE, MENSAJE_SIN_MX } from './mail-deteccion.util';
import { hostSmtpValido, SMTP_HOST_DEFECTO, SMTP_PUERTO_DEFECTO, SmtpMailService, type SmtpConfig } from './smtp-mail.service';

/**
 * Correo de envío por módulo (2026-12-09). Cada módulo puede tener su propia casilla desde la que salen sus correos
 * (en Operaciones la de Operaciones, en Ventas la de Ventas…). Si un módulo no tiene la suya se usa la general de la
 * empresa (Mi Empresa → Correo de envío, `NotificationConfig.senderEmail`).
 *
 * Operaciones y Custodias comparten UNA casilla («Operaciones y Custodias»): se guarda bajo OPERACIONES.
 */
export const MODULOS_CORREO = ['VENTAS', 'OPERACIONES', 'CONTRATACION_PUBLICA', 'RRHH', 'CONTABILIDAD'] as const;
export type ModuloAlmacen = (typeof MODULOS_CORREO)[number];

/** Quien llama dice desde qué parte del sistema envía; CUSTODIAS usa la casilla de OPERACIONES. */
export type ModuloCorreo = ModuloAlmacen | 'CUSTODIAS';

/** Además de los módulos, la casilla general de Mi Empresa (respaldo de todos). */
export type ModuloEnvio = ModuloCorreo | 'GENERAL';

/** GOOGLE = Gmail API con delegación de dominio (usuario real de Workspace). SMTP = servidor de correo (DirectAdmin). */
export type TipoCorreo = 'GOOGLE' | 'SMTP';

export const esModuloAlmacen = (m: string): m is ModuloAlmacen => (MODULOS_CORREO as readonly string[]).includes(m);

export const almacenDe = (m: ModuloCorreo): ModuloAlmacen => (m === 'CUSTODIAS' ? 'OPERACIONES' : m);

export const MENSAJE_SIN_LLAVE =
  'El servidor todavía no tiene configurada la llave para guardar contraseñas de correo. Pide a Sistemas que la configure.';

/** Pantalla donde se configura la casilla de cada módulo; sale en el aviso cuando falta. */
export const PANTALLA_CORREO: Record<ModuloCorreo, string> = {
  VENTAS: 'Ventas → Configuración',
  OPERACIONES: 'Operaciones → Configuración',
  CUSTODIAS: 'Custodias → Configuración',
  CONTRATACION_PUBLICA: 'Contratación pública → Configuración',
  RRHH: 'RRHH → Configuración',
  CONTABILIDAD: 'Contabilidad → Configuración',
};

// Número arbitrario y fijo (mismo patrón que VentasSchemaService): al arrancar varias instancias a la vez, una sola crea la tabla.
const LOCK_ID = 7_190_311;

/**
 * Tabla nueva, sin modelo en schema.prisma (se lee con SQL): el despliegue no corre migraciones y así no hay columnas
 * nuevas sobre tablas que producción ya tiene. Todo es idempotente.
 */
const DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "CorreoEnvioModulo" (
    "id" SERIAL NOT NULL,
    "companyId" INTEGER NOT NULL,
    "modulo" TEXT NOT NULL,
    "senderEmail" TEXT NOT NULL,
    "senderName" TEXT,
    "updatedBy" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CorreoEnvioModulo_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CorreoEnvioModulo_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CorreoEnvioModulo_companyId_modulo_key" ON "CorreoEnvioModulo"("companyId", "modulo")`,
  // 2026-12-10, casillas por servidor de correo (SMTP / DirectAdmin). Solo columnas nuevas y con valor por defecto: lo que
  // ya existe queda como «GOOGLE». La contraseña va cifrada (AES-256-GCM, ver mail-cred.util.ts). `modulo = 'GENERAL'`
  // guarda los datos SMTP de la casilla general de Mi Empresa (su correo y nombre siguen también en NotificationConfig).
  `ALTER TABLE "CorreoEnvioModulo" ADD COLUMN IF NOT EXISTS "tipo" TEXT NOT NULL DEFAULT 'GOOGLE'`,
  `ALTER TABLE "CorreoEnvioModulo" ADD COLUMN IF NOT EXISTS "smtpHost" TEXT`,
  `ALTER TABLE "CorreoEnvioModulo" ADD COLUMN IF NOT EXISTS "smtpPort" INTEGER`,
  `ALTER TABLE "CorreoEnvioModulo" ADD COLUMN IF NOT EXISTS "smtpUser" TEXT`,
  `ALTER TABLE "CorreoEnvioModulo" ADD COLUMN IF NOT EXISTS "smtpPass" TEXT`,
];

/**
 * Último respaldo de un módulo, después de su casilla y de la general. Contratación pública salía de esta casilla fija
 * de Sistemas antes del correo por módulo; en producción no hay `GMAIL_SENDER_ADDRESS`, así que se conserva para que sus
 * avisos no dejen de salir hasta que alguien configure la casilla de CP o la general.
 */
export const RESPALDO_FIJO: Partial<Record<ModuloAlmacen, string>> = {
  CONTRATACION_PUBLICA: 'sistemas@gemeseg.com',
};

export interface CasillaCorreo {
  senderEmail: string | null;
  senderName: string | null;
  tipo: TipoCorreo;
}

/** Lo que el front puede ver del servidor de correo: NUNCA la contraseña, solo si hay una guardada. */
export interface SmtpPublico {
  host: string;
  port: number;
  usuario: string;
  tienePassword: boolean;
}

export interface CasillaModulo extends CasillaCorreo {
  smtp: SmtpPublico | null;
  /** La casilla general de la empresa (la que se usa si el módulo no tiene la suya). */
  general: CasillaCorreo;
  /** ¿El servidor tiene la llave para cifrar contraseñas? Sin ella no se puede guardar una casilla SMTP. */
  cifradoDisponible: boolean;
}

export interface DatosCasilla {
  tipo?: TipoCorreo;
  senderEmail?: string;
  senderName?: string;
  smtp?: { host?: string; port?: number; usuario?: string; password?: string };
}

export interface RemitenteResuelto {
  from: string | null;
  fromName: string | null;
  origen: 'MODULO' | 'GENERAL' | 'RESPALDO' | null;
  tipo: TipoCorreo;
  /** Solo si tipo = SMTP y se pudo leer la contraseña. */
  smtp?: SmtpConfig;
  /** Solo si tipo = SMTP y no se puede usar (falta la llave, contraseña ilegible…): mensaje corto para quien envía. */
  smtpError?: string;
}

interface Fila {
  senderEmail: string;
  senderName: string | null;
  tipo: string;
  smtpHost: string | null;
  smtpPort: number | null;
  smtpUser: string | null;
  smtpPass: string | null;
}

@Injectable()
export class CorreoEnvioService implements OnModuleInit {
  private readonly logger = new Logger(CorreoEnvioService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly smtp: SmtpMailService,
  ) {}

  async onModuleInit() {
    if (!cifradoCorreoDisponible()) {
      this.logger.warn('No hay llave para cifrar contraseñas de correo (ni MAIL_CRED_KEY ni JWT_SECRET): las casillas por servidor de correo (SMTP) quedan deshabilitadas. El resto del correo funciona igual.');
    }
    try {
      await this.prisma.$transaction(
        async (tx) => {
          await tx.$queryRawUnsafe(`SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(${LOCK_ID})) AS candado`);
          const previa = await tx.$queryRawUnsafe<{ existe: string | null }[]>(
            `SELECT to_regclass('"CorreoEnvioModulo"')::text AS existe`,
          );
          const yaExistia = !!previa[0]?.existe;
          for (const sql of DDL) await tx.$executeRawUnsafe(sql);
          // Solo la primera vez: la casilla que ya tenía la empresa (la que se veía en RRHH → Configuración) pasa a ser la
          // de RRHH. Las demás empiezan vacías y usan la general. No se repite para no resucitar una casilla que alguien quitó.
          if (!yaExistia) {
            await tx.$executeRawUnsafe(
              `INSERT INTO "CorreoEnvioModulo" ("companyId", "modulo", "senderEmail", "senderName")
               SELECT "companyId", 'RRHH', "senderEmail", "senderName" FROM "NotificationConfig"
               WHERE "senderEmail" IS NOT NULL AND btrim("senderEmail") <> ''
               ON CONFLICT DO NOTHING`,
            );
          }
        },
        { timeout: 60_000, maxWait: 60_000 },
      );
    } catch (err) {
      // El servidor arranca igual: sin la tabla, todos los envíos usan la casilla general como hasta hoy.
      this.logger.error(`No se pudo preparar la tabla del correo de envío por módulo: ${(err as Error).message}`);
    }
  }

  private async notificacion(companyId: number): Promise<{ senderEmail: string | null; senderName: string | null }> {
    const c = await this.prisma.notificationConfig.findUnique({ where: { companyId } });
    return { senderEmail: c?.senderEmail?.trim() || null, senderName: c?.senderName?.trim() || null };
  }

  /** La fila guardada de un módulo (o de 'GENERAL'), con sus datos SMTP. */
  private async fila(companyId: number, modulo: string): Promise<Fila | null> {
    try {
      const filas = await this.prisma.$queryRaw<Fila[]>`
        SELECT "senderEmail", "senderName", "tipo", "smtpHost", "smtpPort", "smtpUser", "smtpPass" FROM "CorreoEnvioModulo"
        WHERE "companyId" = ${companyId} AND "modulo" = ${modulo}`;
      const f = filas[0];
      return f ?? null;
    } catch (err) {
      this.logger.error(`No se pudo leer el correo de envío del módulo ${modulo}: ${(err as Error).message}`);
      return null;
    }
  }

  private tipoDe(f: Fila | null): TipoCorreo {
    return f?.tipo === 'SMTP' ? 'SMTP' : 'GOOGLE';
  }

  /** La casilla general: correo y nombre de Mi Empresa; si es por servidor de correo, así lo dice su fila 'GENERAL'. */
  private async general(companyId: number): Promise<CasillaCorreo & { fila: Fila | null }> {
    const [n, f] = await Promise.all([this.notificacion(companyId), this.fila(companyId, 'GENERAL')]);
    const smtp = f?.tipo === 'SMTP';
    return {
      senderEmail: (smtp ? f?.senderEmail?.trim() : null) || n.senderEmail,
      senderName: (smtp ? f?.senderName?.trim() : null) || n.senderName,
      tipo: smtp ? 'SMTP' : 'GOOGLE',
      fila: f,
    };
  }

  private async propia(companyId: number, modulo: ModuloAlmacen): Promise<(CasillaCorreo & { fila: Fila }) | null> {
    const f = await this.fila(companyId, modulo);
    if (!f?.senderEmail?.trim()) return null;
    return { senderEmail: f.senderEmail.trim(), senderName: f.senderName?.trim() || null, tipo: this.tipoDe(f), fila: f };
  }

  private publico(f: Fila | null): SmtpPublico | null {
    if (!f || f.tipo !== 'SMTP') return null;
    return {
      host: f.smtpHost || SMTP_HOST_DEFECTO,
      port: f.smtpPort || SMTP_PUERTO_DEFECTO,
      usuario: f.smtpUser || f.senderEmail,
      tienePassword: !!f.smtpPass,
    };
  }

  /** Lo que se ve en la pantalla de Configuración de un módulo: su casilla y la general (por si queda vacía). */
  async obtener(companyId: number, modulo: ModuloAlmacen | 'GENERAL'): Promise<CasillaModulo> {
    const g = await this.general(companyId);
    const general: CasillaCorreo = { senderEmail: g.senderEmail, senderName: g.senderName, tipo: g.tipo };
    const cifradoDisponible = cifradoCorreoDisponible();
    if (modulo === 'GENERAL') {
      return { ...general, smtp: this.publico(g.fila), general, cifradoDisponible };
    }
    const propia = await this.propia(companyId, modulo);
    return {
      senderEmail: propia?.senderEmail ?? null,
      senderName: propia?.senderName ?? null,
      tipo: propia?.tipo ?? 'GOOGLE',
      smtp: this.publico(propia?.fila ?? null),
      general,
      cifradoDisponible,
    };
  }

  /**
   * Datos de conexión ya validados y la contraseña en claro (solo en memoria) para probar antes de guardar.
   * Servidor vacío = automático: el MX del dominio del correo (o, si es la misma casilla ya guardada, el que tenía).
   * Puerto vacío = automático (465 y, si falla, 587): lo resuelve `guardar` al verificar.
   */
  private async prepararSmtp(
    companyId: number,
    modulo: ModuloAlmacen | 'GENERAL',
    email: string,
    datos: DatosCasilla['smtp'],
  ): Promise<{ cfg: Omit<SmtpConfig, 'port'> & { port?: number }; passCifrada: string }> {
    if (!cifradoCorreoDisponible()) throw new BadRequestException(MENSAJE_SIN_LLAVE);
    const actual = await this.fila(companyId, modulo);
    const mismaCasilla = actual?.tipo === 'SMTP' && actual.senderEmail.trim().toLowerCase() === email.toLowerCase();

    let host = (datos?.host ?? '').trim();
    let port: number | undefined = datos?.port === undefined || datos?.port === null ? undefined : Number(datos.port);
    if (!host) {
      if (mismaCasilla && actual?.smtpHost) {
        host = actual.smtpHost;
        if (port === undefined && actual.smtpPort) port = actual.smtpPort;
      } else {
        const d = await detectarCorreo(email);
        if (d.tipo === 'NO_WORKSPACE') throw new BadRequestException(MENSAJE_NO_WORKSPACE);
        if ((d.tipo !== 'SMTP' && d.tipo !== 'GMAIL_PERSONAL') || !d.host) throw new BadRequestException(MENSAJE_SIN_MX);
        host = d.host;
      }
    }
    if (!hostSmtpValido(host)) throw new BadRequestException('Escribe el nombre del servidor de correo, por ejemplo mail.gemeseg.com.');
    if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) {
      throw new BadRequestException('El puerto debe ser 465 (SSL) o 587 (STARTTLS).');
    }
    const user = (datos?.usuario ?? '').trim() || email;
    if (user.length > 200) throw new BadRequestException('El usuario es demasiado largo.');

    const nueva = datos?.password ?? '';
    let pass: string;
    let passCifrada: string;
    if (nueva) {
      if (nueva.length > 200) throw new BadRequestException('La contraseña es demasiado larga.');
      pass = nueva;
      passCifrada = cifrarSecreto(nueva);
    } else {
      // Sin contraseña nueva se conserva la guardada (solo si esa casilla ya era SMTP).
      if (actual?.tipo !== 'SMTP' || !actual.smtpPass) throw new BadRequestException('Escribe la contraseña del correo.');
      try {
        pass = descifrarSecreto(actual.smtpPass);
      } catch {
        this.logger.error(`La contraseña guardada de ${modulo} no se pudo descifrar (¿cambió JWT_SECRET o MAIL_CRED_KEY?).`);
        throw new BadRequestException('No se pudo leer la contraseña guardada. Escríbela de nuevo.');
      }
      passCifrada = actual.smtpPass;
    }
    return { cfg: { host, port, user, pass }, passCifrada };
  }

  /**
   * Guarda la casilla de un módulo (o la general). Vacía = se quita y el módulo vuelve a usar la general.
   * Por servidor de correo (SMTP) se prueba la conexión y la contraseña ANTES de guardar, sin enviar nada: si falla, no se guarda.
   * (La comprobación de las casillas de Google la hace el controlador, antes de llamar aquí.)
   */
  async guardar(companyId: number, modulo: ModuloAlmacen | 'GENERAL', datos: DatosCasilla, userId?: number) {
    const email = (datos.senderEmail ?? '').trim();
    const nombre = (datos.senderName ?? '').trim() || null;
    const tipo: TipoCorreo = datos.tipo === 'SMTP' && email ? 'SMTP' : 'GOOGLE';

    let smtp: { cfg: SmtpConfig; passCifrada: string } | null = null;
    if (tipo === 'SMTP') {
      const p = await this.prepararSmtp(companyId, modulo, email, datos.smtp);
      // Con puerto elegido se prueba ese; sin puerto, 465 y luego 587, y se guarda el que funcionó.
      const port = p.cfg.port ?? (await this.smtp.verificarAuto(p.cfg));
      const cfg: SmtpConfig = { ...p.cfg, port };
      if (p.cfg.port) await this.smtp.verificar(cfg);
      smtp = { cfg, passCifrada: p.passCifrada };
    }

    if (modulo === 'GENERAL') {
      // El correo y el nombre generales viven en NotificationConfig (lo leen otras pantallas); aquí solo se añade el tipo.
      await this.prisma.notificationConfig.upsert({
        where: { companyId },
        create: { companyId, senderEmail: email || null, senderName: nombre },
        update: { senderEmail: email || null, senderName: nombre },
      });
      if (tipo === 'GOOGLE') {
        await this.prisma.$executeRaw`DELETE FROM "CorreoEnvioModulo" WHERE "companyId" = ${companyId} AND "modulo" = 'GENERAL'`;
        return this.obtener(companyId, modulo);
      }
    } else if (!email) {
      await this.prisma.$executeRaw`DELETE FROM "CorreoEnvioModulo" WHERE "companyId" = ${companyId} AND "modulo" = ${modulo}`;
      return this.obtener(companyId, modulo);
    }

    await this.prisma.$executeRaw`
      INSERT INTO "CorreoEnvioModulo" ("companyId", "modulo", "senderEmail", "senderName", "updatedBy", "tipo", "smtpHost", "smtpPort", "smtpUser", "smtpPass")
      VALUES (${companyId}, ${modulo}, ${email}, ${nombre}, ${userId ?? null}, ${tipo},
              ${smtp?.cfg.host ?? null}, ${smtp?.cfg.port ?? null}, ${smtp?.cfg.user ?? null}, ${smtp?.passCifrada ?? null})
      ON CONFLICT ("companyId", "modulo")
      DO UPDATE SET "senderEmail" = EXCLUDED."senderEmail", "senderName" = EXCLUDED."senderName",
                    "updatedBy" = EXCLUDED."updatedBy", "updatedAt" = CURRENT_TIMESTAMP, "tipo" = EXCLUDED."tipo",
                    "smtpHost" = EXCLUDED."smtpHost", "smtpPort" = EXCLUDED."smtpPort", "smtpUser" = EXCLUDED."smtpUser",
                    "smtpPass" = EXCLUDED."smtpPass"`;
    return this.obtener(companyId, modulo);
  }

  /** Arma el remitente a partir de la fila guardada; si es por servidor de correo, descifra la contraseña (solo en memoria). */
  private deFila(f: { senderEmail: string; senderName: string | null; fila: Fila | null; tipo: TipoCorreo }, origen: 'MODULO' | 'GENERAL'): RemitenteResuelto {
    const base: RemitenteResuelto = { from: f.senderEmail, fromName: f.senderName, origen, tipo: f.tipo };
    if (f.tipo !== 'SMTP') return base;
    const fila = f.fila;
    if (!fila?.smtpPass) return { ...base, smtpError: 'Falta la contraseña del servidor de correo. Vuelve a guardarla en la Configuración.' };
    if (!cifradoCorreoDisponible()) return { ...base, smtpError: MENSAJE_SIN_LLAVE };
    try {
      return {
        ...base,
        smtp: {
          host: fila.smtpHost || SMTP_HOST_DEFECTO,
          port: fila.smtpPort || SMTP_PUERTO_DEFECTO,
          user: fila.smtpUser || f.senderEmail,
          pass: descifrarSecreto(fila.smtpPass),
        },
      };
    } catch {
      this.logger.error('La contraseña guardada de una casilla SMTP no se pudo descifrar (¿cambió JWT_SECRET o MAIL_CRED_KEY?).');
      return { ...base, smtpError: 'No se pudo leer la contraseña guardada del correo. Vuelve a escribirla en la Configuración.' };
    }
  }

  /**
   * Desde dónde envía un módulo: su casilla; si no tiene, la general; si tampoco, `from` nulo (y el servicio de correo
   * avisa qué configurar). El nombre acompaña a SU casilla: no se mezcla el nombre de una con el correo de otra.
   * El `tipo` dice por dónde sale: Gmail API (Google) o el servidor de correo (SMTP).
   */
  async resolver(companyId: number, modulo: ModuloEnvio): Promise<RemitenteResuelto> {
    if (modulo !== 'GENERAL') {
      const propia = await this.propia(companyId, almacenDe(modulo));
      if (propia?.senderEmail) return this.deFila({ ...propia, senderEmail: propia.senderEmail }, 'MODULO');
    }
    const general = await this.general(companyId);
    if (general.senderEmail) return this.deFila({ ...general, senderEmail: general.senderEmail }, 'GENERAL');
    const respaldo = modulo === 'GENERAL' ? undefined : RESPALDO_FIJO[almacenDe(modulo)];
    if (respaldo) return { from: respaldo, fromName: null, origen: 'RESPALDO', tipo: 'GOOGLE' };
    return { from: null, fromName: null, origen: null, tipo: 'GOOGLE' };
  }
}
