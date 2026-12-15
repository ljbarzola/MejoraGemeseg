import { IsString, IsBoolean, IsOptional } from 'class-validator';

export class RegistrarMovimientoDto {
  @IsString()
  cedula: string;

  @IsString()
  nombreGuardia: string;
}

export class UpdateMovimientoItemDto {
  @IsBoolean()
  completado: boolean;

  @IsString()
  @IsOptional()
  notas?: string;

  /** «No aplica» (solo con completado = true): el trámite no corresponde a esta persona. */
  @IsBoolean()
  @IsOptional()
  noAplica?: boolean;
}
