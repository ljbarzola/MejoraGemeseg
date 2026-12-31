import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

/** Evento que el operador genera a mano (p. ej. un cliente llama por teléfono). */
export class EventoManualDto {
  @IsInt({ message: 'Elige la cuenta' }) cuentaId: number;
  @IsInt({ message: 'Elige el evento' }) codigoId: number;
  @IsOptional() @IsString() @MaxLength(10) zona?: string;
  @IsString()
  @Matches(/\S/, { message: 'Escribe el motivo' })
  @MaxLength(300)
  motivo: string;
}
