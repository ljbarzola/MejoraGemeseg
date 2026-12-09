import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { GmailMailService, MENSAJE_SIN_REMITENTE, esErrorSinRemitente } from '../mail/gmail-mail.service';
import {
  MAX_ACCESOS_POR_CLIENTE,
  VIGENCIA_INVITACION_HORAS,
  VIGENCIA_RESTABLECER_HORAS,
  correoDefinirContrasena,
  destinoDeCorreoPermitido,
  enlaceDefinirContrasena,
  esCorreoPortalValido,
  generarTokenEnlacePortal,
  hashearTokenPortal,
  normalizarCorreoPortal,
} from './custodias-portal.util';

export type EstadoAccesoPortal = 'PENDIENTE' | 'ACTIVO' | 'DESACTIVADO';

/** Lo que la oficina ve de cada acceso. Nunca lleva contraseña, hashes ni enlaces. */
export interface AccesoPortal {
  id: number;
  salesClientId: number;
  nombre: string;
  email: string;
  /** PENDIENTE: aún no creó su contraseña. ACTIVO: ya puede entrar. DESACTIVADO: no entra. */
  estado: EstadoAccesoPortal;
  /** Solo en PENDIENTE (o con un restablecer abierto): hasta cuándo vale el enlace ya enviado. */
  enlaceVence: string | null;
  enlaceVencido: boolean;
  ultimoIngresoEn: string | null;
  creadoEn: string;
  desactivadoEn: string | null;
}

export interface ResultadoEnlaceAcceso {
  acceso: AccesoPortal;
  /** El enlace para crear la contraseña: solo se devuelve aquí, para que la oficina lo copie si el correo falla. */
  enlace: string;
  correoEnviado: boolean;
  /** Por qué no se envió el correo (texto corto, sin detalles técnicos). null si se envió. */
  correoMensaje: string | null;
}

interface FilaAcceso {
  id: number;
  salesClientId: number;
  nombre: string;
  email: string;
  activo: boolean;
  debeDefinirContrasena: boolean;
  invitacionVence: Date | null;
  ultimoIngresoEn: Date | null;
  creadoEn: Date;
  desactivadoEn: Date | null;
}

const COLUMNAS = `"id", "salesClientId", "nombre", "email", "activo", "debeDefinirContrasena", "invitacionVence",
  "ultimoIngresoEn", "creadoEn", "desactivadoEn"`;

export function aAccesoPortal(f: FilaAcceso, ahora = new Date()): AccesoPortal {
  const estado: EstadoAccesoPortal = !f.activo
    ? 'DESACTIVADO'
    : f.debeDefinirContrasena
      ? 'PENDIENTE'
      : 'ACTIVO';
  const vence = f.invitacionVence;
  return {
    id: f.id,
    salesClientId: f.salesClientId,
    nombre: f.nombre,
    email: f.email,
    estado,
    enlaceVence: vence ? vence.toISOString() : null,
    enlaceVencido: !!vence && vence.getTime() <= ahora.getTime(),
    ultimoIngresoEn: f.ultimoIngresoEn?.toISOString() ?? null,
    creadoEn: f.creadoEn.toISOString(),
    desactivadoEn: f.desactivadoEn?.toISOString() ?? null,
  };
}

/**
 * Los accesos al portal de clientes que da la oficina (Custodias › Clientes) y los enlaces para crear o cambiar la
 * contraseña. La oficina nunca ve ni elige la contraseña del cliente: recibe un enlace de un solo uso.
 */
@Injectable()
export class CustodiasPortalAccesosService {
  private readonly logger = new Logger(CustodiasPortalAccesosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: GmailMailService,
  ) {}

  private async clienteDeLaEmpresa(companyId: number, salesClientId: number) {
    const c = await this.prisma.salesClient.findFirst({
      where: { id: salesClientId, companyId },
      select: { id: true, name: true },
    });
    if (!c) throw new NotFoundException('Cliente no encontrado.');
    return c;
  }

  private async filaDe(
    companyId: number,
    salesClientId: number,
    accesoId: number,
  ): Promise<FilaAcceso> {
    const f = await this.prisma.$queryRawUnsafe<FilaAcceso[]>(
      `SELECT ${COLUMNAS} FROM "CustodiaPortalUsuario" WHERE "id" = $1 AND "companyId" = $2 AND "salesClientId" = $3`,
      accesoId,
      companyId,
      salesClientId,
    );
    if (!f[0]) throw new NotFoundException('Acceso no encontrado.');
    return f[0];
  }

