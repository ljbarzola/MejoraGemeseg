import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { VentasClientesService } from '../ventas/ventas-clientes.service';
import { nombreNormalizado } from '../custodias/custodias-campo.util';
import type {
  AgregarClienteCustodiasDto,
  ContactoCustodiasDto,
  EditarContactoClienteDto,
} from './dto/custodias-clientes-lista.dto';
import {
  NOMBRES_SERVICIOS_A_CUSTODIAS,
  problemaCorreoCliente,
  problemaRucCliente,
  problemaTelefonoCliente,
  type OrigenClienteCustodias,
} from './custodias-clientes.util';

interface ValorContacto {
  label: string;
  value: string;
}

export interface ContactoCliente {
  id: number;
  name: string;
  role: string | null;
  phones: ValorContacto[];
  emails: ValorContacto[];
}

/** Una fila de «Custodias › Clientes». Nada comercial: ni etapa, ni montos, ni cotizaciones, ni notas de ventas. */
export interface ClienteCustodias {
  id: number;
  nombre: string;
  ruc: string | null;
  contactoPrincipal: { nombre: string; cargo: string | null } | null;
  telefonos: string[];
  correos: string[];
  direccion: string | null;
  /** Lo que se edita: el teléfono y el correo del propio cliente (no los de sus contactos). */
  telefono: string | null;
  correo: string | null;
  contactos: ContactoCliente[];
  origen: OrigenClienteCustodias;
  quitado: boolean;
  viajes: number;
  ultimoViaje: string | null;
}

interface FilaTabla {
  salesClientId: number;
  origen: string;
  quitado: boolean;
}

const MAX_CONTACTOS = 30;
const MAX_VALORES = 10;

const texto = (v: unknown, max: number) =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';

/**
 * «Custodias › Clientes» (2026-12-03): los clientes con los que trabaja Custodias, SIN abrirle el Directorio
 * completo de Ventas. La lista es la unión de tres cosas, menos lo que Custodias quitó:
 *   1. los que se agregaron a mano o llegaron de Ventas (filas de CustodiaCliente),
 *   2. los que ya tienen viajes de custodia (Custodia.clienteId),
 *   3. los que ya tienen una oportunidad ganada o un contrato con el servicio de custodia.
 * Así los datos de antes aparecen sin migrar nada. El cliente es SIEMPRE el mismo registro del Directorio: lo que
 * Custodias edite de contacto se ve también en Ventas. Quitar de la lista solo la oculta aquí; nunca borra al cliente.
 */
@Injectable()
export class CustodiasClientesListaService {
  private readonly logger = new Logger(CustodiasClientesListaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ventasClientes: VentasClientesService,
  ) {}

  private empresa(companyId: number | null): number {
    if (!companyId) throw new BadRequestException('Se requiere una empresa.');
    return companyId;
  }

  // ───────────────────────────── Lectura ─────────────────────────────

  private async filasDeLaTabla(
    companyId: number,
  ): Promise<Map<number, FilaTabla>> {
    const filas = await this.prisma.$queryRaw<FilaTabla[]>`
      SELECT "salesClientId", "origen", "quitado" FROM "CustodiaCliente" WHERE "companyId" = ${companyId}`;
    return new Map(filas.map((f) => [f.salesClientId, f]));
  }

