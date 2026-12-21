import { Transform } from 'class-transformer';
import { IsNumber, Max, Min } from 'class-validator';

/** Precio ($/kg) que quien lleva los pagos le pone a una entrega que se registró sin precio. */
export class SetReceptionPriceDto {
  // Un precio escrito por quintal y pasado a kilo trae muchos decimales: se redondea a 4 en vez de rechazarlo.
  @Transform(({ value }) => (typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 10000) / 10000 : value))
  @IsNumber({ maxDecimalPlaces: 4 }, { message: 'El precio debe ser un número' })
  @Min(0.0001, { message: 'El precio debe ser mayor a cero' })
  @Max(30, { message: 'El precio por kilo no puede pasar de $30' })
  price: number;
}
