import { BadRequestException, CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { hashear, normalizarCodigo } from '../../bitacora/bitacora-extension.util';
import {
  HASH_PIN_FALSO,
  esPinValido,
  generarTokenCelular,
  generarTokenSesion,
  hashearToken,
  normalizarCedula,
  tokenCelularDeCabecera,
  tokenSesionDeCabecera,
  verificarPin,
} from './guardia-seguridad.util';

export interface CelularGuardia {
  id: number;
  companyId: number;
  nombre: string;
  /** Celular fijo del puesto: solo sirve para ese puesto. null = celular personal. */
  puestoId: number | null;
}

export interface SesionGuardia {
  id: number;
  companyId: number;
  dispositivoId: number;
  cedula: string;
  nombre: string;
}

/** Lo que las rutas de la app leen de la petición (los guards lo dejan puesto). */
export interface PeticionGuardia {
  headers: Record<string, string | string[] | undefined>;
  ip?: string;
  celular?: CelularGuardia;
  sesion?: SesionGuardia;
}

const MENSAJE_CELULAR = 'Este celular ya no está vinculado. Pide un código nuevo a Operaciones.';
const MENSAJE_SESION = 'Tu sesión terminó. Entra de nuevo con tu cédula y tu PIN.';
const MENSAJE_PIN_MALO = 'Cédula o PIN incorrectos';
const MENSAJE_BLOQUEO = 'Demasiados intentos. Espera 15 minutos o pide ayuda a Operaciones';
const FALLOS_PARA_BLOQUEO = 5;
const ULTIMO_USO_CADA_MS = 60_000;
/** Un turno dura hasta 12-24 h; este tope evita sesiones eternas en un celular perdido o compartido. */
const VIDA_SESION_HORAS = 26;

/**
 * Acceso de la app del guardia (2026-12-07): el celular se vincula con un código de un solo uso (token `gd_…`) y cada
 * guardia entra con su cédula y su PIN (sesión `gs_…`). Solo se guardan hashes. Una sesión abierta por celular: en un
 * celular fijo del puesto, al entrar el siguiente guardia se cierra la del anterior. Así nadie marca por otro.
 */
@Injectable()
export class GuardiaAuthService {
  private readonly logger = new Logger(GuardiaAuthService.name);
  private readonly ultimoUsoAnotado = new Map<number, number>();

  constructor(private readonly prisma: PrismaService) {}

  async vincular(codigoCrudo: unknown): Promise<{ token: string; nombre: string }> {
    const codigo = normalizarCodigo(codigoCrudo);
    const filas = codigo
      ? await this.prisma.$queryRaw<{ companyId: number; nombre: string; puestoId: number | null; creadoPor: number | null; dispositivoId: number | null }[]>`
          DELETE FROM "GuardiaDispositivoCodigo"
          WHERE "codigoHash" = ${hashear(codigo)} AND "expiraEn" > now()
          RETURNING "companyId", "nombre", "puestoId", "creadoPor", "dispositivoId"`
      : [];
    const fila = filas[0];
    if (!fila) throw new BadRequestException('El código no es válido o ya venció. Pide uno nuevo a Operaciones.');
    const token = generarTokenCelular();
    if (fila.dispositivoId) {
      const reactivados = await this.prisma.$queryRaw<{ nombre: string }[]>`
        UPDATE "GuardiaDispositivo"
        SET "tokenHash" = ${hashearToken(token)}, "revocadoEn" = NULL, "intentosFallidos" = 0, "bloqueadoHasta" = NULL
        WHERE "id" = ${fila.dispositivoId} AND "companyId" = ${fila.companyId}
        RETURNING "nombre"`;
      if (reactivados[0]) return { token, nombre: reactivados[0].nombre };
    }
    await this.prisma.$executeRaw`
      INSERT INTO "GuardiaDispositivo" ("companyId", "nombre", "puestoId", "tokenHash", "creadoPor")
      VALUES (${fila.companyId}, ${fila.nombre}, ${fila.puestoId}, ${hashearToken(token)}, ${fila.creadoPor})`;
    return { token, nombre: fila.nombre };
  }

  async autenticarCelular(token: string): Promise<CelularGuardia | null> {
    const filas = await this.prisma.$queryRaw<CelularGuardia[]>`
      SELECT "id", "companyId", "nombre", "puestoId" FROM "GuardiaDispositivo"
      WHERE "tokenHash" = ${hashearToken(token)} AND "revocadoEn" IS NULL`;
    const f = filas[0];
    if (!f) return null;
    this.anotarUso(f.id);
    return f;
  }

  private anotarUso(id: number) {
    const ahora = Date.now();
    if (ahora - (this.ultimoUsoAnotado.get(id) ?? 0) < ULTIMO_USO_CADA_MS) return;
    this.ultimoUsoAnotado.set(id, ahora);
    this.prisma.$executeRaw`UPDATE "GuardiaDispositivo" SET "ultimoUso" = now() WHERE "id" = ${id}`.catch((err) =>
      this.logger.warn(`No se pudo anotar el uso del celular de guardia ${id}: ${(err as Error).message}`),
    );
  }

  async autenticarSesion(celular: CelularGuardia, token: string): Promise<SesionGuardia | null> {
    const filas = await this.prisma.$queryRaw<{ id: number; cedula: string; nombre: string }[]>`
      SELECT s."id", s."cedula", s."nombre" FROM "GuardiaSesion" s
      WHERE s."tokenHash" = ${hashearToken(token)} AND s."dispositivoId" = ${celular.id} AND s."cerradaEn" IS NULL
        AND s."creadaEn" > now() - (${VIDA_SESION_HORAS}::int * interval '1 hour')
        AND EXISTS (SELECT 1 FROM "GuardiaPin" p WHERE p."companyId" = ${celular.companyId} AND p."cedula" = s."cedula")`;
    const s = filas[0];
    if (!s) return null;
    return { id: s.id, companyId: celular.companyId, dispositivoId: celular.id, cedula: s.cedula, nombre: s.nombre };
  }

  async iniciarSesion(celular: CelularGuardia, cedulaCruda: unknown, pinCrudo: unknown): Promise<{ sesion: string; nombre: string; cedula: string }> {
    const estado = await this.prisma.$queryRaw<{ bloqueadoHasta: Date | null }[]>`
      SELECT "bloqueadoHasta" FROM "GuardiaDispositivo" WHERE "id" = ${celular.id}`;
    const bloqueo = estado[0]?.bloqueadoHasta ?? null;
    if (bloqueo && bloqueo.getTime() > Date.now()) throw new HttpException(MENSAJE_BLOQUEO, HttpStatus.TOO_MANY_REQUESTS);
    if (bloqueo) {
      await this.prisma.$executeRaw`UPDATE "GuardiaDispositivo" SET "intentosFallidos" = 0, "bloqueadoHasta" = NULL WHERE "id" = ${celular.id}`;
    }
    const cedula = normalizarCedula(cedulaCruda);
    const pinFila = cedula
      ? (await this.prisma.$queryRaw<{ pinHash: string; nombre: string }[]>`
          SELECT "pinHash", "nombre" FROM "GuardiaPin" WHERE "companyId" = ${celular.companyId} AND "cedula" = ${cedula}`)[0]
      : undefined;
    // Siempre se gasta el mismo tiempo, exista o no la cédula.
    const pinOk = await verificarPin(esPinValido(pinCrudo) ? pinCrudo : '0000', pinFila?.pinHash ?? HASH_PIN_FALSO);
    if (!pinFila || !pinOk || !esPinValido(pinCrudo)) {
      await this.anotarFallo(celular.id);
      throw new BadRequestException(MENSAJE_PIN_MALO);
    }
    // Listado propio de Operaciones (2026-12-08): un guardia dado de baja ya no entra a la app. Sin fila en el listado, sigue como hoy.
    const baja = await this.prisma.$queryRaw<{ activo: boolean }[]>`
      SELECT "activo" FROM "OpGuardia" WHERE "companyId" = ${celular.companyId} AND "cedula" = ${cedula} LIMIT 1`.catch(() => []);
    if (baja[0] && !baja[0].activo) throw new BadRequestException('Este guardia está de baja. Habla con Operaciones.');
    const token = generarTokenSesion();
    await this.prisma.$executeRaw`
      UPDATE "GuardiaSesion" SET "cerradaEn" = now() WHERE "dispositivoId" = ${celular.id} AND "cerradaEn" IS NULL`;
    await this.prisma.$executeRaw`
      INSERT INTO "GuardiaSesion" ("companyId", "dispositivoId", "cedula", "nombre", "tokenHash")
      VALUES (${celular.companyId}, ${celular.id}, ${cedula}, ${pinFila.nombre}, ${hashearToken(token)})`;
    await this.prisma.$executeRaw`UPDATE "GuardiaDispositivo" SET "intentosFallidos" = 0, "bloqueadoHasta" = NULL WHERE "id" = ${celular.id}`;
    return { sesion: token, nombre: pinFila.nombre, cedula };
  }

  private async anotarFallo(dispositivoId: number): Promise<void> {
    const filas = await this.prisma.$queryRaw<{ bloqueadoHasta: Date | null }[]>`
      UPDATE "GuardiaDispositivo"
      SET "intentosFallidos" = "intentosFallidos" + 1,
          "bloqueadoHasta" = CASE WHEN "intentosFallidos" + 1 >= ${FALLOS_PARA_BLOQUEO} THEN now() + interval '15 minutes' ELSE "bloqueadoHasta" END
      WHERE "id" = ${dispositivoId}
      RETURNING "bloqueadoHasta"`;
    const hasta = filas[0]?.bloqueadoHasta;
    if (hasta && hasta.getTime() > Date.now()) {
      this.logger.warn(`Celular de guardia ${dispositivoId} bloqueado 15 minutos por intentos fallidos de PIN.`);
      throw new HttpException(MENSAJE_BLOQUEO, HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  async cerrarSesion(sesion: SesionGuardia): Promise<void> {
    await this.prisma.$executeRaw`UPDATE "GuardiaSesion" SET "cerradaEn" = now() WHERE "id" = ${sesion.id}`;
  }

  mensajeCelularInvalido() {
    return new UnauthorizedException(MENSAJE_CELULAR);
  }
  mensajeSesionInvalida() {
    return new UnauthorizedException(MENSAJE_SESION);
  }
}

/** Identifica el celular por su token (`Authorization: Bearer gd_…`). No es una sesión de la app de oficina. */
@Injectable()
export class GuardiaCelularGuard implements CanActivate {
  constructor(private readonly auth: GuardiaAuthService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<PeticionGuardia>();
    const token = tokenCelularDeCabecera(req.headers['authorization']);
    const celular = token ? await this.auth.autenticarCelular(token) : null;
    if (!celular) throw this.auth.mensajeCelularInvalido();
    req.celular = celular;
    return true;
  }
}

/** El guardia que entró en ese celular (`X-Sesion-Guardia: gs_…`). Va DESPUÉS de GuardiaCelularGuard. */
@Injectable()
export class GuardiaSesionGuard implements CanActivate {
  constructor(private readonly auth: GuardiaAuthService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<PeticionGuardia>();
    if (!req.celular) throw this.auth.mensajeCelularInvalido();
    const token = tokenSesionDeCabecera(req.headers['x-sesion-guardia']);
    const sesion = token ? await this.auth.autenticarSesion(req.celular, token) : null;
    if (!sesion) throw this.auth.mensajeSesionInvalida();
    req.sesion = sesion;
    return true;
  }
}
