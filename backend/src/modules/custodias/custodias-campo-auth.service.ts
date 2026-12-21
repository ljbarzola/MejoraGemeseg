import { BadRequestException, HttpException, HttpStatus, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { personaACargo } from './custodias-dispositivos.service';
import {
  HASH_PIN_FALSO,
  type RolViaje,
  esPinValido,
  generarTokenSesion,
  hashearToken,
  normalizarCedula,
  verificarPin,
} from './custodias-campo-seguridad.util';

/** La persona que entró con su cédula y su PIN, sobre el viaje en el que está. */
export interface SesionAutenticada {
  id: number;
  custodiaId: number;
  companyId: number;
  /** Sin celulares registrados (2026-12-17): siempre null; se deja para los registros viejos. */
  dispositivoId: number | null;
  cedula: string;
  nombre: string;
  rol: RolViaje;
}

const MENSAJE_SIN_VIAJE = 'No tienes un viaje asignado por ahora.';
const MENSAJE_SESION = 'Tu sesión terminó. Entra de nuevo con tu cédula y tu PIN.';
const MENSAJE_PIN_MALO = 'Cédula o PIN incorrectos';
const MENSAJE_BLOQUEO = 'Demasiados intentos. Espera 15 minutos o pide ayuda a Operaciones';
const FALLOS_PARA_BLOQUEO = 5;
/** Una sesión vive mientras dure el viaje; este tope evita sesiones eternas en un celular perdido. */
const VIDA_SESION_DIAS = 3;
/** Un viaje terminado se sigue viendo en el celular (solo lectura) este tiempo. */
export const HORAS_SOLO_LECTURA = 12;

/** Lo mínimo del viaje que el celular necesita saber para elegir cuál es el suyo. */
export interface ViajeDelCelular {
  id: number;
  companyId: number;
  numeroGuia: string;
  tipoCustodia: string;
  estado: string;
  cliente: string;
}

/**
 * Autenticación de la página de campo. Desde 2026-12-17 no hay celulares registrados: cualquier celular sirve y la
 * persona entra solo con su cédula y su PIN de 4 dígitos (cs_…, se guarda con hash). El viaje que ve es aquel donde ella
 * es quien va a cargo, el chofer o un custodio (los demás del viaje no lo ven).
 */
@Injectable()
export class CustodiasCampoAuthService {
  private readonly logger = new Logger(CustodiasCampoAuthService.name);

  constructor(private readonly prisma: PrismaService) {}

  // ───────────────────────────── Viaje de la persona ─────────────────────────────

  /**
   * El viaje que ve la persona (2026-12-07, viajes programados), en este orden:
   * 1. el que va en camino;
   * 2. el que acaba de llegar (menos de 15 min): así lo que quedó en la cola del celular termina de subir a SU viaje
   *    y ve el resumen antes de pasar al siguiente;
   * 3. el próximo programado (listo para custodiar), por hora de salida y luego por creación;
   * 4. el último terminado hace menos de 12 h (solo lectura).
   * La cédula se compara ya limpia (sin espacios y en mayúsculas) con la de cada puesto del viaje.
   */
  async viajeDePersona(companyId: number, cedula: string): Promise<ViajeDelCelular | null> {
    if (!cedula) return null;
    const filas = await this.prisma.$queryRaw<(ViajeDelCelular & Record<string, string | Date | null>)[]>`
      SELECT "id", "companyId", "numeroGuia", "tipoCustodia"::text AS "tipoCustodia", "estado"::text AS "estado", "cliente", "custodioACargo",
             "fechaHoraSalida", "fechaHoraLlegada", "updatedAt", "createdAt",
             "choferName", "choferCedula", "custodio1Name", "custodio1Cedula", "custodio2Name", "custodio2Cedula",
             "custodio3Name", "custodio3Cedula", "custodio4Name", "custodio4Cedula"
      FROM "Custodia"
      WHERE "companyId" = ${companyId}
        AND ("estado" IN ('EN_CAMINO', 'LISTO_PARA_CUSTODIAR')
             OR ("estado" = 'LLEGO' AND COALESCE("fechaHoraLlegada", "updatedAt") > now() - (${HORAS_SOLO_LECTURA}::int * interval '1 hour')))
        AND (upper(regexp_replace(COALESCE("choferCedula", ''), '\\s+', '', 'g')) = ${cedula}
             OR upper(regexp_replace(COALESCE("custodio1Cedula", ''), '\\s+', '', 'g')) = ${cedula}
             OR upper(regexp_replace(COALESCE("custodio2Cedula", ''), '\\s+', '', 'g')) = ${cedula}
             OR upper(regexp_replace(COALESCE("custodio3Cedula", ''), '\\s+', '', 'g')) = ${cedula}
             OR upper(regexp_replace(COALESCE("custodio4Cedula", ''), '\\s+', '', 'g')) = ${cedula})`;
    // Doble revisión en código: la persona debe seguir con nombre y esa cédula en algún puesto.
    // Solo quien va a cargo ve el viaje (si cambian quién va a cargo, el anterior deja de verlo).
    const suyos = filas.filter((f) => personaACargo(f as Record<string, string | null>)?.cedula === cedula);
    const ms = (d: unknown) => (d instanceof Date ? d.getTime() : d ? new Date(String(d)).getTime() : 0);
    const llego = (f: (typeof suyos)[number]) => ms(f.fechaHoraLlegada) || ms(f.updatedAt);
    const resumen = (f: (typeof suyos)[number]): ViajeDelCelular => ({
      id: f.id, companyId: f.companyId, numeroGuia: f.numeroGuia, tipoCustodia: f.tipoCustodia, estado: f.estado, cliente: f.cliente,
    });
    const enCamino = suyos.filter((f) => f.estado === 'EN_CAMINO').sort((a, b) => ms(b.fechaHoraSalida) - ms(a.fechaHoraSalida) || b.id - a.id);
    if (enCamino[0]) return resumen(enCamino[0]);
    const llegaron = suyos.filter((f) => f.estado === 'LLEGO').sort((a, b) => llego(b) - llego(a) || b.id - a.id);
    const recien = llegaron.find((f) => llego(f) > Date.now() - 15 * 60_000);
    if (recien) return resumen(recien);
    const sinFecha = Number.MAX_SAFE_INTEGER;
    const programados = suyos
      .filter((f) => f.estado === 'LISTO_PARA_CUSTODIAR')
      .sort((a, b) => (ms(a.fechaHoraSalida) || sinFecha) - (ms(b.fechaHoraSalida) || sinFecha) || ms(a.createdAt) - ms(b.createdAt) || a.id - b.id);
    if (programados[0]) return resumen(programados[0]);
    return llegaron[0] ? resumen(llegaron[0]) : null;
  }

  // ───────────────────────────── Sesión de la persona ─────────────────────────────

  /**
   * La sesión sigue valiendo si no se cerró, es reciente, el viaje que ve la persona sigue siendo el mismo y la
   * persona sigue en el viaje con la misma cédula (la oficina pudo cambiar el personal). null si no.
   */
  async autenticarSesion(token: string): Promise<SesionAutenticada | null> {
    const filas = await this.prisma.$queryRaw<
      { id: number; custodiaId: number; cedula: string; nombre: string; rol: string; dispositivoId: number | null; companyId: number | null }[]
    >`
      SELECT s."id", s."custodiaId", s."cedula", s."nombre", s."rol", s."dispositivoId", c."companyId"
      FROM "CustodiaSesion" s JOIN "Custodia" c ON c."id" = s."custodiaId"
      WHERE s."tokenHash" = ${hashearToken(token)} AND s."cerradaEn" IS NULL
        AND s."creadaEn" > now() - (${VIDA_SESION_DIAS}::int * interval '1 day')`;
    const s = filas[0];
    if (!s || s.companyId === null) return null;
    const viaje = await this.viajeDePersona(s.companyId, s.cedula);
    if (!viaje || viaje.id !== s.custodiaId) return null;
    const yo = await this.aCargoDe(s.custodiaId);
    if (!yo || !yo.cedula || yo.cedula !== s.cedula || yo.rol !== s.rol) return null;
    return {
      id: s.id,
      custodiaId: s.custodiaId,
      companyId: s.companyId,
      dispositivoId: s.dispositivoId ?? null,
      cedula: s.cedula,
      nombre: yo.nombre,
      rol: s.rol as RolViaje,
    };
  }

  mensajeSesionInvalida(): UnauthorizedException {
    return new UnauthorizedException(MENSAJE_SESION);
  }

  private async aCargoDe(custodiaId: number) {
    const filas = await this.prisma.$queryRaw<Record<string, string | null>[]>`
      SELECT "custodioACargo", "choferName", "choferCedula", "custodio1Name", "custodio1Cedula", "custodio2Name", "custodio2Cedula",
             "custodio3Name", "custodio3Cedula", "custodio4Name", "custodio4Cedula"
      FROM "Custodia" WHERE "id" = ${custodiaId}`;
    return filas[0] ? personaACargo(filas[0]) : null;
  }

  /**
   * Entrar con cédula y PIN, desde cualquier celular. Siempre el mismo mensaje de error (no revela si la cédula
   * existe) y 5 fallos seguidos bloquean esa cédula 15 minutos. Si la cédula tiene PIN en varias empresas, vale la
   * empresa donde el PIN coincide y la persona tiene un viaje.
   */
  async iniciarSesion(cedulaCruda: unknown, pinCrudo: unknown): Promise<{ sesion: string; nombre: string; rol: RolViaje; custodiaId: number }> {
    const cedula = normalizarCedula(cedulaCruda);
    const pinValido = esPinValido(pinCrudo);
    const pines = cedula
      ? await this.prisma.$queryRaw<{ id: number; companyId: number; pinHash: string; bloqueadoHasta: Date | null }[]>`
          SELECT "id", "companyId", "pinHash", "bloqueadoHasta" FROM "CustodiaPin" WHERE "cedula" = ${cedula}`
      : [];

    if (pines.some((p) => p.bloqueadoHasta && p.bloqueadoHasta.getTime() > Date.now())) {
      throw new HttpException(MENSAJE_BLOQUEO, HttpStatus.TOO_MANY_REQUESTS);
    }

    // Siempre se gasta el mismo tiempo, exista o no la cédula.
    let acierto: { id: number; companyId: number } | null = null;
    if (pines.length === 0) {
      await verificarPin(pinValido ? (pinCrudo as string) : '0000', HASH_PIN_FALSO);
    }
    for (const p of pines) {
      const ok = await verificarPin(pinValido ? (pinCrudo as string) : '0000', p.pinHash);
      if (ok && pinValido && !acierto) acierto = { id: p.id, companyId: p.companyId };
    }
    if (!acierto) {
      await this.anotarFallo(pines.map((p) => p.id));
      throw new BadRequestException(MENSAJE_PIN_MALO);
    }

    const viaje = await this.viajeDePersona(acierto.companyId, cedula);
    if (!viaje) throw new BadRequestException(MENSAJE_SIN_VIAJE);
    const persona = await this.aCargoDe(viaje.id);
    if (!persona || persona.cedula !== cedula) throw new BadRequestException(MENSAJE_SIN_VIAJE);

    const token = generarTokenSesion();
    // Cada persona tiene una sola sesión abierta a la vez (entrar en otro celular cierra la anterior).
    await this.prisma.$executeRaw`
      UPDATE "CustodiaSesion" SET "cerradaEn" = now() WHERE "cedula" = ${cedula} AND "cerradaEn" IS NULL`;
    await this.prisma.$executeRaw`
      INSERT INTO "CustodiaSesion" ("custodiaId", "dispositivoId", "cedula", "nombre", "rol", "tokenHash")
      VALUES (${viaje.id}, NULL, ${persona.cedula}, ${persona.nombre}, ${persona.rol}, ${hashearToken(token)})`;
    await this.prisma.$executeRaw`
      UPDATE "CustodiaPin" SET "intentosFallidos" = 0, "bloqueadoHasta" = NULL WHERE "id" = ${acierto.id}`;
    return { sesion: token, nombre: persona.nombre, rol: persona.rol, custodiaId: viaje.id };
  }

  /** Suma un fallo a la cédula; al quinto la bloquea 15 minutos. */
  private async anotarFallo(pinIds: number[]): Promise<void> {
    if (pinIds.length === 0) return;
    const filas = await this.prisma.$queryRaw<{ bloqueadoHasta: Date | null }[]>`
      UPDATE "CustodiaPin"
      SET "intentosFallidos" = COALESCE("intentosFallidos", 0) + 1,
          "bloqueadoHasta" = CASE WHEN COALESCE("intentosFallidos", 0) + 1 >= ${FALLOS_PARA_BLOQUEO}
                                  THEN now() + interval '15 minutes' ELSE "bloqueadoHasta" END
      WHERE "id" = ANY(${pinIds}::int[])
      RETURNING "bloqueadoHasta"`;
    if (filas.some((f) => f.bloqueadoHasta && f.bloqueadoHasta.getTime() > Date.now())) {
      this.logger.warn('Una cédula quedó bloqueada 15 minutos por intentos fallidos de PIN.');
      throw new HttpException(MENSAJE_BLOQUEO, HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  async cerrarSesion(sesion: SesionAutenticada): Promise<void> {
    await this.prisma.$executeRaw`UPDATE "CustodiaSesion" SET "cerradaEn" = now() WHERE "id" = ${sesion.id}`;
  }
}
