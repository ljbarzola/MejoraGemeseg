import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { validarDocumentoGuardia } from '../contratacion-publica/guardias-listado/guardias-listado.service';
import { normalizarNombrePersona } from '../personal/utils/nombre-persona.util';
import { esCedulaSintetica } from '../personal/utils/postulacion-validacion.util';
import { mismoNombre, normalizarTexto } from '../contratacion-publica/horarios/horarios-importar.util';
import { cedulaTemporal } from '../contratacion-publica/horarios/importacion-contrato.service';
import { CreatePersonaCustodiaDto } from './dto/create-persona.dto';
import { PonerCedulaPersonaDto } from './dto/poner-cedula.dto';

export interface PersonaCustodia {
  name: string;
  /** Vacía si la persona aún no tiene documento (la clave interna no sale del servidor). */
  cedula: string;
  sinCedula: boolean;
  status: string;
  yaExistia: boolean;
}

/** Los cinco lugares de un viaje donde va una persona: nombre y cédula van en columnas pares. */
const PUESTOS_DE_VIAJE = [
  { nombre: 'choferName', cedula: 'choferCedula' },
  { nombre: 'custodio1Name', cedula: 'custodio1Cedula' },
  { nombre: 'custodio2Name', cedula: 'custodio2Cedula' },
  { nombre: 'custodio3Name', cedula: 'custodio3Cedula' },
  { nombre: 'custodio4Name', cedula: 'custodio4Cedula' },
] as const;

/** Texto de una columna de la fila (los nombres y cédulas de un viaje siempre son texto). */
const texto = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const sinDocumento = (cedula?: string | null) => !cedula?.trim() || esCedulaSintetica(cedula);
/** Mismo nombre sin importar el orden de apellidos, mayúsculas ni tildes (o idéntico si solo tiene una palabra). */
const igualNombre = (a: string, b: string) =>
  mismoNombre(a, b) || (!!normalizarTexto(a) && normalizarTexto(a) === normalizarTexto(b));

/**
 * Personas nuevas desde Operaciones (2026-11-17; desde 2026-12-08 sobre el listado PROPIO de Operaciones y Custodias,
 * tabla "OpGuardia"). El chofer y los custodios de un viaje se eligen de ese listado; si alguien falta, Operaciones lo
 * crea aquí en un momento (solo el nombre es obligatorio; la cédula, el teléfono y el correo son opcionales) y queda en
 * esa misma lista para poder elegirlo. Ya no toca Drive, la ficha ni el padrón de RRHH, y tampoco les avisa: la cédula
 * es la clave con la que se unirán los dos listados en el futuro.
 */
@Injectable()
export class CustodiasPersonalService {
  private readonly logger = new Logger(CustodiasPersonalService.name);

  constructor(private readonly prisma: PrismaService) {}

  async crear(companyId: number, userId: number, dto: CreatePersonaCustodiaDto): Promise<PersonaCustodia> {
    const nombre = normalizarNombrePersona(dto.nombre);
    if (nombre.length < 3) throw new BadRequestException('Escribe los apellidos y nombres.');
    // Cédula o documento (cédula ecuatoriana con su dígito verificador, o pasaporte): OPCIONAL.
    const ingresada = validarDocumentoGuardia(dto.cedula || '');

    const mismos = await this.prisma.$queryRaw<{ nombre: string; cedula: string | null; activo: boolean }[]>`
      SELECT "nombre", "cedula", "activo" FROM "OpGuardia" WHERE "companyId" = ${companyId}`;
    // Sin documento no hay con qué reconocer a la persona, así que se compara por nombre para no duplicarla. Se compara con TODA
    // la lista (con o sin cédula) y sin importar el orden ni si faltan palabras: «Jefferson Alvarado» es «ALVARADO SERNAQUE
    // JEFFERSON BLADIMIR», no una persona nueva (depuración 2026-12-11).
    let existente: (typeof mismos)[number] | undefined;
    if (ingresada) existente = mismos.find((g) => g.cedula === ingresada);
    else {
      const parecidos = mismos.filter((g) => igualNombre(g.nombre, nombre));
      const exacto = parecidos.filter((g) => normalizarTexto(g.nombre) === normalizarTexto(nombre));
      if (parecidos.length > 1 && exacto.length !== 1) {
        throw new ConflictException('Hay varias personas con un nombre parecido en Guardias. Elígela de la lista en lugar de crear una nueva.');
      }
      existente = exacto[0] ?? parecidos[0];
    }
    if (existente) {
      if (!existente.activo) throw new ConflictException('Ese guardia está de baja. Reactívalo en Guardias.');
      return this.comoPersona(existente);
    }

    try {
      await this.prisma.$executeRaw`
        INSERT INTO "OpGuardia" ("companyId", "cedula", "nombre", "telefono", "correo", "area", "origen", "creadoPor", "cargo")
        VALUES (${companyId}, ${ingresada}, ${nombre}, ${dto.telefono?.trim() || null}, ${dto.email?.trim() || null}, 'CUSTODIAS', 'MANUAL', ${userId}, 'Custodio')`;
    } catch (err) {
      if (this.esCedulaRepetida(err)) throw new ConflictException('Ya existe un guardia con esa cédula.');
      this.logger.error(`No se pudo crear a «${nombre}»: ${(err as Error).message}`, (err as Error).stack);
      throw new InternalServerErrorException('No se pudo guardar a la persona. Inténtalo de nuevo.');
    }
    return { name: nombre, cedula: ingresada ?? '', sinCedula: !ingresada, status: 'Inscrito', yaExistia: false };
  }

