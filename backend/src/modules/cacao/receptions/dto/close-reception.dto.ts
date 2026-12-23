import { IsString, MaxLength, MinLength } from 'class-validator';

/** Motivo obligatorio al cerrar una entrega sin liquidarla. */
export class CloseReceptionDto {
  @IsString({ message: 'Indica el motivo' })
  @MinLength(3, { message: 'Indica el motivo (mínimo 3 caracteres)' })
  @MaxLength(500, { message: 'El motivo admite como máximo 500 caracteres' })
  reason: string;
}
