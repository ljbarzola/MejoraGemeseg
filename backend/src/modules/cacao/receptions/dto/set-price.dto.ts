import { Transform } from 'class-transformer';
import { IsBoolean, IsNumber, IsOptional, Max, Min } from 'class-validator';

/** Precio ($/kg) que quien lleva los pagos le pone a una entrega que se registró sin precio. */
export class SetReceptionPriceDto {
  // Un precio escrito por quintal y pasado a kilo trae muchos decimales: se guarda con 10 (2026-12-22, ronda 8).
  // Con 4, $205/qq quedaba en $4.5195/kg y 817 kg salían $3,692.43 en vez de $3,692.41 (kg ÷ 45.359237 × $/qq).
  @Transform(({ value }) => (typeof value === 'number' && Number.isFinite(value) ? Math.round(value * 1e10) / 1e10 : value))
  @IsNumber({ maxDecimalPlaces: 10 }, { message: 'El precio debe ser un número' })
  @Min(0.0000000001, { message: 'El precio debe ser mayor a cero' })
  @Max(30, { message: 'El precio por kilo no puede pasar de $30' })
  price: number;

  /** Ya se avisó que el precio está muy por debajo de lo habitual ($50/qq) y la persona confirmó que está bien. */
  @IsOptional()
  @IsBoolean({ message: 'La confirmación del valor inusual no es válida' })
  confirmUnusual?: boolean;
}
