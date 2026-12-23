import { IsBoolean, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { MSG_PESO_TOPE, PESO_TOPE_NUMERO_MAX } from '../../common/limites';

/**
 * Corrección de una recepción que todavía no se liquidó, siempre con motivo: peso, descuentos, calidad
 * o proveedor. En un ticket protegido (importado, sincronizado o escaneado) el peso bruto no se cambia.
 */
export class CorrectReceptionDto {
  /** Peso bruto nuevo, en la unidad de la recepción (solo en recepciones digitadas a mano). */
  @IsOptional()
  @IsNumber({}, { message: 'El peso bruto debe ser un número' })
  @Min(0, { message: 'El peso bruto no puede ser negativo' })
  // Tope suelto sobre el número escrito (la unidad es la de la recepción y el DTO no la conoce); el exacto, en kg, lo revisa el servicio.
  @Max(PESO_TOPE_NUMERO_MAX, { message: MSG_PESO_TOPE })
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
  @IsNumber({}, { message: 'La tara debe ser un número' })
  @Min(0, { message: 'La tara no puede ser negativa' })
  tare?: number;

  /** Humedad nueva, en %. */
  @IsOptional()
  @IsNumber({}, { message: 'La humedad debe ser un número' })
  @Min(0, { message: 'La humedad va de 0 a 100 %' })
  @Max(100, { message: 'La humedad va de 0 a 100 %' })
  humidity?: number;

  /** Impurezas nuevas, en %. */
  @IsOptional()
  @IsNumber({}, { message: 'Las impurezas deben ser un número' })
  @Min(0, { message: 'Las impurezas van de 0 a 100 %' })
  @Max(100, { message: 'Las impurezas van de 0 a 100 %' })
  impurities?: number;

  /** Por qué se corrige (obligatorio). */
  @IsString({ message: 'Indica el motivo de la corrección' })
  @MinLength(3, { message: 'Indica el motivo (mínimo 3 caracteres)' })
  @MaxLength(500, { message: 'El motivo admite como máximo 500 caracteres' })
  reason: string;

  /** Ya se avisó que, con el proveedor nuevo, la guía se repite, y la persona confirmó que es otra pesada. */
  @IsOptional()
  @IsBoolean({ message: 'La confirmación de la guía repetida no es válida' })
  confirmDuplicateGuide?: boolean;

  /** Ya se avisó que el peso nuevo (más de 50.000 kg) está muy fuera de lo habitual y la persona confirmó que está bien. */
  @IsOptional()
  @IsBoolean({ message: 'La confirmación del valor inusual no es válida' })
  confirmUnusual?: boolean;
}