  async listar(
    companyId: number,
    salesClientId: number,
  ): Promise<AccesoPortal[]> {
    await this.clienteDeLaEmpresa(companyId, salesClientId);
    const filas = await this.prisma.$queryRawUnsafe<FilaAcceso[]>(
      `SELECT ${COLUMNAS} FROM "CustodiaPortalUsuario"
       WHERE "companyId" = $1 AND "salesClientId" = $2 ORDER BY "activo" DESC, lower("nombre") ASC, "id" ASC`,
      companyId,
      salesClientId,
    );
    return filas.map((f) => aAccesoPortal(f));
  }

  async crear(
    companyId: number,
    userId: number,
    salesClientId: number,
    dto: { nombre: string; email: string },
  ): Promise<ResultadoEnlaceAcceso> {
    await this.clienteDeLaEmpresa(companyId, salesClientId);
    const nombre = (dto.nombre ?? '').trim().slice(0, 120);
    const email = normalizarCorreoPortal(dto.email);
    if (!nombre)
      throw new BadRequestException('Escribe el nombre de la persona.');
    if (!esCorreoPortalValido(email))
      throw new BadRequestException('El correo no es válido.');

    const [{ n }] = await this.prisma.$queryRaw<{ n: number }[]>`
      SELECT COUNT(*)::int AS "n" FROM "CustodiaPortalUsuario" WHERE "companyId" = ${companyId} AND "salesClientId" = ${salesClientId}`;
    if (n >= MAX_ACCESOS_POR_CLIENTE) {
      throw new BadRequestException(
        `Un cliente puede tener hasta ${MAX_ACCESOS_POR_CLIENTE} accesos.`,
      );
    }

    const token = generarTokenEnlacePortal();
    const vence = new Date(Date.now() + VIGENCIA_INVITACION_HORAS * 3600_000);
    const filas = await this.prisma.$queryRawUnsafe<FilaAcceso[]>(
      `INSERT INTO "CustodiaPortalUsuario"
         ("companyId", "salesClientId", "email", "nombre", "invitacionTokenHash", "invitacionVence", "creadoPor")
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT ("companyId", "email") DO NOTHING
       RETURNING ${COLUMNAS}`,
      companyId,
      salesClientId,
      email,
      nombre,
      hashearTokenPortal(token),
      vence,
      userId,
    );
    if (!filas[0])
      throw new BadRequestException('Ya existe un acceso con ese correo.');
    return this.entregar(
      filas[0],
      token,
      'INVITACION',
      VIGENCIA_INVITACION_HORAS,
      companyId,
    );
  }

  /** Un enlace nuevo (el anterior deja de valer). Sirve para una invitación vencida o para que el cliente recupere su acceso. */
  async reenviar(
    companyId: number,
    salesClientId: number,
    accesoId: number,
  ): Promise<ResultadoEnlaceAcceso> {
    const f = await this.filaDe(companyId, salesClientId, accesoId);
    if (!f.activo) throw new BadRequestException('Activa el acceso primero.');
    const tipo = f.debeDefinirContrasena ? 'INVITACION' : 'RESTABLECER';
    const horas =
      tipo === 'INVITACION'
        ? VIGENCIA_INVITACION_HORAS
        : VIGENCIA_RESTABLECER_HORAS;
    const token = await this.emitirEnlace(f.id, companyId, horas);
    const actual = await this.filaDe(companyId, salesClientId, accesoId);
    return this.entregar(actual, token, tipo, horas, companyId);
  }

  async desactivar(
    companyId: number,
    userId: number,
    salesClientId: number,
    accesoId: number,
  ): Promise<AccesoPortal> {
    await this.filaDe(companyId, salesClientId, accesoId);
    const filas = await this.prisma.$queryRawUnsafe<FilaAcceso[]>(
      `UPDATE "CustodiaPortalUsuario"
       SET "activo" = false, "desactivadoEn" = now(), "desactivadoPor" = $4,
           "invitacionTokenHash" = NULL, "invitacionVence" = NULL
       WHERE "id" = $1 AND "companyId" = $2 AND "salesClientId" = $3
       RETURNING ${COLUMNAS}`,
      accesoId,
      companyId,
      salesClientId,
      userId,
    );
    // Quien estaba dentro sale ya: todas sus sesiones se revocan.
    await this.prisma
      .$executeRaw`UPDATE "CustodiaPortalSesion" SET "revocada" = true WHERE "usuarioId" = ${accesoId}`;
    return aAccesoPortal(filas[0]);
  }

