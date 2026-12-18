import { IsNumber, Max, Min } from 'class-validator';

/** Precio ($/kg) que quien lleva los pagos le pone a una entrega que se registró sin precio. */
export class SetReceptionPriceDto {
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0.0001, { message: 'El precio debe ser mayor a cero' })
  @Max(30, { message: 'El precio por kilo no puede pasar de $30' })
  price: number;
}
