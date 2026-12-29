import {
  BadRequestException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthThrottleService } from '../auth/auth-throttle.service';
import { CustodiasPortalAccesosService } from './custodias-portal-accesos.service';
import {
  HASH_CONTRASENA_FALSO,
  MENSAJE_CREDENCIALES,
  MENSAJE_ENLACE_INVALIDO,
  MENSAJE_SESION_PORTAL,
  TOPE_SESION_DIAS,
  VIDA_SESION_DIAS,
  VIGENCIA_INVITACION_HORAS,
  VIGENCIA_RESTABLECER_HORAS,
  enlaceDefinirContrasena,
  esCorreoPortalValido,
  esTokenEnlacePortal,
  generarTokenSesionPortal,
  hashearContrasena,
  hashearTokenPortal,
  motivoContrasenaDebil,
  normalizarCorreoPortal,
  verificarContrasena,
  type ClientePortal,
} from './custodias-portal.util';
import { urlFrontend } from '../../common/utils/frontend-url.util';

/** La marca de la empresa para pintar el portal (mismos campos que la pantalla de entrada de la app). */
export interface EmpresaPortal {
  nombre: string;
  slug: string;
  /** Tal cual está en la empresa: el front la resuelve con `resolveLogoUrl` (como el resto de la app). */
  logoUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  bgColor: string;
  textColor: string;
}

export interface PerfilPortal {
  nombre: string;
  email: string;
  cliente: { id: number; nombre: string };
  empresa: EmpresaPortal;
}

export interface SesionPortal {
  token: string;
  vence: string;
  perfil: PerfilPortal;
}

interface FilaCandidato {
  id: number;
  companyId: number;
  salesClientId: number;
  nombre: string;
  email: string;
  passwordHash: string | null;
}

interface FilaEnlace {
  id: number;
  companyId: number;
  salesClientId: number;
  nombre: string;
  email: string;
  debeDefinirContrasena: boolean;
}

const RENOVAR_SESION_SI_FALTA_MENOS_DE_MS = 6 * 24 * 3600_000 + 23 * 3600_000;

/**
 * Entrada al portal de clientes (2026-12-04): correo + contraseña, sesión opaca `cp_…` (se guarda su sha256), crear o
 * restablecer la contraseña con un enlace de un solo uso, y los límites de intentos. Es una puerta APARTE de la de
 * app.gemeseg: no usa la tabla User ni el JWT, y su token no sirve en ninguna ruta interna.
 */
@Injectable()
export class CustodiasPortalAuthService {
  private readonly logger = new Logger(CustodiasPortalAuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly throttle: AuthThrottleService,
    private readonly accesos: CustodiasPortalAccesosService,
  ) {}

  // ───────────────────────────── Perfil ─────────────────────────────

