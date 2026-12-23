import {
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  Max,
  Min,
} from 'class-validator';

/** Tope razonable de un precio por kilo ($/kg): atrapa un 99 o un 4000 escrito por error. */
export const PRECIO_MAXIMO_KG = 30;

export class CreatePriceFixingDto {
  @IsInt({ message: 'Elige el lote' })
  lotId: number;

  /** Precio ICE de referencia, en $/T. */
  @IsNumber()
  @Min(0, { message: 'El precio de referencia no puede ser negativo' })
  @Max(100000, { message: 'El precio de referencia es demasiado alto' })
  referencePrice: number;

  /** Si no viene, se toma el del lote (o el de su recepción). */
  @IsNumber()
  @IsOptional()
  @Min(-100000)
  @Max(100000)
  differential?: number;

  @IsNumber({ maxDecimalPlaces: 10 }, { message: 'El precio fijado debe ser un número' })
  @IsPositive({ message: 'El precio fijado debe ser mayor a cero' })
  @Max(PRECIO_MAXIMO_KG, {
    message: `El precio fijado no puede superar $${PRECIO_MAXIMO_KG}/kg: revisa que no sobre un cero`,
  })
  fixedPrice: number;

  @IsDateString()
  @IsOptional()
  deadline?: string;
}
