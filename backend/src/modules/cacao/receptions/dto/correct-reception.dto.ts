import { IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

/**
 * Corrección de una recepción protegida (importada, sincronizada o escaneada): solo la tara y los
 * descuentos, siempre con motivo. El peso bruto no se puede cambiar.
 */
export class CorrectReceptionDto {
  /** Tara nueva, en la unidad de la recepción. */
  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'La tara no puede ser negativa' })
  tare?: number;

  /** Humedad nueva, en %. */
  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'La humedad va de 0 a 100' })
  @Max(100, { message: 'La humedad va de 0 a 100' })
  humidity?: number;

  /** Impurezas nuevas, en %. */
  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'Las impurezas van de 0 a 100' })
  @Max(100, { message: 'Las impurezas van de 0 a 100' })
  impurities?: number;

  /** Por qué se corrige (obligatorio). */
  @IsString()
  @MinLength(3, { message: 'Indica el motivo (mínimo 3 caracteres)' })
  @MaxLength(500)
  reason: string;
}
