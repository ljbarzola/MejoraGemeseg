import {
  IsDateString,
  IsNumber,
  IsOptional,
  IsPositive,
  Max,
  Min,
} from 'class-validator';
import { PRECIO_MAXIMO_KG } from './create-price-fixing.dto';

export class UpdatePriceFixingDto {
  @IsNumber()
  @IsOptional()
  @Min(0, { message: 'El precio de referencia no puede ser negativo' })
  @Max(100000, { message: 'El precio de referencia es demasiado alto' })
  referencePrice?: number;

  @IsNumber()
  @IsOptional()
  @Min(-100000)
  @Max(100000)
  differential?: number;

  @IsNumber({ maxDecimalPlaces: 4 }, { message: 'El precio fijado admite máximo 4 decimales' })
  @IsPositive({ message: 'El precio fijado debe ser mayor a cero' })
  @Max(PRECIO_MAXIMO_KG, {
    message: `El precio fijado no puede superar $${PRECIO_MAXIMO_KG}/kg: revisa que no sobre un cero`,
  })
  @IsOptional()
  fixedPrice?: number;

  @IsNumber()
  @Min(0)
  @IsOptional()
  pendingWeight?: number;

  @IsDateString()
  @IsOptional()
  deadline?: string;
}
