import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ETIQUETA_ROL,
  type RolViaje,
  ROLES_VIAJE,
  esCedulaConPin,
  esRolViaje,
  generarPinSeguro,
  motivoPinDebil,
  hashearPin,
  normalizarCedula,
  texto,
} from './custodias-campo-seguridad.util';

/** Datos del viaje que importan para asignar celular y custodio a cargo. */
export interface PersonalDeViaje {
  choferName?: string | null;
  choferCedula?: string | null;
  custodio1Name?: string | null;
  custodio1Cedula?: string | null;
  custodio2Name?: string | null;
  custodio2Cedula?: string | null;
  custodio3Name?: string | null;
  custodio3Cedula?: string | null;
  custodio4Name?: string | null;
  custodio4Cedula?: string | null;
}

/** Nombre y cédula de cada puesto del viaje (chofer custodio y custodios 1 a 4), con el nombre limpio. */
export function personasDelViaje(v: PersonalDeViaje): { rol: RolViaje; nombre: string; cedula: string }[] {
  const campos: Record<RolViaje, [string | null | undefined, string | null | undefined]> = {
    chofer: [v.choferName, v.choferCedula],
    custodio1: [v.custodio1Name, v.custodio1Cedula],
    custodio2: [v.custodio2Name, v.custodio2Cedula],
    custodio3: [v.custodio3Name, v.custodio3Cedula],
    custodio4: [v.custodio4Name, v.custodio4Cedula],
  };
  return ROLES_VIAJE.map((rol) => ({
    rol,
    nombre: (campos[rol][0] ?? '').trim(),
    cedula: normalizarCedula(campos[rol][1] ?? ''),
  })).filter((p) => !!p.nombre);
}

/**
 * La persona que ve y llena el viaje en el celular (decisión de la dueña, 2026-12-17): SOLO el custodio a cargo. Si el
 * viaje no tiene elegido uno válido, el primer custodio con nombre; el chofer nunca (si no hay custodios, nadie lo ve).
 */
export function personaACargo(v: PersonalDeViaje & { custodioACargo?: string | null }): { rol: RolViaje; nombre: string; cedula: string } | null {
  const custodios = personasDelViaje(v).filter((p) => p.rol !== 'chofer');
  return custodios.find((p) => p.rol === v.custodioACargo) ?? custodios[0] ?? null;
}

export interface PinFila {
  cedula: string;
  nombre: string;
  creadoEn: Date;
  actualizadoEn: Date;
}

/**
 * PIN de los custodios y personal de cada viaje, vistos desde la oficina. Desde 2026-12-17 ya no hay celulares
 * registrados (se quitó «Celulares»): el custodio entra desde cualquier celular con su cédula y su PIN. Solo se guarda
 * el hash del PIN (scrypt): no se puede volver a ver. El nombre del archivo y de la clase se dejan por compatibilidad.
 */
