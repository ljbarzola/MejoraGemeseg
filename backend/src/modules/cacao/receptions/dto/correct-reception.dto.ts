import { IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

/**
 * Corrección de una recepción que todavía no se liquidó, siempre con motivo: peso, descuentos, calidad
 * o proveedor. En un ticket protegido (importado, sincronizado o escaneado) el peso bruto no se cambia.
 */
export class CorrectReceptionDto {
  /** Peso bruto nuevo, en la unidad de la recepción (solo en recepciones digitadas a mano). */
  @IsOptional()
  @IsNumber()
  @Min(0, { message: 'El peso bruto no puede ser negativo' })
  grossWeight?: number;

  /** Calidad nueva. */
  @IsOptional()
  @IsInt({ message: 'Elige la calidad' })
  qualityId?: number;

  /** Proveedor nuevo (uno real, no «Sin proveedor»). */
  @IsOptional()
  @IsInt({ message: 'Elige el proveedor' })
  supplierId?: number;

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
