import { randomBytes } from 'crypto';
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
import { PermissionsService } from '../permissions/permissions.service';
import { NotificationsService } from '../notifications/notifications.service';
import { normalizarNombrePersona } from '../personal/utils/nombre-persona.util';
import { reasignarCedulaPersonaEnTx, validarCedulaIngresada } from '../personal/utils/identidad-persona.util';
import { esCedulaSintetica } from '../personal/utils/postulacion-validacion.util';
import { mismoNombre, normalizarTexto } from '../contratacion-publica/horarios/horarios-importar.util';
import { cedulaTemporal } from '../contratacion-publica/horarios/importacion-contrato.service';
import { CreatePersonaCustodiaDto } from './dto/create-persona.dto';
import { PonerCedulaPersonaDto } from './dto/poner-cedula.dto';

/** Enlace del aviso a RRHH: el Listado de Guardias, donde la persona aparece marcada «Sin carpeta». */
const ENLACE_GUARDIAS = '/rrhh/guardias';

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
 * Personas nuevas desde Operaciones (2026-11-17). El chofer y los custodios de un viaje se eligen de los Guardias de
 * RRHH; si alguien falta, Operaciones lo crea aquí en un momento (solo el nombre es obligatorio; la cédula o
 * documento y lo demás son opcionales) y queda en esa misma lista para poder elegirlo. Solo toca la base de datos:
 * NO crea nada en Drive. La ficha entra con `folderId` y `folderUrl` vacíos («sin carpeta») y RRHH recibe un aviso
 * para crear su carpeta. Sin documento, la persona recibe una clave interna `ID-OP-…` (la misma idea que `ID-<carpeta>`
 * del sync de Drive): RRHH la verá como «Sin cédula» y podrá escribirle el documento en su ficha.
 */
@Injectable()
export class CustodiasPersonalService {
  private readonly logger = new Logger(CustodiasPersonalService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly notifications: NotificationsService,
  ) {}

  async crear(companyId: number, userId: number, dto: CreatePersonaCustodiaDto): Promise<PersonaCustodia> {
    const nombre = normalizarNombrePersona(dto.nombre);
    if (nombre.length < 3) throw new BadRequestException('Escribe los apellidos y nombres.');
    // Cédula o documento de cualquier país (pasaporte, etc.) y OPCIONAL: misma regla libre que la ficha de RRHH.
    const ingresada = validarCedulaIngresada(dto.cedula || '');

    if (ingresada) {
      const existente = await this.prisma.employeeDriveFolder.findUnique({
        where: { companyId_cedula: { companyId, cedula: ingresada } },
      });
      if (existente) {
        if (existente.folderType === 'CUSTODIAS') return this.comoPersona(existente);
        throw new BadRequestException(
          `Ese documento ya está registrado en RRHH como ${existente.employeeName}, pero no en Guardias. Pídele a RRHH que la pase a Guardias.`,
        );
      }
    } else {
      // Sin documento no hay con qué reconocer a la persona, así que se compara por nombre para no duplicar a un
      // guardia que RRHH ya tiene (en producción ninguno tiene cédula cargada todavía).
      const mismoNombre = await this.prisma.employeeDriveFolder.findFirst({
        where: { companyId, folderType: 'CUSTODIAS', employeeName: { equals: nombre, mode: 'insensitive' } },
      });
      if (mismoNombre) return this.comoPersona(mismoNombre);
    }

    const cedula = ingresada ?? `ID-OP-${randomBytes(6).toString('hex')}`;
    const creada = await this.prisma.employeeDriveFolder.create({
      data: {
        employeeName: nombre,
        cedula,
        folderId: '',
        folderUrl: '',
        folderType: 'CUSTODIAS',
        companyId,
      },
    });

    const ficha = {
      telefono: dto.telefono?.trim() || null,
      email: dto.email?.trim() || null,
      direccion: dto.direccion?.trim() || null,
      contactoEmergenciaNombre: dto.contactoEmergenciaNombre?.trim() || null,
      contactoEmergenciaTelefono: dto.contactoEmergenciaTelefono?.trim() || null,
    };
    if (Object.values(ficha).some(Boolean)) {
      await this.prisma.guardiaFichaPersonal.upsert({
        where: { companyId_cedula: { companyId, cedula } },
        create: { companyId, cedula, ...ficha },
        update: {},
      });
    }

    await this.avisarARrhh(companyId, userId, nombre, ingresada);
    return { ...this.comoPersona(creada), yaExistia: false };
  }