  /** Clientes con un contrato, o una oportunidad ganada, que incluye el servicio de custodia. */
  private async idsConCustodiaGanada(companyId: number): Promise<Set<number>> {
    const filas = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT o."salesClientId" AS "id"
        FROM "SalesOpportunity" o
        JOIN "SalesOpportunityService" os ON os."opportunityId" = o."id"
        JOIN "SalesService" s ON s."id" = os."serviceId"
       WHERE o."companyId" = ${companyId} AND o."outcome" = 'GANADA'
         AND lower(s."name") = ANY(${NOMBRES_SERVICIOS_A_CUSTODIAS}::text[])
      UNION
      SELECT a."salesClientId" AS "id"
        FROM "SalesAgreement" a
        JOIN "SalesAgreementService" ags ON ags."agreementId" = a."id"
        JOIN "SalesService" s ON s."id" = ags."serviceId"
       WHERE a."companyId" = ${companyId} AND a."status" <> 'CANCELADO'
         AND lower(s."name") = ANY(${NOMBRES_SERVICIOS_A_CUSTODIAS}::text[])`;
    return new Set(filas.map((f) => f.id));
  }

  private async viajesPorCliente(companyId: number) {
    const grupos = await this.prisma.custodia.groupBy({
      by: ['clienteId'],
      where: { companyId, clienteId: { not: null }, estado: { not: 'ANULADO' } },
      _count: { _all: true },
      _max: { fechaHoraSalida: true, createdAt: true },
    });
    // Un cliente creado desde un viaje que luego se anuló sigue siendo cliente: queda en la lista con 0 viajes (2026-12-22).
    const soloAnulados = await this.prisma.custodia.groupBy({
      by: ['clienteId'],
      where: { companyId, clienteId: { not: null } },
    });
    const mapa = new Map<number, { viajes: number; ultimo: Date | null }>();
    for (const g of soloAnulados) {
      if (g.clienteId !== null) mapa.set(g.clienteId, { viajes: 0, ultimo: null });
    }
    for (const g of grupos) {
      if (g.clienteId === null) continue;
      mapa.set(g.clienteId, {
        viajes: g._count._all,
        ultimo: g._max.fechaHoraSalida ?? g._max.createdAt ?? null,
      });
    }
    return mapa;
  }

  private valores(json: unknown): ValorContacto[] {
    if (!Array.isArray(json)) return [];
    return json
      .map((x) => {
        const o = (x && typeof x === 'object' ? x : {}) as {
          label?: unknown;
          value?: unknown;
        };
        return {
          label: texto(o.label, 30) || 'OTRO',
          value: texto(o.value, 254),
        };
      })
      .filter((v) => v.value);
  }

  /** Todos los clientes de la lista (también los quitados, marcados), para que la pantalla filtre y ordene. */
  async listar(companyId: number | null): Promise<ClienteCustodias[]> {
    const empresa = this.empresa(companyId);
    const [filas, viajes, ganados] = await Promise.all([
      this.filasDeLaTabla(empresa),
      this.viajesPorCliente(empresa),
      this.idsConCustodiaGanada(empresa),
    ]);
    const ids = [...new Set([...filas.keys(), ...viajes.keys(), ...ganados])];
    if (ids.length === 0) return [];

    const clientes = await this.prisma.salesClient.findMany({
      where: { companyId: empresa, id: { in: ids } },
      // Solo datos de identificación y contacto: nada de etapa, montos, notas ni responsable.
      select: {
        id: true,
        name: true,
        ruc: true,
        email: true,
        phone: true,
        address: true,
      },
      orderBy: { name: 'asc' },
    });

    const contactosPorCliente = new Map<number, ContactoCliente[]>();
    try {
      const contactos = await this.prisma.salesContact.findMany({
        where: {
          companyId: empresa,
          salesClientId: { in: clientes.map((c) => c.id) },
        },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          salesClientId: true,
          name: true,
          role: true,
          phones: true,
          emails: true,
        },
      });
      for (const c of contactos) {
        const lista = contactosPorCliente.get(c.salesClientId) ?? [];
        lista.push({
          id: c.id,
          name: c.name,
          role: c.role,
          phones: this.valores(c.phones),
          emails: this.valores(c.emails),
        });
        contactosPorCliente.set(c.salesClientId, lista);
      }
    } catch (err) {
      this.logger.warn(
        `No se pudieron leer los contactos del Directorio: ${(err as Error).message}`,
      );
    }

    const unicos = (xs: (string | null | undefined)[]) => [
      ...new Set(xs.map((x) => (x ?? '').trim()).filter(Boolean)),
    ];
    return clientes.map((c) => {
      const fila = filas.get(c.id);
      const contactos = contactosPorCliente.get(c.id) ?? [];
      const v = viajes.get(c.id);
      const origen =
        (fila?.origen as OrigenClienteCustodias | undefined) ??
        (ganados.has(c.id) ? 'VENTAS' : 'VIAJE');
      return {
        id: c.id,
        nombre: c.name,
        ruc: c.ruc,
        contactoPrincipal: contactos[0]
          ? { nombre: contactos[0].name, cargo: contactos[0].role }
          : null,
        telefonos: unicos([
          c.phone,
          ...contactos.flatMap((x) => x.phones.map((p) => p.value)),
        ]),
        correos: unicos([
          c.email,
          ...contactos.flatMap((x) => x.emails.map((e) => e.value)),
        ]),
        direccion: c.address,
        telefono: c.phone,
        correo: c.email,
        contactos,
        origen,
        quitado: fila?.quitado ?? false,
        viajes: v?.viajes ?? 0,
        ultimoViaje: v?.ultimo ? v.ultimo.toISOString() : null,
      };
    });
  }

  /** Los últimos viajes de custodia de un cliente, para su ficha. */
  async viajesDe(companyId: number | null, salesClientId: number) {
    const empresa = this.empresa(companyId);
    await this.clienteDeLaEmpresa(empresa, salesClientId);
    return this.prisma.custodia.findMany({
      where: { companyId: empresa, clienteId: salesClientId },
      select: {
        id: true,
        numeroGuia: true,
        estado: true,
        tipoCustodia: true,
        fechaHoraSalida: true,
        fechaHoraLlegada: true,
        ciudadSalida: true,
        ciudadLlegada: true,
        direccionSalida: true,
        direccionLlegada: true,
      },
      orderBy: [
        { fechaHoraSalida: { sort: 'desc', nulls: 'last' } },
        { id: 'desc' },
      ],
      take: 10,
    });
  }

  private async clienteDeLaEmpresa(companyId: number, salesClientId: number) {
    const c = await this.prisma.salesClient.findFirst({
      where: { id: salesClientId, companyId },
      select: { id: true, name: true, ruc: true },
    });
    if (!c)
      throw new NotFoundException(
        'No se encontró ese cliente en el Directorio.',
      );
    return c;
  }

  /** ¿Se ve hoy en la lista? (Sin fila: sí si tiene viajes o una custodia ganada; con fila: si no está quitado.) */
  private async estaEnLista(
    companyId: number,
    salesClientId: number,
  ): Promise<boolean> {
    const fila = (await this.filasDeLaTabla(companyId)).get(salesClientId);
    if (fila) return !fila.quitado;
    const viajes = await this.prisma.custodia.count({
      where: { companyId, clienteId: salesClientId },
    });
    if (viajes > 0) return true;
    return (await this.idsConCustodiaGanada(companyId)).has(salesClientId);
  }

  private async origenActual(
    companyId: number,
    salesClientId: number,
  ): Promise<OrigenClienteCustodias> {
    const fila = (await this.filasDeLaTabla(companyId)).get(salesClientId);
    if (fila) return fila.origen as OrigenClienteCustodias;
    return (await this.idsConCustodiaGanada(companyId)).has(salesClientId)
      ? 'VENTAS'
      : 'VIAJE';
  }

  private async fichaDe(
    companyId: number,
    salesClientId: number,
  ): Promise<ClienteCustodias> {
    const todos = await this.listar(companyId);
    const c = todos.find((x) => x.id === salesClientId);
    if (!c)
      throw new NotFoundException(
        'No se encontró ese cliente en la lista de Custodias.',
      );
    return c;
  }

  // ───────────────────────────── Escritura ─────────────────────────────

  /**
   * Agrega un cliente a la lista: uno que ya existe en el Directorio (`salesClientId`) o uno nuevo «solo datos». Si el
   * nuevo coincide por RUC (o por nombre, cuando no se da RUC) con uno que ya existe, NO se duplica: se usa el existente.
   */
  async agregar(
    companyId: number | null,
    userId: number,
    dto: AgregarClienteCustodiasDto,
  ) {
    const empresa = this.empresa(companyId);
    let salesClientId: number;
    let yaExistia = true;

    if (dto.salesClientId) {
      salesClientId = (
        await this.clienteDeLaEmpresa(empresa, dto.salesClientId)
      ).id;
    } else {
      const nombre = texto(dto.nombre, 160);
      if (!nombre)
        throw new BadRequestException('El nombre del cliente es requerido.');
      const ruc = texto(dto.ruc, 20);
      // Los datos mal escritos no se guardan (antes aceptaba «abc123» como RUC y no se podía corregir).
      const problema =
        problemaRucCliente(ruc) ??
        problemaTelefonoCliente(dto.telefono) ??
        problemaCorreoCliente(dto.correo);
      if (problema) throw new BadRequestException(problema);
      const existentes = await this.prisma.salesClient.findMany({
        where: { companyId: empresa },
        select: { id: true, name: true, ruc: true },
      });
      const repetido = ruc
        ? existentes.find(
            (c) => (c.ruc ?? '').trim().toLowerCase() === ruc.toLowerCase(),
          )
        : existentes.find(
            (c) => nombreNormalizado(c.name) === nombreNormalizado(nombre),
          );
      if (repetido) {
        salesClientId = repetido.id;
      } else {
        // Se crea como «solo datos»: queda en el Directorio sin abrir una oportunidad de venta.
        const creado = await this.ventasClientes.createClient(empresa, userId, {
          name: nombre,
          ruc: ruc || undefined,
          email: texto(dto.correo, 254) || undefined,
          phone: texto(dto.telefono, 40) || undefined,
          address: texto(dto.direccion, 300) || undefined,
          soloDatos: true,
        });
        salesClientId = creado.id;
        yaExistia = false;
      }
    }

    // Si ya se ve en la lista no se toca (conserva su origen); si no, se agrega o se restaura como «Agregado por Custodias».
    if (!(await this.estaEnLista(empresa, salesClientId))) {
      await this.prisma.$executeRaw`
        INSERT INTO "CustodiaCliente" ("companyId", "salesClientId", "origen", "quitado", "agregadoPor", "agregadoEn")
        VALUES (${empresa}, ${salesClientId}, 'MANUAL', false, ${userId}, now())
        ON CONFLICT ("companyId", "salesClientId") DO UPDATE
          SET "origen" = 'MANUAL', "quitado" = false, "quitadoPor" = NULL, "quitadoEn" = NULL,
              "agregadoPor" = ${userId}, "agregadoEn" = now()`;
    }
    return { ...(await this.fichaDe(empresa, salesClientId)), yaExistia };
  }

  /** Oculta al cliente de la lista de Custodias. NUNCA lo borra del Directorio ni toca sus viajes o contratos. */
  async quitar(
    companyId: number | null,
    userId: number,
    salesClientId: number,
  ) {
    const empresa = this.empresa(companyId);
    await this.clienteDeLaEmpresa(empresa, salesClientId);
    const origen = await this.origenActual(empresa, salesClientId);
    await this.prisma.$executeRaw`
      INSERT INTO "CustodiaCliente" ("companyId", "salesClientId", "origen", "quitado", "agregadoPor", "agregadoEn", "quitadoPor", "quitadoEn")
      VALUES (${empresa}, ${salesClientId}, ${origen}, true, ${userId}, now(), ${userId}, now())
      ON CONFLICT ("companyId", "salesClientId") DO UPDATE
        SET "quitado" = true, "quitadoPor" = ${userId}, "quitadoEn" = now()`;
    return this.fichaDe(empresa, salesClientId);
  }

  async restaurar(companyId: number | null, salesClientId: number) {
    const empresa = this.empresa(companyId);
    await this.clienteDeLaEmpresa(empresa, salesClientId);
    await this.prisma.$executeRaw`
      UPDATE "CustodiaCliente"
         SET "quitado" = false, "quitadoPor" = NULL, "quitadoEn" = NULL
       WHERE "companyId" = ${empresa} AND "salesClientId" = ${salesClientId}`;
    return this.fichaDe(empresa, salesClientId);
  }

  /**
   * Edita el contacto del cliente: su teléfono, correo y dirección, y sus personas de contacto (agregar o editar; nunca
   * borrar), y permite CORREGIR su RUC o cédula (2026-12-22; se valida solo si cambia). No toca el nombre, la etapa ni
   * nada comercial. Es el mismo registro del Directorio, así que Ventas ve el cambio.
   */
  async editarContacto(
    companyId: number | null,
    userId: number,
    salesClientId: number,
    dto: EditarContactoClienteDto,
  ) {
    const empresa = this.empresa(companyId);
    const actual = await this.clienteDeLaEmpresa(empresa, salesClientId);
    // Solo se edita a quien Custodias ve en su lista (incluidos los quitados que se muestran con el interruptor).
    await this.fichaDe(empresa, salesClientId);

    const contactos = dto.contactos ?? [];
    if (contactos.length > MAX_CONTACTOS) {
      throw new BadRequestException(
        `Máximo ${MAX_CONTACTOS} personas de contacto por cliente.`,
      );
    }
    // Se valida TODO antes de escribir, para no dejar el cliente a medias.
    const limpios = contactos.map((c) => this.contactoLimpio(c));
    const idsEditados = limpios.filter((c) => c.id).map((c) => c.id as number);
    if (idsEditados.length > 0) {
      const propios = await this.prisma.salesContact.count({
        where: { id: { in: idsEditados }, companyId: empresa, salesClientId },
      });
      if (propios !== new Set(idsEditados).size) {
        throw new BadRequestException(
          'Alguna persona de contacto ya no pertenece a este cliente. Recarga la lista e inténtalo de nuevo.',
        );
      }
    }

    const dato: Prisma.SalesClientUpdateInput = {};
    // Solo se revisa lo que CAMBIA: un dato viejo mal escrito no impide guardar los demás campos (2026-12-22).
    const actualCompleto = await this.prisma.salesClient.findFirst({
      where: { id: salesClientId, companyId: empresa },
      select: { phone: true, email: true },
    });
    if (dto.ruc !== undefined) {
      const nuevo = texto(dto.ruc, 20);
      const viejo = (actual.ruc ?? '').trim();
      if (nuevo !== viejo) {
        if (!nuevo) throw new BadRequestException('Escribe el RUC o la cédula del cliente.');
        const problema = problemaRucCliente(nuevo);
        if (problema) throw new BadRequestException(problema);
        const repetido = await this.prisma.salesClient.findFirst({
          where: { companyId: empresa, ruc: { equals: nuevo, mode: 'insensitive' }, id: { not: salesClientId } },
          select: { name: true },
        });
        if (repetido) {
          throw new BadRequestException(`Ya existe otro cliente con ese RUC en el Directorio: ${repetido.name}.`);
        }
        dato.ruc = nuevo;
      }
    }
    if (dto.telefono !== undefined) {
      const nuevo = texto(dto.telefono, 40);
      if (nuevo !== (actualCompleto?.phone ?? '').trim()) {
        const problema = problemaTelefonoCliente(nuevo);
        if (problema) throw new BadRequestException(problema);
      }
      dato.phone = nuevo || null;
    }
    if (dto.correo !== undefined) {
      const nuevo = texto(dto.correo, 254);
      if (nuevo !== (actualCompleto?.email ?? '').trim()) {
        const problema = problemaCorreoCliente(nuevo);
        if (problema) throw new BadRequestException(problema);
      }
      dato.email = nuevo || null;
    }
    if (dto.direccion !== undefined)
      dato.address = texto(dto.direccion, 300) || null;

    await this.prisma.$transaction(async (tx) => {
      if (Object.keys(dato).length > 0)
        await tx.salesClient.update({
          where: { id: salesClientId },
          data: dato,
        });
      for (const c of limpios) {
        if (c.id) {
          await tx.salesContact.update({
            where: { id: c.id },
            data: {
              name: c.name,
              role: c.role,
              phones: c.phones,
              emails: c.emails,
            },
          });
        } else {
          await tx.salesContact.create({
            data: {
              companyId: empresa,
              salesClientId,
              name: c.name,
              role: c.role,
              phones: c.phones,
              emails: c.emails,
              createdBy: userId,
            },
          });
        }
      }
    });
    return this.fichaDe(empresa, salesClientId);
  }

  private contactoLimpio(c: ContactoCustodiasDto) {
    const name = texto(c.name, 150);
    if (!name)
      throw new BadRequestException(
        'Cada persona de contacto necesita un nombre.',
      );
    const lista = (
      xs: { label?: string; value?: string }[] | undefined,
      que: string,
    ) => {
      const limpia = (xs ?? [])
        .map((v) => ({
          label: texto(v?.label, 30) || 'OTRO',
          value: texto(v?.value, 254),
        }))
        .filter((v) => v.value);
      if (limpia.length > MAX_VALORES) {
        throw new BadRequestException(
          `Máximo ${MAX_VALORES} ${que} por persona de contacto.`,
        );
      }
      return limpia;
    };
    return {
      id: c.id,
      name,
      role: texto(c.role, 100) || null,
      phones: lista(c.phones, 'teléfonos'),
      emails: lista(c.emails, 'correos'),
    };
  }
}
