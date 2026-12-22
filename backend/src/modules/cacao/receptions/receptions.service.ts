import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { CreateReceptionDto } from './dto/create-reception.dto';
import { CorrectReceptionDto } from './dto/correct-reception.dto';
import { CacaoUnitConfigService } from '../unit-config/unit-config.service';
import { CacheService } from '../../cache/cache.service';
import { liquidadoPorLote, porAprobarPorLote } from '../common/liquidado.util';
import { fechaDeQuery, idDeQuery } from '../common/query.util';
import { proveedorSinProveedor } from '../common/proveedor-generico.util';
import { MSG_PESO_TOPE, PESO_TOPE_KG, avisoValorInusual } from '../common/limites';

const INTENTOS_CODIGO_DE_LOTE = 5;

/** Cómo entró el ticket: digitado a mano, importado/sincronizado desde un archivo o equipo, o escaneado. */
export const ORIGENES_TICKET = ['MANUAL', 'IMPORTED', 'SCANNED'] as const;
export type OrigenTicket = (typeof ORIGENES_TICKET)[number];

/** Una recepción que no es manual está protegida: su peso no se edita (solo tara y descuentos, con motivo). */
export const esProtegida = (origin: string | null | undefined) =>
  !!origin && origin !== 'MANUAL';

/** Una recepción lista para guardar: pesos ya en kg, referencias ya comprobadas. */
export interface RecepcionACrear {
  fecha: Date;
  supplierId: number;
  /** Calificación % del ticket (descuenta peso al liquidar); null = sin calificación. */
  calificacionPct?: number | null;
  guideNumber: string;
  /** Unidad en la que se recibió (solo informativa; los pesos van en kg). */
  unit: string;
  ticketNumber: string | null;
  weighingProfile: string | null;
  driverName: string | null;
  vehiclePlate: string | null;
  puntoId: number | null;
  consigned: boolean;
  grossKg: number;
  tareKg: number;
  netKg: number;
  humidity: number;
  impurities: number;
  provisionalPrice: number;
  differential: number | null;
  qualityId: number;
  /** Detalle de cada pesada, en kg (vacío = una sola pesada). */
  pesadas: { bruto: number; tara: number; neto: number }[];
  origin: OrigenTicket;
}

/** ¿El error es una violación de unicidad (dos recepciones pidieron el mismo código de lote)? */
function esCodigoDuplicado(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'P2002';
}

const TOLERANCIA_KG = 0.001;
const round4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

const MSG_TICKET_REPETIDO =
  'Ya hay una recepción con ese número de ticket. Revisa que no la hayas registrado antes.';

/** ¿La violación de unicidad es la del número de ticket (y no la del código de lote)? */
function esTicketDuplicado(error: unknown): boolean {
  if (!esCodigoDuplicado(error)) return false;
  const meta = (error as { meta?: unknown }).meta;
  return JSON.stringify(meta ?? '').includes('ticketNumber');
}

const fechaCorta = (d: Date) =>
  `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`;
const kgTexto = (n: number) =>
  `${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kg`;

/** Lo que se sabe de las recepciones ya registradas con la misma guía del mismo proveedor. */
export interface GuiaRepetida {
  repetida: boolean;
  /** Cuántas recepciones vigentes (no anuladas) ya traen esa guía. */
  veces: number;
  /** Fecha (dd/mm/aaaa) de la última, y los kg netos de todas juntas. */
  ultimaFecha: string | null;
  kg: number;
  /** El aviso listo para mostrar. */
  mensaje: string | null;
}

