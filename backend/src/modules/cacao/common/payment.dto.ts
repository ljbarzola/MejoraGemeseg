import { BadRequestException } from '@nestjs/common';
import {
  IsIn,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export const PAYMENT_METHODS = ['TRANSFER', 'CASH', 'CHECK'] as const;

/** Cuerpo de un pago (cuentas por pagar) o de un cobro (cuentas por cobrar). */
export class PaymentDto {
  @IsNumber(
    { maxDecimalPlaces: 2 },
    { message: 'El monto debe tener máximo 2 decimales' },
  )
  @IsPositive({ message: 'El monto debe ser mayor a cero' })
  amount: number;

  @IsIn(PAYMENT_METHODS, { message: 'Método de pago no válido' })
  method: (typeof PAYMENT_METHODS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string;
}

/** Motivo obligatorio al anular un pago o un cobro. */
export class VoidPaymentDto {
  @IsString()
  @MinLength(3, { message: 'Indica el motivo (mínimo 3 caracteres)' })
  @MaxLength(500)
  reason: string;
}

export const round2 = (n: number) =>
  Math.round((n + Number.EPSILON) * 100) / 100;

/** Diferencia máxima que se tolera al comparar montos en dólares. */
export const TOLERANCIA_MONTO = 0.005;

/** Un monto en dólares para los mensajes: «$6,422.34» (con separador de miles y dos decimales). */
export const usd = (n: number) =>
  `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Pago de una cuenta por pagar: además de lo de siempre, la fecha en que se pagó (opcional, `AAAA-MM-DD`).
 * Sin fecha se toma el momento del registro. No puede ser futura.
 */
export class PagoCuentaDto extends PaymentDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha de pago no es válida (usa el formato AAAA-MM-DD)',
  })
  date?: string;
}

/** Cuerpo opcional al pagar una solicitud ya autorizada: solo la fecha en que se pagó. */
export class PagoSolicitudDto {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha de pago no es válida (usa el formato AAAA-MM-DD)',
  })
  date?: string;
}

/** Hoy en Ecuador (UTC−5) como `AAAA-MM-DD`. */
export const hoyEcuadorISO = () =>
  new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);

/**
 * La fecha de pago elegida, lista para guardarse: al mediodía UTC de ese día, así se lee como el mismo día
 * en Ecuador y en UTC. `undefined` si no se eligió. Una fecha inexistente o futura se rechaza.
 */
export function fechaDePago(date?: string): Date | undefined {
  if (!date) return undefined;
  const d = new Date(`${date}T12:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) {
    throw new BadRequestException('La fecha de pago no es válida');
  }
  if (date > hoyEcuadorISO()) {
    throw new BadRequestException('La fecha de pago no puede ser futura');
  }
  return d;
}

/** El día (`AAAA-MM-DD`) de una fecha guardada de la liquidación o de la cuenta. */
const diaISO = (d: Date | string) => new Date(d).toISOString().slice(0, 10);

/** «21/01/2027» a partir de un `AAAA-MM-DD`. */
const diaMes = (iso: string) => iso.split('-').reverse().join('/');

/**
 * Un pago no puede ser anterior a la liquidación que lo origina (ni, si no hubiera liquidación, a la cuenta por pagar).
 * `minimo` es esa fecha; si no se eligió fecha de pago no hay nada que comprobar.
 */
export function validarPagoNoAnterior(
  fechaPago: Date | undefined,
  minimo: { fecha?: Date | string | null; de: 'liquidación' | 'cuenta por pagar' },
) {
  if (!fechaPago || !minimo.fecha) return;
  const dia = diaISO(minimo.fecha);
  if (diaISO(fechaPago) < dia) {
    throw new BadRequestException(
      `La fecha de pago no puede ser anterior al ${diaMes(dia)} (fecha de la ${minimo.de})`,
    );
  }
}
