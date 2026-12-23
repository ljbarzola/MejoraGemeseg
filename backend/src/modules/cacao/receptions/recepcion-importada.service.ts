import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CacaoUnitConfigService } from '../unit-config/unit-config.service';
import { CacaoReceptionsService, type OrigenTicket } from './receptions.service';

const round4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

/**
 * Un ticket de pesaje que llega de afuera (archivo Excel/CSV hoy; una API de báscula mañana). Todo ya
 * está resuelto y comprobado por quien lo manda: proveedor y calidad existen y son de la empresa, el punto
 * es válido y el ticket no está repetido. Los pesos van en la unidad indicada.
 */
export interface TicketImportado {
  ticketNumber: string;
  fecha: Date;
  supplierId: number;
  qualityId: number;
  puntoId: number | null;
  /** KG, TON, SACO, QQ o LB. */
  unit: string;
  grossWeight: number;
  tare: number;
  humidity: number;
  impurities: number;
  /** Calificación % (descuenta peso al liquidar); 0 o ausente = sin calificación. */
  calificacionPct?: number;
  /** $/kg, obligatorio y mayor a cero (el de la fila o, si no trae, el de la calidad). */
  provisionalPrice: number;
  guideNumber?: string | null;
  weighingProfile?: string | null;
  driverName?: string | null;
  vehiclePlate?: string | null;
  /** De dónde vino: por defecto IMPORTED (archivo o equipo); SCANNED si se escaneó. Nunca MANUAL. */
  origin?: Exclude<OrigenTicket, 'MANUAL'>;
}

/**
 * Crea recepciones «no manuales» (protegidas). Es el punto único al que se conectará una API de báscula:
 * quien la reciba resuelve proveedor y calidad y llama a `crear` dentro de su transacción; la protección
 * (peso bloqueado, solo tara y descuentos con motivo) viene sola del origen.
 */
@Injectable()
export class CacaoRecepcionImportadaService {
  constructor(
    private readonly recepciones: CacaoReceptionsService,
    private readonly unitConfig: CacaoUnitConfigService,
  ) {}

  /** Kilos que pesa la unidad de la empresa; falla con un mensaje claro si es saco y no está configurado. */
  factorDe(unit: string, companyId: number) {
    return this.unitConfig.getFactor(unit, companyId);
  }

  async crear(
    tx: Prisma.TransactionClient,
    companyId: number,
    userId: number,
    t: TicketImportado,
  ) {
    if (!(t.provisionalPrice > 0)) {
      throw new BadRequestException(
        `El ticket ${t.ticketNumber} no tiene precio: una recepción importada no puede crear un lote a costo $0`,
      );
    }
    const factor = await this.unitConfig.getFactor(t.unit, companyId);
    const grossKg = round4(t.grossWeight * factor);
    const tareKg = round4(t.tare * factor);
    const netKg = round4(grossKg - tareKg);
    if (netKg <= 0) {
      throw new BadRequestException(
        `El ticket ${t.ticketNumber} tiene peso neto cero o negativo`,
      );
    }
    return this.recepciones.insertarRecepcion(tx, companyId, userId, {
      fecha: t.fecha,
      supplierId: t.supplierId,
      calificacionPct: t.calificacionPct ? t.calificacionPct : null,
      guideNumber: (t.guideNumber ?? t.ticketNumber).trim(),
      unit: t.unit,
      ticketNumber: t.ticketNumber,
      weighingProfile: t.weighingProfile ?? null,
      driverName: t.driverName ?? null,
      vehiclePlate: t.vehiclePlate ?? null,
      puntoId: t.puntoId,
      consigned: false,
      grossKg,
      tareKg,
      netKg,
      humidity: t.humidity,
      impurities: t.impurities,
      provisionalPrice: t.provisionalPrice,
      differential: null,
      qualityId: t.qualityId,
      pesadas: [],
      origin: t.origin ?? 'IMPORTED',
    });
  }
}