@Injectable()
export class CustodiasDispositivosService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Una persona va en un solo viaje en camino a la vez (antes era «un celular, un viaje en camino»): se llama cuando el
   * viaje pasa a ir en camino. Los viajes programados (listos) no chocan.
   */
  async exigirPersonalLibre(companyId: number, viajeId: number) {
    const filas = await this.prisma.$queryRaw<(PersonalDeViaje & { id: number; numeroGuia: string; custodioACargo: string | null })[]>`
      SELECT "id", "numeroGuia", "custodioACargo", "choferName", "choferCedula", "custodio1Name", "custodio1Cedula", "custodio2Name", "custodio2Cedula",
             "custodio3Name", "custodio3Cedula", "custodio4Name", "custodio4Cedula"
      FROM "Custodia"
      WHERE "companyId" = ${companyId} AND ("id" = ${viajeId} OR ("estado" = 'EN_CAMINO' AND "id" <> ${viajeId}))`;
    const propio = filas.find((f) => f.id === viajeId);
    if (!propio) return;
    const mia = personaACargo(propio)?.cedula;
    if (!mia) return;
    for (const otro of filas) {
      if (otro.id === viajeId) continue;
      const choca = personaACargo(otro);
      if (choca && choca.cedula === mia) {
        throw new ConflictException(`${choca.nombre} ya tiene abierto el viaje ${otro.numeroGuia}. Marca primero su llegada.`);
      }
    }
  }

  // ───────────────────────────── PIN ─────────────────────────────

  async listarPines(companyId: number) {
    const filas = await this.prisma.$queryRaw<PinFila[]>`
      SELECT "cedula", "nombre", "creadoEn", "actualizadoEn" FROM "CustodiaPin"
      WHERE "companyId" = ${companyId} ORDER BY lower("nombre") ASC`;
    return filas;
  }

  /** Cédulas con PIN entre las dadas (para avisar al armar el viaje). */
  async cedulasConPin(companyId: number, cedulas: string[]): Promise<Set<string>> {
    const lista = cedulas.filter(Boolean);
    if (lista.length === 0) return new Set();
    const filas = await this.prisma.$queryRaw<{ cedula: string }[]>`
      SELECT "cedula" FROM "CustodiaPin" WHERE "companyId" = ${companyId} AND "cedula" = ANY(${lista}::text[])`;
    return new Set(filas.map((f) => f.cedula));
  }

  /** Crea un PIN (escrito por la oficina o al azar; reemplaza el anterior). El PIN solo se devuelve aquí, una vez. */
  async crearPin(companyId: number, userId: number, cedulaCruda: unknown, nombreCrudo: unknown, pinCrudo?: unknown) {
    const cedula = normalizarCedula(cedulaCruda);
    if (!esCedulaConPin(cedula)) {
      throw new BadRequestException(
        'Esta persona no tiene cédula registrada; agrégala en Personal antes de darle un PIN',
      );
    }
    const nombre = texto(nombreCrudo, 150);
    if (!nombre) throw new BadRequestException('Escribe el nombre de la persona.');
    // La oficina puede escribir el PIN; si no, se genera uno al azar. Los PIN fáciles de adivinar se rechazan.
    const escrito = typeof pinCrudo === 'string' ? pinCrudo.trim() : '';
    if (escrito) {
      const motivo = motivoPinDebil(escrito);
      if (motivo) throw new BadRequestException(motivo);
    }
    const pin = escrito || generarPinSeguro();
    const pinHash = await hashearPin(pin);
    await this.prisma.$executeRaw`
      INSERT INTO "CustodiaPin" ("companyId", "cedula", "nombre", "pinHash", "creadoPor")
      VALUES (${companyId}, ${cedula}, ${nombre}, ${pinHash}, ${userId})
      ON CONFLICT ("companyId", "cedula")
      DO UPDATE SET "nombre" = EXCLUDED."nombre", "pinHash" = EXCLUDED."pinHash",
                    "creadoPor" = EXCLUDED."creadoPor", "actualizadoEn" = now(),
                    "intentosFallidos" = 0, "bloqueadoHasta" = NULL`;
    // Con un PIN nuevo, lo que estaba abierto con el anterior ya no vale.
    await this.cerrarSesionesDe(companyId, cedula);
    return { cedula, nombre, pin };
  }

  async quitarPin(companyId: number, cedulaCruda: string) {
    const cedula = normalizarCedula(cedulaCruda);
    const n = await this.prisma.$executeRaw`
      DELETE FROM "CustodiaPin" WHERE "companyId" = ${companyId} AND "cedula" = ${cedula}`;
    if (n === 0) throw new NotFoundException('Esa persona no tiene PIN.');
    await this.cerrarSesionesDe(companyId, cedula);
    return { ok: true };
  }

  private async cerrarSesionesDe(companyId: number, cedula: string) {
    await this.prisma.$executeRaw`
      UPDATE "CustodiaSesion" SET "cerradaEn" = now()
      WHERE "cedula" = ${cedula} AND "cerradaEn" IS NULL
        AND "custodiaId" IN (SELECT "id" FROM "Custodia" WHERE "companyId" = ${companyId})`;
  }

  // ───────────────────────────── Asignación al viaje ─────────────────────────────

  // ───────────────────────────── Custodio a cargo ─────────────────────────────

  /**
   * Revisa el custodio a cargo que llega al crear o editar un viaje y devuelve su valor FINAL (undefined = no se toca).
   */
  async validarAsignacion(
    _companyId: number,
    p: {
      custodioACargo?: string | null;
      actual?: { custodioACargo: string | null } | null;
      personal: PersonalDeViaje;
    },
  ): Promise<{ custodioACargo: string | null | undefined }> {
    const actual = p.actual ?? null;
    let custodioACargo: string | null | undefined;
    if (p.custodioACargo !== undefined) {
      const crudo = p.custodioACargo === null ? '' : String(p.custodioACargo).trim();
      if (!crudo) {
        custodioACargo = null;
      } else if (!esRolViaje(crudo)) {
        throw new BadRequestException('El custodio a cargo no es válido.');
      } else if (crudo === 'chofer') {
        throw new BadRequestException('El custodio a cargo debe ser uno de los custodios, no el chofer.');
      } else {
        custodioACargo = crudo;
      }
    }

    // Con el personal final del viaje, el custodio a cargo (nuevo o el que ya tenía) debe tener nombre.
    const finalCustodio = custodioACargo !== undefined ? custodioACargo : (actual?.custodioACargo ?? null);
    if (finalCustodio) {
      const persona = personasDelViaje(p.personal).find((x) => x.rol === finalCustodio);
      if (!persona) {
        throw new BadRequestException(
          `El custodio a cargo (${ETIQUETA_ROL[finalCustodio as RolViaje] ?? finalCustodio}) debe ser una persona del viaje.`,
        );
      }
    }
    return { custodioACargo };
  }

  /** Avisos del viaje para la oficina (no bloquean nada): quién a cargo todavía no tiene PIN. */
  async avisos(
    companyId: number,
    viaje: PersonalDeViaje & { custodioACargo?: string | null },
  ): Promise<string[]> {
    const avisos: string[] = [];
    if (!viaje.custodioACargo || !esRolViaje(viaje.custodioACargo)) return avisos;
    const persona = personasDelViaje(viaje).find((p) => p.rol === viaje.custodioACargo);
    if (!persona) return avisos;
    const conPin = persona.cedula ? await this.cedulasConPin(companyId, [persona.cedula]) : new Set<string>();
    if (!conPin.has(persona.cedula)) avisos.push(`${persona.nombre} todavía no tiene PIN`);
    return avisos;
  }
}