  private esCedulaRepetida(err: unknown): boolean {
    return /OpGuardia_company_cedula_idx|23505/.test(String((err as Error)?.message ?? ''));
  }

  /**
   * Poner la cédula a quien aparece «Sin cédula» (2026-12-02). Operaciones no edita fichas de RRHH, pero sí puede
   * completar este dato para que el viaje, el horario y Contabilidad dejen de identificar a la persona por su nombre.
   * Desde 2026-12-08 la persona vive en el listado propio ("OpGuardia"); ya no se toca la ficha de RRHH.
   *
   * Todo en UNA transacción y de la empresa del usuario:
   *  - la persona se busca por nombre en el listado de guardias; sus claves internas son la que el importador de horarios
   *    le dio (`SC-` + nombre) y las de sus filas del horario;
   *  - su fila del listado recibe la cédula;
   *  - lo de Operaciones: guardias de puestos, turnos del horario, patrón de rotación, bitácoras, faltas e inventario;
   *  - viajes pasados: solo donde la cédula estaba vacía y el nombre es el mismo; y, para que no se pierda lo ya
   *    registrado, los pagos y ajustes de Contabilidad que identificaban a la persona por su nombre pasan a su cédula.
   * Si la cédula ya es de otra persona no se hace nada y se avisa quién es (no se unen personas aquí).
   */
  async ponerCedula(companyId: number, dto: PonerCedulaPersonaDto): Promise<PersonaCustodia> {
    const nombre = normalizarNombrePersona(dto.nombre);
    if (nombre.length < 3) throw new BadRequestException('Falta el nombre de la persona.');
    const cedula = validarDocumentoGuardia(dto.cedula || '');
    if (!cedula) throw new BadRequestException('Escribe la cédula o el documento.');
    const claveDada = (dto.claveActual || '').trim();
    if (claveDada && !esCedulaSintetica(claveDada)) {
      throw new BadRequestException('Esa persona ya tiene cédula. Para cambiarla, edítala en Guardias.');
    }

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          // 1) ¿La cédula ya es de otra persona? Se mira antes de tocar nada.
          await this.exigirCedulaLibre(tx, companyId, cedula, nombre);

          // 2) La persona: su ficha de RRHH (si la tiene), sus filas de horario y los viajes donde figura sin cédula.
          const fichas = (
            await tx.$queryRaw<{ id: number; nombre: string }[]>`
              SELECT "id", "nombre" FROM "OpGuardia" WHERE "companyId" = ${companyId} AND "cedula" IS NULL`
          ).filter((f) => igualNombre(f.nombre, nombre));
          const ficha = fichas[0] ?? null;

          const filasPuesto = (
            await tx.cPPuestoGuardia.findMany({
              where: { puesto: { companyId } },
              select: { id: true, cedula: true, nombreGuardia: true },
            })
          ).filter((g) => {
            const k = g.cedula?.trim() ?? '';
            return (!!k && k === claveDada) || (sinDocumento(k) && igualNombre(g.nombreGuardia, nombre));
          });

          // Claves internas con las que la persona puede figurar en las tablas de Operaciones.
          const claves = new Set<string>([cedulaTemporal(nombre)]);
          if (claveDada) claves.add(claveDada);
          for (const g of filasPuesto) if (g.cedula?.trim() && esCedulaSintetica(g.cedula)) claves.add(g.cedula.trim());
          const listaClaves = [...claves];

          const viajes = await tx.custodia.findMany({
            where: { companyId, OR: PUESTOS_DE_VIAJE.map((p) => ({ [p.cedula]: '' })) },
          });
          const cambiosViaje: { id: number; data: Record<string, string> }[] = [];
          const nombresEnViajes = new Set<string>();
          for (const v of viajes) {
            const fila = v as unknown as Record<string, unknown>;
            const data: Record<string, string> = {};
            for (const p of PUESTOS_DE_VIAJE) {
              const nombreEnViaje = texto(fila[p.nombre]);
              if (nombreEnViaje && !texto(fila[p.cedula]) && igualNombre(nombreEnViaje, nombre)) {
                data[p.cedula] = cedula;
                nombresEnViajes.add(nombreEnViaje.toLowerCase());
              }
            }
            if (Object.keys(data).length) cambiosViaje.push({ id: v.id, data });
          }

          if (!ficha && filasPuesto.length === 0 && cambiosViaje.length === 0) {
            throw new NotFoundException('No se encontró a esa persona sin cédula. Actualiza la lista e inténtalo de nuevo.');
          }

          // 3) Su fila del listado de guardias.
          if (ficha) await tx.$executeRaw`UPDATE "OpGuardia" SET "cedula" = ${cedula}, "actualizadoEn" = now() WHERE "id" = ${ficha.id} AND "companyId" = ${companyId}`;

          // 4) Operaciones (horarios, bitácoras, faltas, inventario).
          if (filasPuesto.length) {
            await tx.cPPuestoGuardia.updateMany({ where: { id: { in: filasPuesto.map((g) => g.id) } }, data: { cedula } });
          }
          await tx.cPHorarioCelda.updateMany({ where: { cedula: { in: listaClaves }, puesto: { companyId } }, data: { cedula } });
          await tx.cPBitacoraRegistro.updateMany({
            where: { cedula: { in: listaClaves }, bitacora: { companyId } },
            data: { cedula },
          });
          await tx.cPAusencia.updateMany({ where: { companyId, cedula: { in: listaClaves } }, data: { cedula } });
          await tx.cPAusencia.updateMany({
            where: { companyId, reemplazoCedula: { in: listaClaves } },
            data: { reemplazoCedula: cedula },
          });
          await tx.invMovimiento.updateMany({
            where: { companyId, guardiaCedula: { in: listaClaves } },
            data: { guardiaCedula: cedula },
          });
          await tx.invArma.updateMany({
            where: { companyId, guardiaCedula: { in: listaClaves } },
            data: { guardiaCedula: cedula },
          });
          const patrones = await tx.cPPatronRotacion.findMany({ where: { puesto: { companyId } } });
          for (const patron of patrones) {
            const orden = Array.isArray(patron.ordenGuardias)
              ? (patron.ordenGuardias as unknown as { cedula?: string; nombreGuardia?: string }[])
              : [];
            const esDeEstaPersona = (g: { cedula?: string }) => claves.has(String(g?.cedula ?? '').trim());
            if (!orden.some(esDeEstaPersona)) continue;
            await tx.cPPatronRotacion.update({
              where: { id: patron.id },
              data: { ordenGuardias: orden.map((g) => (esDeEstaPersona(g) ? { ...g, cedula } : g)) },
            });
          }

          // 5) Viajes pasados y lo que Contabilidad guardó con el nombre como identificador.
          for (const cambio of cambiosViaje) {
            await tx.custodia.update({ where: { id: cambio.id }, data: cambio.data });
          }
          if (cambiosViaje.length) {
            await this.actualizarContabilidad(tx, companyId, cedula, nombre, nombresEnViajes, cambiosViaje.map((x) => x.id));
          }

          return {
            name: ficha?.nombre ?? filasPuesto[0]?.nombreGuardia ?? nombre,
            cedula,
            sinCedula: false,
            status: 'Inscrito',
            yaExistia: true,
          };
        },
        { timeout: 30000, maxWait: 10000 },
      );
    } catch (err) {
      if (err instanceof BadRequestException || err instanceof ConflictException || err instanceof NotFoundException) {
        throw err;
      }
      if ((err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') || this.esCedulaRepetida(err)) {
        this.logger.warn(`Cédula repetida al poner cédula a «${nombre}»: ${err.message}`);
        throw new ConflictException(
          'Esa persona ya aparece con esa cédula en el mismo puesto u horario, así que no se pudo completar.',
        );
      }
      this.logger.error(`No se pudo poner la cédula a «${nombre}»: ${(err as Error).message}`, (err as Error).stack);
      throw new InternalServerErrorException('No se pudo guardar la cédula. Inténtalo de nuevo.');
    }
  }

  /** Si la cédula ya es de otra persona (listado, puesto, viaje…) avisa de quién; no une personas. */
  private async exigirCedulaLibre(
    tx: Prisma.TransactionClient,
    companyId: number,
    cedula: string,
    nombre: string,
  ): Promise<void> {
    const rechazar = (otro?: string | null): never => {
      throw new ConflictException(otro ? `Esa cédula ya es de ${otro}.` : 'Esa cédula ya está registrada en otra persona.');
    };

    const enListado = await tx.$queryRaw<{ nombre: string }[]>`
      SELECT "nombre" FROM "OpGuardia" WHERE "companyId" = ${companyId} AND "cedula" = ${cedula} LIMIT 1`;
    if (enListado[0]) rechazar(enListado[0].nombre);

    const enPuestos = await tx.cPPuestoGuardia.findMany({
      where: { cedula, puesto: { companyId } },
      select: { nombreGuardia: true },
    });
    const otroEnPuesto = enPuestos.find((g) => !igualNombre(g.nombreGuardia, nombre));
    if (otroEnPuesto) rechazar(otroEnPuesto.nombreGuardia);

    const viajes = await tx.custodia.findMany({
      where: { companyId, OR: PUESTOS_DE_VIAJE.map((p) => ({ [p.cedula]: cedula })) },
    });
    for (const v of viajes) {
      const fila = v as unknown as Record<string, unknown>;
      for (const p of PUESTOS_DE_VIAJE) {
        const otro = texto(fila[p.nombre]);
        if (texto(fila[p.cedula]) === cedula && otro && !igualNombre(otro, nombre)) rechazar(otro);
      }
    }
  }

  /**
   * Contabilidad identifica a quien no tiene cédula por su nombre en minúsculas (`clavePersona`). Al ponerle cédula a sus
   * viajes, esa clave cambia: se pasan a la cédula los pagos y ajustes que ya estaban registrados para que sigan contando.
   */
  private async actualizarContabilidad(
    tx: Prisma.TransactionClient,
    companyId: number,
    cedula: string,
    nombre: string,
    nombresEnViajes: Set<string>,
    viajeIds: number[],
  ): Promise<void> {
    const claves = [...new Set([...nombresEnViajes, nombre.trim().toLowerCase()])];
    await tx.$executeRaw`
      UPDATE "ContabPagoCustodia" SET "clave" = ${cedula}, "cedula" = ${cedula}
      WHERE "companyId" = ${companyId} AND "custodiaId" = ANY(${viajeIds}::int[]) AND "clave" = ANY(${claves}::text[])`;
    const ajustes = await tx.$queryRaw<{ id: number; persona: string }[]>`
      SELECT "id", "persona" FROM "ContabAjusteCustodia" WHERE "companyId" = ${companyId} AND "cedula" = ''`;
    const ids = (ajustes ?? [])
      .filter((a) => claves.includes((a.persona ?? '').trim().toLowerCase()) || igualNombre(a.persona ?? '', nombre))
      .map((a) => a.id);
    if (ids.length) {
      await tx.$executeRaw`
        UPDATE "ContabAjusteCustodia" SET "cedula" = ${cedula} WHERE "companyId" = ${companyId} AND "id" = ANY(${ids}::int[])`;
    }
  }

  private comoPersona(fila: { nombre: string; cedula: string | null }): PersonaCustodia {
    return { name: fila.nombre, cedula: fila.cedula ?? '', sinCedula: !fila.cedula, status: 'Inscrito', yaExistia: true };
  }
}