  /**
   * Poner la cédula a quien aparece «Sin cédula» (2026-12-02). Operaciones no edita fichas de RRHH, pero sí puede
   * completar este dato para que el viaje, el horario y Contabilidad dejen de identificar a la persona por su nombre.
   *
   * Todo en UNA transacción y de la empresa del usuario:
   *  - la persona se busca por nombre (la clave interna ID-…/SC-… nunca sale del servidor); sus claves internas son la de
   *    su ficha de RRHH (si tiene), la que el importador de horarios le dio (`SC-` + nombre) y las de sus filas del horario;
   *  - ficha de RRHH y todo lo que cuelga de ella: `reasignarCedulaPersonaEnTx` (misma lista que usa RRHH);
   *  - lo de Operaciones: guardias de puestos, turnos del horario, patrón de rotación, bitácoras, faltas e inventario;
   *  - viajes pasados: solo donde la cédula estaba vacía y el nombre es el mismo; y, para que no se pierda lo ya
   *    registrado, los pagos y ajustes de Contabilidad que identificaban a la persona por su nombre pasan a su cédula.
   * Si la cédula ya es de otra persona no se hace nada y se avisa quién es (no se unen personas aquí: eso es de RRHH).
   */
  async ponerCedula(companyId: number, dto: PonerCedulaPersonaDto): Promise<PersonaCustodia> {
    const nombre = normalizarNombrePersona(dto.nombre);
    if (nombre.length < 3) throw new BadRequestException('Falta el nombre de la persona.');
    const cedula = validarCedulaIngresada(dto.cedula || '');
    if (!cedula) throw new BadRequestException('Escribe la cédula o el documento.');
    const claveDada = (dto.claveActual || '').trim();
    if (claveDada && !esCedulaSintetica(claveDada)) {
      throw new BadRequestException('Esa persona ya tiene cédula. Para cambiarla, pídeselo a RRHH.');
    }

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          // 1) ¿La cédula ya es de otra persona? Se mira antes de tocar nada.
          await this.exigirCedulaLibre(tx, companyId, cedula, nombre);

          // 2) La persona: su ficha de RRHH (si la tiene), sus filas de horario y los viajes donde figura sin cédula.
          const fichas = (
            await tx.employeeDriveFolder.findMany({ where: { companyId, folderType: 'CUSTODIAS' } })
          ).filter(
            (f) =>
              sinDocumento(f.cedula) && ((!!claveDada && f.cedula === claveDada) || igualNombre(f.employeeName, nombre)),
          );
          // Si hubiera dos fichas del mismo nombre (RRHH las une con «Unir cédulas») se completa una y la otra queda.
          fichas.sort((a, b) => Number(!!b.folderId) - Number(!!a.folderId) || a.id - b.id);
          const ficha = fichas[0] ?? null;

          const filasPuesto = (
            await tx.cPPuestoGuardia.findMany({
              where: { puesto: { companyId } },
              select: { id: true, cedula: true, nombreGuardia: true },
            })
          ).filter((g) => {
            const k = g.cedula?.trim() ?? '';
            return (!!k && (k === claveDada || k === ficha?.cedula)) || (sinDocumento(k) && igualNombre(g.nombreGuardia, nombre));
          });

          // Claves internas con las que la persona puede figurar en las tablas de Operaciones.
          const claves = new Set<string>([cedulaTemporal(nombre)]);
          if (claveDada) claves.add(claveDada);
          if (ficha?.cedula?.trim()) claves.add(ficha.cedula.trim());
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

          // 3) Ficha de RRHH y lo que cuelga de ella.
          if (ficha) await reasignarCedulaPersonaEnTx(tx, companyId, ficha.cedula, cedula);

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
            name: ficha?.employeeName ?? filasPuesto[0]?.nombreGuardia ?? nombre,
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
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        this.logger.warn(`Cédula repetida al poner cédula a «${nombre}»: ${err.message}`);
        throw new ConflictException(
          'Esa persona ya aparece con esa cédula en el mismo puesto u horario, así que no se pudo completar. Pide a RRHH «Unir cédulas».',
        );
      }
      this.logger.error(`No se pudo poner la cédula a «${nombre}»: ${(err as Error).message}`, (err as Error).stack);
      throw new InternalServerErrorException('No se pudo guardar la cédula. Inténtalo de nuevo.');
    }
  }

  /** Si la cédula ya es de otra persona (ficha de RRHH, puesto, viaje…) avisa de quién; no une personas. */
  private async exigirCedulaLibre(
    tx: Prisma.TransactionClient,
    companyId: number,
    cedula: string,
    nombre: string,
  ): Promise<void> {
    const rechazar = (otro?: string | null): never => {
      throw new ConflictException(
        otro
          ? `Esa cédula ya es de ${otro}. Si es la misma persona, pide a RRHH «Unir cédulas».`
          : 'Esa cédula ya está registrada en otra ficha de RRHH. Si es la misma persona, pide a RRHH «Unir cédulas».',
      );
    };

    const ficha = await tx.employeeDriveFolder.findUnique({ where: { companyId_cedula: { companyId, cedula } } });
    if (ficha) rechazar(ficha.employeeName);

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

    const donde = { companyId_cedula: { companyId, cedula } };
    const [fichaPersonal, contacto, administrativo] = await Promise.all([
      tx.guardiaFichaPersonal.findUnique({ where: donde }),
      tx.guardiaContacto.findUnique({ where: donde }),
      tx.administrativeStaffFicha.findUnique({ where: donde }),
    ]);
    if (fichaPersonal || contacto || administrativo) rechazar(null);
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

  private comoPersona(fila: { employeeName: string; cedula: string }): PersonaCustodia {
    const sinCedula = !fila.cedula?.trim() || esCedulaSintetica(fila.cedula);
    return {
      name: fila.employeeName,
      cedula: sinCedula ? '' : fila.cedula,
      sinCedula,
      status: 'Inscrito',
      yaExistia: true,
    };
  }

  // El aviso es un extra: si falla, la persona ya quedó creada y el viaje se puede registrar.
  private async avisarARrhh(companyId: number, userId: number, nombre: string, cedula: string | null) {
    try {
      const quien = await this.prisma.user.findUnique({ where: { id: userId }, select: { fullName: true } });
      const destinatarios = await this.permissions.getCompanyUserIdsWithWriteAccess(companyId, 'RRHH');
      const documento = cedula ? `cédula ${cedula}` : 'sin cédula todavía';
      for (const destino of destinatarios) {
        await this.notifications.create({
          userId: destino,
          companyId,
          title: 'Persona nueva sin carpeta',
          message: `${quien?.fullName || 'Operaciones'} registró a ${nombre} (${documento}) para un viaje de custodia. Aún no tiene carpeta en Drive: créala con el nombre «${nombre}» y completa su ficha${cedula ? '' : ', incluido su documento'}.`,
          link: ENLACE_GUARDIAS,
        });
      }
    } catch (err) {
      this.logger.warn(`No se pudo avisar a RRHH de la persona nueva: ${(err as Error).message}`);
    }
  }
}