  private async empresa(companyId: number): Promise<EmpresaPortal> {
    const e = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: {
        name: true,
        slug: true,
        logoUrl: true,
        primaryColor: true,
        secondaryColor: true,
        accentColor: true,
        bgColor: true,
        textColor: true,
      },
    });
    return {
      nombre: e?.name ?? '',
      slug: e?.slug ?? '',
      logoUrl: e?.logoUrl ?? null,
      primaryColor: e?.primaryColor ?? '#100F31',
      secondaryColor: e?.secondaryColor ?? '#12375F',
      accentColor: e?.accentColor ?? '#EE3B1B',
      bgColor: e?.bgColor ?? '#f8fafc',
      textColor: e?.textColor ?? '#1e293b',
    };
  }

  async perfil(
    c: Pick<ClientePortal, 'companyId' | 'salesClientId' | 'nombre' | 'email'>,
  ): Promise<PerfilPortal> {
    const [cliente, empresa] = await Promise.all([
      this.prisma.salesClient.findFirst({
        where: { id: c.salesClientId, companyId: c.companyId },
        select: { id: true, name: true },
      }),
      this.empresa(c.companyId),
    ]);
    return {
      nombre: c.nombre,
      email: c.email,
      cliente: { id: c.salesClientId, nombre: cliente?.name ?? '' },
      empresa,
    };
  }

  // ───────────────────────────── Sesión ─────────────────────────────

  private async abrirSesion(f: {
    id: number;
    companyId: number;
    salesClientId: number;
    nombre: string;
    email: string;
  }): Promise<SesionPortal> {
    const token = generarTokenSesionPortal();
    const vence = new Date(Date.now() + VIDA_SESION_DIAS * 24 * 3600_000);
    await this.prisma.$executeRaw`
      INSERT INTO "CustodiaPortalSesion" ("tokenHash", "usuarioId", "companyId", "vence")
      VALUES (${hashearTokenPortal(token)}, ${f.id}, ${f.companyId}, ${vence})`;
    await this.prisma
      .$executeRaw`UPDATE "CustodiaPortalUsuario" SET "ultimoIngresoEn" = now() WHERE "id" = ${f.id}`;
    // Sesiones ya vencidas de esta persona: se limpian de paso (la tabla no crece sin fin).
    await this.prisma.$executeRaw`
      DELETE FROM "CustodiaPortalSesion" WHERE "usuarioId" = ${f.id} AND ("vence" < now() OR "revocada" = true)`;
    return { token, vence: vence.toISOString(), perfil: await this.perfil(f) };
  }

  /**
   * Quién es el dueño de ese token. null si no existe, se revocó, venció, pasó el tope de 30 días o el acceso se
   * desactivó. La sesión se renueva sola (7 días desde el último uso) sin pasar del tope.
   */
  async autenticar(token: string): Promise<ClientePortal | null> {
    const filas = await this.prisma.$queryRaw<
      {
        sesionId: number;
        vence: Date;
        creadaEn: Date;
        usuarioId: number;
        companyId: number;
        salesClientId: number;
        nombre: string;
        email: string;
      }[]
    >`
      SELECT s."id" AS "sesionId", s."vence", s."creadaEn", u."id" AS "usuarioId", u."companyId", u."salesClientId",
             u."nombre", u."email"
      FROM "CustodiaPortalSesion" s
      JOIN "CustodiaPortalUsuario" u ON u."id" = s."usuarioId"
      WHERE s."tokenHash" = ${hashearTokenPortal(token)} AND s."revocada" = false AND s."vence" > now()
        AND s."companyId" = u."companyId" AND u."activo" = true AND u."debeDefinirContrasena" = false`;
    const f = filas[0];
    if (!f) return null;
    const tope = f.creadaEn.getTime() + TOPE_SESION_DIAS * 24 * 3600_000;
    if (tope <= Date.now()) return null;
    if (f.vence.getTime() - Date.now() < RENOVAR_SESION_SI_FALTA_MENOS_DE_MS) {
      const nuevoVence = new Date(
        Math.min(Date.now() + VIDA_SESION_DIAS * 24 * 3600_000, tope),
      );
      this.prisma
        .$executeRaw`UPDATE "CustodiaPortalSesion" SET "vence" = ${nuevoVence}, "ultimoUsoEn" = now() WHERE "id" = ${f.sesionId}`.catch(
        (err) =>
          this.logger.warn(
            `No se pudo renovar la sesión del portal: ${(err as Error).message}`,
          ),
      );
    }
    return {
      usuarioId: f.usuarioId,
      sesionId: f.sesionId,
      companyId: f.companyId,
      salesClientId: f.salesClientId,
      nombre: f.nombre,
      email: f.email,
    };
  }

  mensajeSesionInvalida(): UnauthorizedException {
    return new UnauthorizedException(MENSAJE_SESION_PORTAL);
  }

  async salir(c: ClientePortal): Promise<void> {
    await this.prisma
      .$executeRaw`UPDATE "CustodiaPortalSesion" SET "revocada" = true WHERE "id" = ${c.sesionId}`;
  }

  // ───────────────────────────── Entrar ─────────────────────────────

  /**
   * Correo + contraseña. Siempre el mismo mensaje de error (no revela si el correo existe) y siempre se gasta el mismo
   * tiempo; 5 fallos en 15 minutos bloquean ese correo 15 minutos (`AuthAttempt`, como el login de la app).
   */
  async ingresar(
    emailCrudo: unknown,
    contrasenaCruda: unknown,
    empresaSlug?: string,
  ): Promise<SesionPortal> {
    const email = normalizarCorreoPortal(emailCrudo);
    const contrasena =
      typeof contrasenaCruda === 'string' ? contrasenaCruda : '';
    const clave = AuthThrottleService.claveCorreo('portal-login', email);
    await this.throttle.asegurarNoBloqueado(clave);

    const candidatos = esCorreoPortalValido(email)
      ? await this.prisma.$queryRaw<FilaCandidato[]>`
          SELECT u."id", u."companyId", u."salesClientId", u."nombre", u."email", u."passwordHash"
          FROM "CustodiaPortalUsuario" u
          JOIN "Company" c ON c."id" = u."companyId"
          WHERE u."email" = ${email} AND u."activo" = true AND u."debeDefinirContrasena" = false
            AND u."passwordHash" IS NOT NULL
            AND (${empresaSlug ?? null}::text IS NULL OR c."slug" = ${empresaSlug ?? null})
          ORDER BY u."id" ASC LIMIT 5`
      : [];

    let elegido: FilaCandidato | null = null;
    if (candidatos.length === 0) {
      // Gasta el mismo tiempo que un correo real.
      await verificarContrasena(contrasena, HASH_CONTRASENA_FALSO);
    }
    for (const c of candidatos) {
      // Normalmente hay uno solo; con el mismo correo en dos empresas gana la primera cuya contraseña coincide.
      const coincide = await verificarContrasena(contrasena, c.passwordHash);
      if (coincide && !elegido) elegido = c;
    }
    if (!elegido) {
      await this.throttle.registrarIntento(clave);
      throw new UnauthorizedException(MENSAJE_CREDENCIALES);
    }
    await this.throttle.reiniciar(clave);
    return this.abrirSesion(elegido);
  }

  // ───────────────────────────── Crear / restablecer la contraseña ─────────────────────────────

  private async usuarioDelEnlace(token: unknown): Promise<FilaEnlace | null> {
    if (!esTokenEnlacePortal(token)) return null;
    const filas = await this.prisma.$queryRaw<FilaEnlace[]>`
      SELECT "id", "companyId", "salesClientId", "nombre", "email", "debeDefinirContrasena"
      FROM "CustodiaPortalUsuario"
      WHERE "invitacionTokenHash" = ${hashearTokenPortal(token)} AND "invitacionVence" > now() AND "activo" = true`;
    return filas[0] ?? null;
  }

  /** Para que la pantalla del enlace sepa si sirve, a quién saluda y con qué marca se pinta. Un enlace malo no es un error. */
  async validarEnlace(token: unknown) {
    const f = await this.usuarioDelEnlace(token);
    if (!f) return { valido: false as const };
    return {
      valido: true as const,
      nombre: f.nombre,
      email: f.email,
      /** true: es la invitación (primera contraseña). false: restablecer. */
      esInvitacion: f.debeDefinirContrasena,
      empresa: await this.empresa(f.companyId),
    };
  }

  /**
   * Cambia la contraseña con el enlace del correo (invitación o restablecer). El enlace se gasta de forma atómica: aunque
   * lleguen dos peticiones a la vez, solo una gana. Cierra las demás sesiones de esa persona y deja la nueva abierta.
   */
  async definirContrasena(
    token: unknown,
    contrasena: unknown,
  ): Promise<SesionPortal> {
    const f = await this.usuarioDelEnlace(token);
    if (!f) throw new BadRequestException(MENSAJE_ENLACE_INVALIDO);
    const motivo = motivoContrasenaDebil(contrasena, {
      email: f.email,
      nombre: f.nombre,
    });
    if (motivo) throw new BadRequestException(motivo);
    const hash = await hashearContrasena(contrasena as string);
    const gastado = await this.prisma.$queryRaw<{ id: number }[]>`
      UPDATE "CustodiaPortalUsuario"
      SET "passwordHash" = ${hash}, "debeDefinirContrasena" = false, "invitacionTokenHash" = NULL, "invitacionVence" = NULL
      WHERE "id" = ${f.id} AND "invitacionTokenHash" = ${hashearTokenPortal(token as string)}
        AND "invitacionVence" > now() AND "activo" = true
      RETURNING "id"`;
    if (!gastado[0]) throw new BadRequestException(MENSAJE_ENLACE_INVALIDO);
    // Cambiar la contraseña cierra todas las sesiones anteriores de esa persona.
    await this.prisma
      .$executeRaw`UPDATE "CustodiaPortalSesion" SET "revocada" = true WHERE "usuarioId" = ${f.id}`;
    await this.throttle.reiniciar(
      AuthThrottleService.claveCorreo('portal-login', f.email),
    );
    return this.abrirSesion(f);
  }

  /**
   * «Olvidé mi contraseña»: responde SIEMPRE lo mismo, exista o no el correo (así no se averigua quién tiene acceso).
   * Cada solicitud cuenta para el límite, exista o no el correo.
   */
  async olvide(emailCrudo: unknown, empresaSlug?: string) {
    const respuesta = {
      mensaje:
        'Si ese correo tiene acceso al portal, te enviamos un enlace para crear una contraseña nueva. Revisa tu bandeja y la carpeta de spam.',
    };
    const email = normalizarCorreoPortal(emailCrudo);
    const clave = AuthThrottleService.claveCorreo('portal-olvide', email);
    await this.throttle.asegurarNoBloqueado(clave);
    await this.throttle.registrarIntento(clave);
    if (!esCorreoPortalValido(email)) return respuesta;

    try {
      const filas = await this.prisma.$queryRaw<
        {
          id: number;
          companyId: number;
          nombre: string;
          email: string;
          debeDefinirContrasena: boolean;
          empresa: string;
          slug: string;
        }[]
      >`
        SELECT u."id", u."companyId", u."nombre", u."email", u."debeDefinirContrasena", c."name" AS "empresa", c."slug"
        FROM "CustodiaPortalUsuario" u
        JOIN "Company" c ON c."id" = u."companyId"
        WHERE u."email" = ${email} AND u."activo" = true
          AND (${empresaSlug ?? null}::text IS NULL OR c."slug" = ${empresaSlug ?? null})
        ORDER BY u."id" ASC LIMIT 5`;
      for (const u of filas) {
        const tipo = u.debeDefinirContrasena ? 'INVITACION' : 'RESTABLECER';
        const horas =
          tipo === 'INVITACION'
            ? VIGENCIA_INVITACION_HORAS
            : VIGENCIA_RESTABLECER_HORAS;
        const token = await this.accesos.emitirEnlace(u.id, u.companyId, horas);
        await this.accesos.enviarCorreo({
          companyId: u.companyId,
          para: u.email,
          nombre: u.nombre,
          empresa: u.empresa,
          enlace: enlaceDefinirContrasena(
            urlFrontend(),
            token,
            u.slug,
          ),
          tipo,
          horas,
        });
      }
    } catch (err) {
      // El detalle queda en el servidor; a quien pregunta se le sigue dando la respuesta genérica.
      this.logger.error(
        `No se pudo procesar «olvidé mi contraseña» del portal: ${(err as Error)?.message}`,
      );
    }
    return respuesta;
  }
}