  async activar(
    companyId: number,
    salesClientId: number,
    accesoId: number,
  ): Promise<AccesoPortal> {
    await this.filaDe(companyId, salesClientId, accesoId);
    const filas = await this.prisma.$queryRawUnsafe<FilaAcceso[]>(
      `UPDATE "CustodiaPortalUsuario"
       SET "activo" = true, "desactivadoEn" = NULL, "desactivadoPor" = NULL
       WHERE "id" = $1 AND "companyId" = $2 AND "salesClientId" = $3
       RETURNING ${COLUMNAS}`,
      accesoId,
      companyId,
      salesClientId,
    );
    return aAccesoPortal(filas[0]);
  }

  // ───────────────────────────── Enlaces y correo ─────────────────────────────

  /** Guarda un enlace nuevo (solo su hash) y devuelve el token en claro. Un enlace nuevo anula el anterior. */
  async emitirEnlace(
    usuarioId: number,
    companyId: number,
    horas: number,
  ): Promise<string> {
    const token = generarTokenEnlacePortal();
    await this.prisma.$executeRaw`
      UPDATE "CustodiaPortalUsuario"
      SET "invitacionTokenHash" = ${hashearTokenPortal(token)},
          "invitacionVence" = ${new Date(Date.now() + horas * 3600_000)}
      WHERE "id" = ${usuarioId} AND "companyId" = ${companyId}`;
    return token;
  }

  private async empresaDe(companyId: number) {
    const e = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { name: true, slug: true },
    });
    return { nombre: e?.name ?? '', slug: e?.slug ?? null };
  }

  private async entregar(
    f: FilaAcceso,
    token: string,
    tipo: 'INVITACION' | 'RESTABLECER',
    horas: number,
    companyId: number,
  ): Promise<ResultadoEnlaceAcceso> {
    const empresa = await this.empresaDe(companyId);
    const enlace = enlaceDefinirContrasena(
      process.env.FRONTEND_URL || '',
      token,
      empresa.slug,
    );
    const envio = await this.enviarCorreo({
      companyId,
      para: f.email,
      nombre: f.nombre,
      empresa: empresa.nombre,
      enlace,
      tipo,
      horas,
    });
    return {
      acceso: aAccesoPortal(f),
      enlace,
      correoEnviado: envio.enviado,
      correoMensaje: envio.mensaje,
    };
  }

  /**
   * Manda el correo del enlace. NUNCA lanza: si falla, la oficina igual recibe el enlace para pasarlo por WhatsApp.
   * Fuera de producción solo sale a las cuentas de prueba permitidas (CORREO_PRUEBA_PERMITIDOS, por defecto
   * test@gemeseg.com), igual que el envío de guías al cliente.
   */
  async enviarCorreo(e: {
    companyId: number;
    para: string;
    nombre: string;
    empresa: string;
    enlace: string;
    tipo: 'INVITACION' | 'RESTABLECER';
    horas: number;
  }): Promise<{ enviado: boolean; mensaje: string | null }> {
    const produccion = process.env.NODE_ENV === 'production';
    const destino = destinoDeCorreoPermitido(e.para, {
      produccion,
      permitidosCrudo: process.env.CORREO_PRUEBA_PERMITIDOS,
    });
    if (!destino.enviar) {
      this.logger.warn(
        `Correo del portal a ${e.para} omitido en pruebas (solo se envía a: ${destino.permitidos.join(', ')}).`,
      );
      return {
        enviado: false,
        mensaje:
          'Este entorno es de pruebas y no envía correos a esa dirección. Copia el enlace y envíalo tú.',
      };
    }
    try {
      const { asunto, texto } = correoDefinirContrasena({
        tipo: e.tipo,
        nombre: e.nombre,
        empresa: e.empresa || 'Tu proveedor de custodias',
        enlace: e.enlace,
        horas: e.horas,
      });
      // Remitente: el que la empresa configuró en «Configurar notificaciones», como el resto de correos del sistema.
      const notif = await this.prisma.notificationConfig.findUnique({
        where: { companyId: e.companyId },
      });
      await this.mail.sendMail({
        to: e.para,
        subject: asunto,
        bodyText: texto,
        from: notif?.senderEmail ?? null,
        fromName: notif?.senderName ?? null,
      });
      return { enviado: true, mensaje: null };
    } catch (err) {
      this.logger.error(
        `No se pudo enviar el correo del portal a ${e.para}: ${(err as Error)?.message}`,
      );
      return {
        enviado: false,
        mensaje: esErrorSinRemitente(err)
          ? `${MENSAJE_SIN_REMITENTE} Mientras tanto, copia el enlace y envíalo tú.`
          : 'No se pudo enviar el correo. Copia el enlace y envíalo tú.',
      };
    }
  }
}