@Injectable()
export class CacaoReceptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly unitConfig: CacaoUnitConfigService,
    private readonly cache: CacheService,
  ) {}

  /**
   * ¿El proveedor ya tiene una recepción vigente (no anulada) con esa guía? Una misma guía puede llegar en dos
   * pesadas, así que esto NO bloquea: solo permite avisar y pedir confirmación. Ignora mayúsculas y espacios
   * en los extremos; `excluirId` deja fuera la recepción que se está corrigiendo.
   */
  async buscarGuiaRepetida(
    client: Prisma.TransactionClient | PrismaService,
    companyId: number,
    supplierId: number,
    guideNumber: string,
    excluirId?: number,
  ): Promise<GuiaRepetida> {
    const guia = guideNumber.trim();
    const ninguna: GuiaRepetida = {
      repetida: false,
      veces: 0,
      ultimaFecha: null,
      kg: 0,
      mensaje: null,
    };
    if (!guia) return ninguna;
    const previas = await client.cacaoReception.findMany({
      where: {
        companyId,
        supplierId,
        voidedAt: null,
        guideNumber: { equals: guia, mode: 'insensitive' },
        ...(excluirId !== undefined ? { id: { not: excluirId } } : {}),
      },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      select: { date: true, netWeight: true },
    });
    if (previas.length === 0) return ninguna;
    const kg = previas.reduce((t, r) => t + r.netWeight, 0);
    const ultimaFecha = fechaCorta(previas[0].date);
    const mensaje =
      previas.length === 1
        ? `La guía ${guia} de este proveedor ya se registró el ${ultimaFecha} (${kgTexto(kg)}). ¿Es otra pesada de la misma guía?`
        : `La guía ${guia} de este proveedor ya se registró ${previas.length} veces; la última el ${ultimaFecha} (${kgTexto(kg)} en total). ¿Es otra pesada de la misma guía?`;
    return { repetida: true, veces: previas.length, ultimaFecha, kg, mensaje };
  }

  /** Versión para la consulta ligera de la pantalla (avisar al escribir la guía). */
  consultarGuiaRepetida(
    companyId: number,
    supplierId: number,
    guideNumber: string,
    excluirId?: number,
  ) {
    return this.buscarGuiaRepetida(
      this.prisma,
      companyId,
      supplierId,
      guideNumber,
      excluirId,
    );
  }

  /** Aviso 409 de guía repetida: la pantalla lo muestra y, si la persona confirma, reenvía con `confirmDuplicateGuide`. */
  private async exigirConfirmarGuia(
    client: Prisma.TransactionClient | PrismaService,
    companyId: number,
    supplierId: number,
    guideNumber: string,
    excluirId?: number,
  ) {
    const g = await this.buscarGuiaRepetida(
      client,
      companyId,
      supplierId,
      guideNumber,
      excluirId,
    );
    if (g.repetida) {
      throw new ConflictException({
        statusCode: 409,
        message: g.mensaje,
        error: 'Conflict',
        code: 'GUIA_REPETIDA',
      });
    }
  }

  /** Tope duro: un peso de más de 1.000.000 kg es un error de digitación y no se registra. */
  private exigirPesoBajoTope(...pesosKg: number[]) {
    if (pesosKg.some((kg) => kg > PESO_TOPE_KG)) {
      throw new BadRequestException(MSG_PESO_TOPE);
    }
  }

  /**
   * Valores fuera de lo habitual (peso de más de 50.000 kg, precio de menos de $50/qq): no se bloquean, se avisa (409) y se
   * guarda cuando la persona confirma con `confirmUnusual`.
   */
  private exigirConfirmarInusual(
    confirmado: boolean | undefined,
    pesoKg?: number | null,
    precioKg?: number | null,
  ) {
    if (confirmado) return;
    const aviso = avisoValorInusual(pesoKg, precioKg);
    if (aviso) {
      throw new ConflictException({
        statusCode: 409,
        message: aviso,
        error: 'Conflict',
        code: 'VALOR_INUSUAL',
      });
    }
  }

  async findAll(
    companyId: number,
    query: {
      supplierId?: string;
      puntoId?: string;
      from?: string;
      to?: string;
    },
  ) {
    const where: Prisma.CacaoReceptionWhereInput = { companyId };
    const supplierId = idDeQuery(query.supplierId, 'proveedor');
    const puntoId = idDeQuery(query.puntoId, 'punto de acopio');
    const from = fechaDeQuery(query.from, 'desde');
    const to = fechaDeQuery(query.to, 'hasta');
    if (supplierId) where.supplierId = supplierId;
    if (puntoId) where.puntoId = puntoId;
    if (from || to) {
      where.date = {};
      if (from) where.date.gte = from;
      if (to) where.date.lte = to;
    }
    const recepciones = await this.prisma.cacaoReception.findMany({
      where,
      include: { supplier: true, lot: true, punto: true },
      // Las del mismo día salen la más nueva primero.
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
    });

    // Cuánto de cada entrega ya se liquidó al proveedor. Cada recepción forma su propio lote, así
    // que el lote identifica la entrega. La pantalla lo compara con el peso neto recibido: Sin
    // liquidar / Parcial / Liquidada (o Cerrada si se cerró sin liquidar).
    const liquidado = await liquidadoPorLote(
      this.prisma,
      companyId,
      recepciones.map((r) => r.lotId).filter((id): id is number => id !== null),
    );
    const porAprobar = await porAprobarPorLote(
      this.prisma,
      companyId,
      recepciones.map((r) => r.lotId).filter((id): id is number => id !== null),
    );
    // Cuántas pesadas tiene cada entrega (0 = una sola pesada, como siempre).
    const pesadas =
      recepciones.length === 0
        ? []
        : await this.prisma.cacaoReceptionWeighing.groupBy({
            by: ['receptionId'],
            where: {
              companyId,
              receptionId: { in: recepciones.map((r) => r.id) },
            },
            _count: { _all: true },
          });
    const pesadasPorEntrega = new Map(
      pesadas.map((p) => [p.receptionId, p._count._all]),
    );
    // Cuántas correcciones tiene cada entrega protegida.
    const correcciones =
      recepciones.length === 0
        ? []
        : await this.prisma.cacaoReceptionCorrection.groupBy({
            by: ['receptionId'],
            where: {
              companyId,
              receptionId: { in: recepciones.map((r) => r.id) },
            },
            _count: { _all: true },
          });
    const correccionesPorEntrega = new Map(
      correcciones.map((c) => [c.receptionId, c._count._all]),
    );
    return recepciones.map((r) => ({
      ...r,
      // Las anteriores a este campo (o sin dato) son manuales.
      origin: (r.origin ?? 'MANUAL') as OrigenTicket,
      protegida: esProtegida(r.origin),
      liquidadoKg: r.lotId === null ? 0 : (liquidado.get(r.lotId) ?? 0),
      // De esos kg, los que están en una liquidación «Por aprobar»: la lista los rotula «En aprobación».
      porAprobarKg: r.lotId === null ? 0 : (porAprobar.get(r.lotId) ?? 0),
      weighingCount: pesadasPorEntrega.get(r.id) ?? 0,
      correctionCount: correccionesPorEntrega.get(r.id) ?? 0,
    }));
  }

  /**
   * Cierra una entrega sin liquidarla (por ejemplo, un ticket que no se le va a pagar al
   * proveedor): deja de ofrecerse al liquidar y queda registrado quién, cuándo y por qué.
   * Lo ya liquidado se queda como está; no se puede cerrar una entrega liquidada por completo.
   */
  async close(id: number, companyId: number, userId: number, reason: string) {
    const recepcion = await this.prisma.cacaoReception.findFirst({
      where: { id, companyId },
    });
    if (!recepcion) throw new NotFoundException('Recepción no encontrada');
    if (recepcion.voidedAt) {
      throw new BadRequestException('Esta recepción está anulada: no se puede cerrar');
    }
    if (recepcion.closedAt) {
      throw new BadRequestException('Esta entrega ya está cerrada');
    }
    const liquidado =
      recepcion.lotId === null
        ? 0
        : ((
            await liquidadoPorLote(this.prisma, companyId, [recepcion.lotId])
          ).get(recepcion.lotId) ?? 0);
    if (liquidado >= recepcion.netWeight - TOLERANCIA_KG) {
      throw new BadRequestException(
        'La entrega ya está liquidada por completo: no hay nada que cerrar',
      );
    }
    // Solo cierra si sigue abierta: si otra persona la cerró a la vez, esta recibe el aviso.
    const cerrada = await this.prisma.cacaoReception.updateMany({
      where: { id, companyId, closedAt: null },
      data: {
        closedAt: new Date(),
        closedBy: userId,
        closeReason: reason.trim(),
      },
    });
    if (cerrada.count === 0) {
      throw new BadRequestException('Esta entrega ya está cerrada');
    }
    return this.prisma.cacaoReception.findFirst({
      where: { id, companyId },
      include: { supplier: true, lot: true },
    });
  }

  /**
   * Anula una recepción mal registrada: el lote queda en cero y anulado, con una salida en el
   * kárdex que lo explica. Solo si no se ha usado: sin liquidaciones vigentes, sin embarques
   * vigentes y sin fijaciones de precio (lo que se usó se corrige anulando primero eso).
   */
  async void(id: number, companyId: number, userId: number, reason: string) {
    await this.prisma.$transaction(async (tx) => {
      const recepcion = await tx.cacaoReception.findFirst({
        where: { id, companyId },
      });
      if (!recepcion) throw new NotFoundException('Recepción no encontrada');
      if (recepcion.voidedAt) {
        throw new BadRequestException('Esta recepción ya está anulada');
      }
      if (recepcion.lotId === null) {
        throw new BadRequestException('La recepción no tiene lote que anular');
      }
      await tx.$queryRaw`SELECT "id" FROM "CacaoLot" WHERE "id" = ${recepcion.lotId} FOR UPDATE`;

      const lote = await tx.cacaoLot.findFirst({
        where: { id: recepcion.lotId, companyId },
      });
      if (!lote) throw new NotFoundException('Lote no encontrado');

      const liquidado =
        (await liquidadoPorLote(tx, companyId, [lote.id])).get(lote.id) ?? 0;
      if (liquidado > TOLERANCIA_KG) {
        throw new BadRequestException(
          'La entrega tiene liquidaciones vigentes: recházalas o anúlalas antes de anular la recepción',
        );
      }
      const embarques = await tx.cacaoShipmentLot.count({
        where: {
          lotId: lote.id,
          shipment: { status: { not: 'CANCELLED' } },
        },
      });
      if (
        embarques > 0 ||
        Math.abs(lote.netWeight - recepcion.netWeight) > TOLERANCIA_KG
      ) {
        throw new BadRequestException(
          'El lote ya salió en un embarque: anula primero ese embarque',
        );
      }
      const fijaciones = await tx.cacaoPriceFixing.count({
        where: { lotId: lote.id, status: { not: 'VOIDED' } },
      });
      if (fijaciones > 0) {
        throw new BadRequestException(
          'El lote tiene una fijación de precio registrada y no se puede anular la recepción',
        );
      }

      await tx.cacaoReception.update({
        where: { id },
        data: {
          voidedAt: new Date(),
          voidedBy: userId,
          voidReason: reason.trim(),
        },
      });
      await tx.cacaoLot.update({
        where: { id: lote.id },
        data: { netWeight: 0, status: 'VOIDED' },
      });
      const previo = await tx.cacaoKardex.findFirst({
        where: { lotId: lote.id, companyId },
        orderBy: { id: 'desc' },
      });
      const costo = round4(recepcion.netWeight * lote.averageCost);
      await tx.cacaoKardex.create({
        data: {
          lotId: lote.id,
          type: 'EXIT',
          quantity: recepcion.netWeight,
          unitCost: lote.averageCost,
          totalCost: costo,
          balanceQty: round4((previo?.balanceQty ?? 0) - recepcion.netWeight),
          balanceCost: round4((previo?.balanceCost ?? 0) - costo),
          date: new Date(),
          reference: `Anulación recepción ${recepcion.guideNumber}`,
          referenceUnit: recepcion.unitOfMeasure,
          companyId,
        },
      });
    });

    await this.invalidateCache(companyId);
    return this.prisma.cacaoReception.findFirst({
      where: { id, companyId },
      include: { supplier: true, lot: true },
    });
  }

  /** Vuelve a abrir una entrega cerrada para poder liquidarla. */
  async reopen(id: number, companyId: number) {
    const recepcion = await this.prisma.cacaoReception.findFirst({
      where: { id, companyId },
    });
    if (!recepcion) throw new NotFoundException('Recepción no encontrada');
    if (!recepcion.closedAt) {
      throw new BadRequestException('Esta entrega no está cerrada');
    }
    await this.prisma.cacaoReception.update({
      where: { id },
      data: { closedAt: null, closedBy: null, closeReason: null },
    });
    return this.prisma.cacaoReception.findFirst({
      where: { id, companyId },
      include: { supplier: true, lot: true },
    });
  }

  /**
   * Le pone precio a una entrega que se registró SIN precio (quien opera la báscula no ve dinero, así
   * que una calidad de precio provisional entra a $0). Solo mientras el lote no se haya usado: sin
   * liquidaciones y sin otros movimientos en el kárdex que la entrada. Actualiza la recepción, el
   * costo del lote y la entrada del kárdex, todo en una transacción.
   */
  async ponerPrecio(
    id: number,
    companyId: number,
    price: number,
    confirmUnusual?: boolean,
  ) {
    const recepcion = await this.prisma.cacaoReception.findFirst({
      where: { id, companyId },
    });
    if (!recepcion) throw new NotFoundException('Recepción no encontrada');
    if (recepcion.voidedAt) {
      throw new BadRequestException('Esta entrega está anulada');
    }
    if (recepcion.provisionalPrice > 0) {
      throw new BadRequestException(
        'Esta entrega ya tiene precio: solo se le puede poner a las que entraron sin precio',
      );
    }
    if (recepcion.lotId === null) {
      throw new BadRequestException('Esta entrega no tiene lote');
    }
    const lotId = recepcion.lotId;
    const liquidado = await liquidadoPorLote(this.prisma, companyId, [lotId]);
    if ((liquidado.get(lotId) ?? 0) > 0) {
      throw new BadRequestException(
        'Esta entrega ya tiene liquidaciones: no se le puede cambiar el precio',
      );
    }
    this.exigirConfirmarInusual(confirmUnusual, null, price);
    await this.prisma.$transaction(async (tx) => {
      const movimientos = await tx.cacaoKardex.findMany({
        where: { lotId, companyId },
        orderBy: { id: 'asc' },
      });
      if (movimientos.length !== 1 || movimientos[0].type !== 'ENTRY') {
        throw new BadRequestException(
          'El lote de esta entrega ya tuvo movimientos (embarques o correcciones): no se le puede cambiar el precio',
        );
      }
      const entrada = movimientos[0];
      await tx.cacaoReception.update({
        where: { id },
        data: { provisionalPrice: price },
      });
      await tx.cacaoLot.update({
        where: { id: lotId },
        data: { averageCost: price },
      });
      await tx.cacaoKardex.update({
        where: { id: entrada.id },
        data: {
          unitCost: price,
          totalCost: entrada.quantity * price,
          balanceCost: entrada.balanceQty * price,
        },
      });
    });
    await this.invalidateCache(companyId);
    return this.prisma.cacaoReception.findFirst({
      where: { id, companyId },
      include: { supplier: true, lot: true },
    });
  }

  async findQualities(companyId: number) {
    return this.prisma.cacaoQuality.findMany({
      where: { companyId },
      orderBy: { name: 'asc' },
    });
  }

  /**
   * Registra una recepción: crea su lote, la recepción y la entrada del kárdex en UNA
   * transacción (antes eran tres escrituras sueltas y una falla dejaba un lote sin
   * recepción). Si dos recepciones piden a la vez el mismo código de lote, la segunda
   * reintenta con el siguiente.
   */
  async create(dto: CreateReceptionDto, companyId: number, userId: number) {
    const unit = dto.unitOfMeasure || 'KG';

    // Una entrega no puede ser de una fecha futura (distorsiona el dashboard); se deja 1 día de margen.
    if (new Date(dto.date).getTime() > Date.now() + 24 * 60 * 60 * 1000) {
      throw new BadRequestException(
        'La fecha de la recepción no puede ser futura: revisa el día',
      );
    }

    // Los descuentos de peso (humedad + impurezas + calificación) no pueden pasar del 100 %: el peso pagable quedaría negativo.
    if (dto.humidity + dto.impurities + (dto.calificacionPct ?? 0) > 100) {
      throw new BadRequestException(
        'La suma de humedad, impurezas y calificación no puede pasar de 100 %: revisa los porcentajes',
      );
    }

    // Sin proveedor identificado: se registra a nombre de «Sin proveedor» y se asigna el real antes de liquidar.
    let supplierId: number;
    if (dto.sinProveedor) {
      supplierId = (await proveedorSinProveedor(this.prisma, companyId)).id;
    } else {
      const supplier = await this.prisma.cacaoSupplier.findFirst({
        where: { id: dto.supplierId ?? -1, companyId },
      });
      if (!supplier) throw new BadRequestException('Proveedor no encontrado');
      if (supplier.esGenerico) {
        throw new BadRequestException(
          'Para un ticket sin proveedor marca «Sin proveedor todavía» en lugar de elegirlo de la lista',
        );
      }
      supplierId = supplier.id;
    }

    const quality = await this.prisma.cacaoQuality.findFirst({
      where: { id: dto.qualityId, companyId },
    });
    if (!quality) throw new BadRequestException('Calidad no encontrada');

    // Precio fuera del rango de la calidad: se rechaza salvo que la persona ya lo haya confirmado.
    // Solo aplica a un precio provisional escrito (la calidad de precio fijo trae el suyo).
    const precio = dto.provisionalPrice ?? 0;
    if (precio > 0 && !quality.isFixedPrice && !dto.confirmPriceOutOfRange) {
      const bajo = quality.minPrice != null && precio < quality.minPrice;
      const alto = quality.maxPrice != null && precio > quality.maxPrice;
      if (bajo || alto) {
        throw new BadRequestException(
          `El precio $${precio}/kg queda ${bajo ? 'por debajo del mínimo' : 'por encima del máximo'} de la calidad ${quality.name} ($${bajo ? quality.minPrice : quality.maxPrice}/kg). Revísalo y confirma para registrarlo igual.`,
        );
      }
    }

    // Punto de acopio: si la empresa ya armó los suyos, la recepción dice en cuál se recibió.
    let puntoId: number | null = null;
    if (dto.puntoId !== undefined) {
      const punto = await this.prisma.cacaoPunto.findFirst({
        where: { id: dto.puntoId, companyId },
      });
      if (!punto)
        throw new BadRequestException('Punto de acopio no encontrado');
      if (!punto.activo) {
        throw new BadRequestException(
          'Ese punto de acopio está desactivado: elige otro',
        );
      }
      puntoId = punto.id;
    } else {
      const puntosActivos = await this.prisma.cacaoPunto.count({
        where: { companyId, activo: true },
      });
      if (puntosActivos > 0) {
        throw new BadRequestException('Selecciona el punto de acopio');
      }
    }

    // El número de ticket identifica el comprobante de pesaje: no se registra dos veces.
    if (dto.ticketNumber) {
      const repetido = await this.prisma.cacaoReception.findFirst({
        where: { companyId, ticketNumber: dto.ticketNumber },
      });
      if (repetido) throw new BadRequestException(MSG_TICKET_REPETIDO);
    }

    // Todo se guarda en kg
    const factor = await this.unitConfig.getFactor(unit, companyId);
    // Con un factor de 6 decimales (el quintal) los productos arrastran ruido: se guardan a 4 decimales.
    // Si el ticket se pesó por tandas, el bruto y la tara son la SUMA de todas las pesadas (el servidor
    // las suma: no confía en totales que mande el navegador) y cada pesada se guarda aparte.
    const tandas = dto.weighings ?? [];
    const pesadas = tandas.map((t, i) => {
      const bruto = round4(t.grossWeight * factor);
      const tara = round4(t.tare * factor);
      const neto = round4(bruto - tara);
      if (neto <= 0) {
        throw new BadRequestException(
          `La pesada ${i + 1} tiene peso neto cero o negativo: revisa su peso bruto y su tara`,
        );
      }
      return { bruto, tara, neto };
    });
    let grossWeightKg: number;
    let tareKg: number;
    if (pesadas.length > 0) {
      grossWeightKg = round4(pesadas.reduce((s, p) => s + p.bruto, 0));
      tareKg = round4(pesadas.reduce((s, p) => s + p.tara, 0));
    } else {
      if (dto.grossWeight === undefined) {
        throw new BadRequestException('El peso bruto es requerido');
      }
      grossWeightKg = round4(dto.grossWeight * factor);
      tareKg = round4((dto.tare ?? 0) * factor);
    }
    const netWeightKg = round4(grossWeightKg - tareKg);
    if (netWeightKg <= 0) {
      throw new BadRequestException(
        'El peso neto debe ser mayor a cero: revisa el peso bruto y la tara',
      );
    }
    this.exigirPesoBajoTope(grossWeightKg, netWeightKg);

    // Calidad de precio fijo sin precio escrito: se usa el de la calidad, como en la importación de
    // tickets. Si la calidad tampoco tiene precio, no se registra (nacería un lote a costo $0).
    let provPrice = dto.provisionalPrice ?? 0;
    if (quality.isFixedPrice && !(provPrice > 0)) {
      provPrice = quality.fixedPrice ?? 0;
      if (!(provPrice > 0)) {
        throw new BadRequestException(
          `Falta el precio: la calidad ${quality.name} es de precio fijo pero no tiene precio configurado. Escribe el precio o configúralo en Cacao → Configuración → Calidades`,
        );
      }
    }
    const fecha = new Date(dto.date);

    // Misma guía del mismo proveedor ya registrada: se avisa y se pide confirmar (una guía puede venir en dos pesadas).
    // Un ticket sin proveedor identificado no se compara: no se sabe de quién es.
    if (!dto.sinProveedor && !dto.confirmDuplicateGuide) {
      await this.exigirConfirmarGuia(
        this.prisma,
        companyId,
        supplierId,
        dto.guideNumber,
      );
    }

    // Peso o precio muy fuera de lo habitual: se avisa y se pide confirmar. El precio de una calidad de precio fijo
    // lo puso la empresa en su configuración, no la persona al digitar: no se compara.
    this.exigirConfirmarInusual(
      dto.confirmUnusual,
      netWeightKg,
      quality.isFixedPrice ? null : dto.provisionalPrice,
    );

    const datos: RecepcionACrear = {
      fecha,
      supplierId,
      calificacionPct: dto.calificacionPct ?? null,
      guideNumber: dto.guideNumber.trim(),
      unit,
      ticketNumber: dto.ticketNumber ?? null,
      weighingProfile: dto.weighingProfile ?? null,
      driverName: dto.driverName ?? null,
      vehiclePlate: dto.vehiclePlate ?? null,
      puntoId,
      consigned: dto.consigned ?? false,
      grossKg: grossWeightKg,
      tareKg,
      netKg: netWeightKg,
      humidity: dto.humidity,
      impurities: dto.impurities,
      provisionalPrice: provPrice,
      differential: dto.differential ?? null,
      qualityId: quality.id,
      pesadas,
      // Lo que se digita en pantalla siempre es manual: el origen nunca lo manda el navegador.
      origin: 'MANUAL',
    };

    for (let intento = 1; ; intento++) {
      try {
        const reception = await this.prisma.$transaction((tx) =>
          this.insertarRecepcion(tx, companyId, userId, datos),
        );
        await this.invalidateCache(companyId);
        return reception;
      } catch (error) {
        // Dos personas registraron el mismo ticket a la vez: gana la primera, la otra recibe el aviso
        // (no es el código de lote, así que no se reintenta).
        if (esTicketDuplicado(error)) {
          throw new BadRequestException(MSG_TICKET_REPETIDO);
        }
        if (esCodigoDuplicado(error) && intento < INTENTOS_CODIGO_DE_LOTE) {
          continue;
        }
        throw error;
      }
    }
  }

  /**
   * Guarda una recepción con su lote y la entrada del kárdex DENTRO de la transacción que se le pasa
   * (así una importación de muchos tickets puede ser todo-o-nada). Es el único punto que crea
   * recepciones: la pantalla, la importación desde Excel y, más adelante, una API de báscula pasan por
   * aquí. No valida precio, punto ni duplicados: eso lo hace quien llama. El código de lote sale de la
   * última recepción de la empresa; si dos chocan, la transacción falla con P2002 y quien llama reintenta.
   */
  async insertarRecepcion(
    tx: Prisma.TransactionClient,
    companyId: number,
    userId: number,
    d: RecepcionACrear,
  ) {
    const year = new Date().getFullYear();
    const lastLot = await tx.cacaoLot.findFirst({
      where: { companyId, code: { startsWith: `LOTE-${year}-` } },
      orderBy: { id: 'desc' },
    });
    const seq = lastLot ? parseInt(lastLot.code.split('-')[2], 10) + 1 : 1;
    const lotCode = `LOTE-${year}-${String(seq).padStart(5, '0')}`;

    const lot = await tx.cacaoLot.create({
      data: {
        code: lotCode,
        qualityId: d.qualityId,
        netWeight: d.netKg,
        averageCost: d.provisionalPrice,
        differential: d.differential,
        status: 'OPEN',
        companyId,
      },
    });

    const created = await tx.cacaoReception.create({
      data: {
        date: d.fecha,
        supplierId: d.supplierId,
        calificacionPct: d.calificacionPct ?? null,
        guideNumber: d.guideNumber,
        unitOfMeasure: d.unit,
        ticketNumber: d.ticketNumber,
        weighingProfile: d.weighingProfile,
        driverName: d.driverName,
        vehiclePlate: d.vehiclePlate,
        puntoId: d.puntoId,
        consigned: d.consigned,
        grossWeight: d.grossKg,
        tare: d.tareKg,
        netWeight: d.netKg,
        humidity: d.humidity,
        impurities: d.impurities,
        provisionalPrice: d.provisionalPrice,
        differential: d.differential,
        qualityId: d.qualityId,
        lotId: lot.id,
        origin: d.origin,
        companyId,
        createdBy: userId,
      },
      include: { supplier: true, lot: true, punto: true },
    });

    // El detalle de cada pesada (en kg), en el mismo orden en que se registraron.
    if (d.pesadas.length > 0) {
      await tx.cacaoReceptionWeighing.createMany({
        data: d.pesadas.map((p, i) => ({
          companyId,
          receptionId: created.id,
          lineNo: i + 1,
          grossWeight: p.bruto,
          tare: p.tara,
          netWeight: p.neto,
        })),
      });
    }

    // El kárdex siempre va en kg
    await tx.cacaoKardex.create({
      data: {
        lotId: lot.id,
        type: 'ENTRY',
        quantity: d.netKg,
        unitCost: d.provisionalPrice,
        totalCost: d.netKg * d.provisionalPrice,
        balanceQty: d.netKg,
        balanceCost: d.netKg * d.provisionalPrice,
        date: d.fecha,
        reference: `Recepción ${d.guideNumber}`,
        referenceUnit: d.unit,
        companyId,
      },
    });
    return created;
  }

  /**
   * Corrige una recepción que todavía no se liquidó: peso, descuentos (humedad, impurezas), calidad o
   * proveedor. Va siempre con motivo y queda registrado quién, cuándo, lo que había y lo que quedó.
   * Una recepción protegida (ticket importado, sincronizado o escaneado) no deja cambiar el peso bruto:
   * solo la tara y lo demás. Cambiar el peso o la calidad solo se permite mientras el lote no se haya
   * usado (sin embarques ni fijaciones vigentes); un cambio de peso deja en el kárdex la diferencia.
   * Si la entrega ya tiene una liquidación vigente no se corrige nada: primero hay que rechazarla o
   * anularla. `grossWeight` y `tare` van en la unidad de la recepción.
   */
  async corregir(
    id: number,
    companyId: number,
    userId: number,
    dto: CorrectReceptionDto,
  ) {
    if (
      dto.grossWeight === undefined &&
      dto.tare === undefined &&
      dto.humidity === undefined &&
      dto.impurities === undefined &&
      dto.qualityId === undefined &&
      dto.supplierId === undefined
    ) {
      throw new BadRequestException(
        'Indica qué quieres corregir: el peso, la humedad, las impurezas, la calidad o el proveedor',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      const recepcion = await tx.cacaoReception.findFirst({
        where: { id, companyId },
        include: { supplier: true },
      });
      if (!recepcion) throw new NotFoundException('Recepción no encontrada');
      if (recepcion.voidedAt) {
        throw new BadRequestException('Esta recepción está anulada');
      }

      // Ya liquidada (aunque sea en parte): primero se rechaza o se anula la liquidación.
      if (recepcion.lotId !== null) {
        const liquidado =
          (await liquidadoPorLote(tx, companyId, [recepcion.lotId])).get(
            recepcion.lotId,
          ) ?? 0;
        if (liquidado > TOLERANCIA_KG) {
          throw new BadRequestException(
            'Ya está liquidada: primero reabre la liquidación (recházala o anúlala) y después corrige la recepción',
          );
        }
      }

      const factor = await this.unitConfig.getFactor(
        recepcion.unitOfMeasure,
        companyId,
      );
      const brutoNuevo =
        dto.grossWeight === undefined
          ? recepcion.grossWeight
          : round4(dto.grossWeight * factor);
      const tareNueva =
        dto.tare === undefined ? recepcion.tare : round4(dto.tare * factor);
      const humNueva = dto.humidity ?? recepcion.humidity;
      const impNueva = dto.impurities ?? recepcion.impurities;
      if (humNueva + impNueva + (recepcion.calificacionPct ?? 0) > 100) {
        throw new BadRequestException(
          'La suma de humedad, impurezas y calificación no puede pasar de 100 %: revisa los porcentajes',
        );
      }
      const cambiaBruto = Math.abs(brutoNuevo - recepcion.grossWeight) > 0.00005;
      const cambiaTara = Math.abs(tareNueva - recepcion.tare) > 0.00005;
      const cambiaHum = Math.abs(humNueva - recepcion.humidity) > 0.00005;
      const cambiaImp = Math.abs(impNueva - recepcion.impurities) > 0.00005;
      const cambiaPeso = cambiaBruto || cambiaTara;
      const cambiaCalidad =
        dto.qualityId !== undefined && dto.qualityId !== recepcion.qualityId;
      const cambiaProveedor =
        dto.supplierId !== undefined && dto.supplierId !== recepcion.supplierId;
      if (
        !cambiaPeso &&
        !cambiaHum &&
        !cambiaImp &&
        !cambiaCalidad &&
        !cambiaProveedor
      ) {
        throw new BadRequestException('No cambiaste ningún valor');
      }
      if (cambiaBruto && esProtegida(recepcion.origin)) {
        throw new BadRequestException(
          'El peso bruto de un ticket importado, sincronizado o escaneado está protegido: solo se corrigen la tara y los descuentos',
        );
      }
      const netoNuevo = round4(brutoNuevo - tareNueva);
      if (netoNuevo <= 0) {
        throw new BadRequestException(
          'Con ese peso el neto queda en cero o negativo: revisa el peso bruto y la tara',
        );
      }
      this.exigirPesoBajoTope(brutoNuevo, netoNuevo);
      // Un peso nuevo muy por encima de lo habitual se confirma (si el peso no cambia, no se vuelve a preguntar).
      if (cambiaPeso) this.exigirConfirmarInusual(dto.confirmUnusual, netoNuevo);

      // Calidad y proveedor nuevos: tienen que ser de la empresa (y el proveedor, uno real).
      let calidadNueva: { id: number; name: string } | null = null;
      let calidadAntes: { id: number; name: string } | null = null;
      if (cambiaCalidad) {
        calidadNueva = await tx.cacaoQuality.findFirst({
          where: { id: dto.qualityId, companyId },
          select: { id: true, name: true },
        });
        if (!calidadNueva) throw new BadRequestException('Calidad no encontrada');
        calidadAntes =
          recepcion.qualityId === null
            ? null
            : await tx.cacaoQuality.findFirst({
                where: { id: recepcion.qualityId, companyId },
                select: { id: true, name: true },
              });
      }
      let proveedorNuevo: { id: number; name: string } | null = null;
      if (cambiaProveedor) {
        const p = await tx.cacaoSupplier.findFirst({
          where: { id: dto.supplierId, companyId },
        });
        if (!p) throw new BadRequestException('Proveedor no encontrado');
        if (p.esGenerico) {
          throw new BadRequestException(
            'Elige un proveedor real, no «Sin proveedor»',
          );
        }
        proveedorNuevo = { id: p.id, name: p.name };
        // Con el proveedor nuevo la guía puede repetirse: se avisa (409) y se corrige solo si la persona confirma.
        if (!dto.confirmDuplicateGuide) {
          await this.exigirConfirmarGuia(
            tx,
            companyId,
            p.id,
            recepcion.guideNumber,
            id,
          );
        }
      }

      // Peso y calidad tocan el lote: solo mientras no se haya usado (embarques, fijaciones, otros movimientos).
      if (cambiaPeso || cambiaCalidad) {
        if (cambiaPeso) {
          const pesadas = await tx.cacaoReceptionWeighing.count({
            where: { receptionId: id, companyId },
          });
          if (pesadas > 0) {
            throw new BadRequestException(
              'Este ticket tiene varias pesadas: su peso no se corrige desde aquí',
            );
          }
        }
        if (recepcion.lotId === null) {
          throw new BadRequestException('La recepción no tiene lote');
        }
        await tx.$queryRaw`SELECT "id" FROM "CacaoLot" WHERE "id" = ${recepcion.lotId} FOR UPDATE`;
        const l = await tx.cacaoLot.findFirst({
          where: { id: recepcion.lotId, companyId },
        });
        if (!l) throw new NotFoundException('Lote no encontrado');
        const embarques = await tx.cacaoShipmentLot.count({
          where: { lotId: l.id, shipment: { status: { not: 'CANCELLED' } } },
        });
        const fijaciones = await tx.cacaoPriceFixing.count({
          where: { lotId: l.id, status: { not: 'VOIDED' } },
        });
        if (
          embarques > 0 ||
          fijaciones > 0 ||
          Math.abs(l.netWeight - recepcion.netWeight) > TOLERANCIA_KG
        ) {
          throw new BadRequestException(
            'El lote de esta recepción ya se usó (embarque o fijación de precio): no se puede cambiar el peso ni la calidad. Anula primero lo que lo usa',
          );
        }
        const loteData: Prisma.CacaoLotUpdateInput = {};
        if (cambiaPeso) loteData.netWeight = netoNuevo;
        if (calidadNueva) {
          loteData.quality = { connect: { id: calidadNueva.id } };
        }
        await tx.cacaoLot.update({ where: { id: l.id }, data: loteData });
        if (cambiaPeso) {
          const diferencia = round4(netoNuevo - recepcion.netWeight);
          const previo = await tx.cacaoKardex.findFirst({
            where: { lotId: l.id, companyId },
            orderBy: { id: 'desc' },
          });
          const costo = round4(Math.abs(diferencia) * l.averageCost);
          const entra = diferencia > 0;
          await tx.cacaoKardex.create({
            data: {
              lotId: l.id,
              type: entra ? 'ENTRY' : 'EXIT',
              quantity: Math.abs(diferencia),
              unitCost: l.averageCost,
              totalCost: costo,
              balanceQty: round4((previo?.balanceQty ?? 0) + diferencia),
              balanceCost: round4(
                (previo?.balanceCost ?? 0) + (entra ? costo : -costo),
              ),
              date: new Date(),
              reference: `Corrección de peso de la recepción ${recepcion.guideNumber}`,
              referenceUnit: recepcion.unitOfMeasure,
              companyId,
            },
          });
        }
      }

      const datos: Prisma.CacaoReceptionUncheckedUpdateInput = {
        grossWeight: brutoNuevo,
        tare: tareNueva,
        netWeight: netoNuevo,
        humidity: humNueva,
        impurities: impNueva,
      };
      if (calidadNueva) datos.qualityId = calidadNueva.id;
      if (proveedorNuevo) {
        datos.supplierId = proveedorNuevo.id;
        // Si venía «Sin proveedor», esto también es asignarle el real: queda quién y cuándo.
        if (recepcion.supplier.esGenerico) {
          datos.proveedorAsignadoAt = new Date();
          datos.proveedorAsignadoBy = userId;
        }
      }
      await tx.cacaoReception.update({ where: { id }, data: datos });
      const fila = await tx.cacaoReceptionCorrection.create({
        data: {
          companyId,
          receptionId: id,
          reason: dto.reason.trim(),
          tareBefore: recepcion.tare,
          tareAfter: tareNueva,
          netBefore: recepcion.netWeight,
          netAfter: netoNuevo,
          humidityBefore: recepcion.humidity,
          humidityAfter: humNueva,
          impuritiesBefore: recepcion.impurities,
          impuritiesAfter: impNueva,
          createdBy: userId,
        },
      });
      // Lo que no cabe en las columnas fijas (peso bruto, calidad, proveedor) va en un JSON de texto.
      const extra: Record<string, unknown> = {};
      if (cambiaBruto) {
        extra.grossBefore = recepcion.grossWeight;
        extra.grossAfter = brutoNuevo;
      }
      if (calidadNueva) {
        extra.qualityBefore = calidadAntes?.name ?? null;
        extra.qualityAfter = calidadNueva.name;
      }
      if (proveedorNuevo) {
        extra.supplierBefore = recepcion.supplier.name;
        extra.supplierAfter = proveedorNuevo.name;
      }
      if (Object.keys(extra).length > 0) {
        const json = JSON.stringify(extra);
        await tx.$executeRaw`UPDATE "CacaoReceptionCorrection" SET "extra" = ${json} WHERE "id" = ${fila.id}`;
      }
    });
    await this.invalidateCache(companyId);
    return this.prisma.cacaoReception.findFirst({
      where: { id, companyId },
      include: { supplier: true, lot: true, punto: true },
    });
  }

  /**
   * Le asigna el proveedor real a un ticket que entró «Sin proveedor». Solo se puede mientras el ticket siga
   * a nombre de «Sin proveedor» y no esté anulado; queda registrado quién y cuándo. Después de esto el
   * ticket se liquida como cualquier otro.
   */
  async asignarProveedor(
    id: number,
    companyId: number,
    userId: number,
    supplierId: number,
    confirmDuplicateGuide = false,
  ) {
    const recepcion = await this.prisma.cacaoReception.findFirst({
      where: { id, companyId },
      include: { supplier: true },
    });
    if (!recepcion) throw new NotFoundException('Recepción no encontrada');
    if (recepcion.voidedAt) {
      throw new BadRequestException('Esta recepción está anulada');
    }
    if (!recepcion.supplier.esGenerico) {
      throw new BadRequestException(
        'Este ticket ya tiene proveedor: solo se asigna a los que están «Sin proveedor»',
      );
    }
    const proveedor = await this.prisma.cacaoSupplier.findFirst({
      where: { id: supplierId, companyId },
    });
    if (!proveedor) throw new BadRequestException('Proveedor no encontrado');
    if (proveedor.esGenerico) {
      throw new BadRequestException('Elige un proveedor real, no «Sin proveedor»');
    }
    if (!confirmDuplicateGuide) {
      await this.exigirConfirmarGuia(
        this.prisma,
        companyId,
        proveedor.id,
        recepcion.guideNumber,
        id,
      );
    }
    // Solo cambia si sigue sin proveedor: si otra persona lo asignó a la vez, esta recibe el aviso.
    const cambio = await this.prisma.cacaoReception.updateMany({
      where: { id, companyId, supplierId: recepcion.supplierId },
      data: {
        supplierId: proveedor.id,
        proveedorAsignadoAt: new Date(),
        proveedorAsignadoBy: userId,
      },
    });
    if (cambio.count === 0) {
      throw new BadRequestException('Este ticket ya tiene proveedor');
    }
    await this.invalidateCache(companyId);
    return this.prisma.cacaoReception.findFirst({
      where: { id, companyId },
      include: { supplier: true, lot: true, punto: true },
    });
  }

  /** Historial de correcciones de una recepción: lo que había, lo que quedó, quién, cuándo y por qué. */
  async listarCorrecciones(id: number, companyId: number) {
    const recepcion = await this.prisma.cacaoReception.findFirst({
      where: { id, companyId },
      select: { id: true },
    });
    if (!recepcion) throw new NotFoundException('Recepción no encontrada');
    const filas = await this.prisma.cacaoReceptionCorrection.findMany({
      where: { receptionId: id, companyId },
      orderBy: { id: 'desc' },
    });
    const usuarios = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(filas.map((f) => f.createdBy))] } },
      select: { id: true, fullName: true },
    });
    const nombre = new Map(usuarios.map((u) => [u.id, u.fullName]));
    // Peso bruto, calidad y proveedor (columna «extra», solo SQL). Si la columna aún no existe, no hay nada que mostrar.
    const extras = new Map<number, Record<string, unknown>>();
    try {
      const crudas = await this.prisma.$queryRaw<
        { id: number; extra: string | null }[]
      >`SELECT "id", "extra" FROM "CacaoReceptionCorrection" WHERE "receptionId" = ${id} AND "companyId" = ${companyId}`;
      for (const c of crudas) {
        if (c.extra) extras.set(c.id, JSON.parse(c.extra));
      }
    } catch {
      // sin la columna «extra»: el historial sigue mostrando tara y descuentos
    }
    return filas.map((f) => ({
      ...f,
      ...(extras.get(f.id) ?? {}),
      createdByName: nombre.get(f.createdBy) ?? 'Usuario eliminado',
    }));
  }

  async invalidateCache(companyId: number): Promise<void> {
    await this.cache.invalidate(`dashboard:acopio:${companyId}`);
    await this.cache.invalidate(`dashboard:dinero:${companyId}`);
    await this.cache.invalidate(`kardex:${companyId}:*`);
  }
}
