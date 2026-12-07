import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { ALCANCES_FICHA, ESTADOS_FICHA } from '../cotizador-fichas.service';

// Textos de una ficha comercial (todos opcionales al editar; el servidor recorta a 1200 caracteres).
class TextosFichaDto {
  @IsOptional() @IsString() @MaxLength(3000) queEs?: string;
  @IsOptional() @IsString() @MaxLength(3000) paraQuien?: string;
  @IsOptional() @IsString() @MaxLength(3000) cuandoConviene?: string;
  @IsOptional() @IsString() @MaxLength(3000) ofrecerJunto?: string;
  @IsOptional() @IsString() @MaxLength(3000) preguntarAlCliente?: string;
  @IsOptional() @IsString() @MaxLength(3000) noPrometer?: string;
}

export class CreateCotFichaDto extends TextosFichaDto {
  @IsIn([...ALCANCES_FICHA]) alcance: string;
  @IsOptional() @IsString() @MaxLength(40) productCode?: string;
  @IsOptional() @IsString() @MaxLength(200) familia?: string;
}

export class UpdateCotFichaDto extends TextosFichaDto {}

export class EstadoCotFichaDto {
  @IsIn([...ESTADOS_FICHA]) estado: string;
}

export class GenerarCotFichaDto {
  @IsIn([...ALCANCES_FICHA]) alcance: string;
  @IsOptional() @IsString() @MaxLength(40) productCode?: string;
  @IsOptional() @IsString() @MaxLength(200) familia?: string;
}

export class GenerarPendientesDto {
  @IsOptional() @IsInt() @Min(1) @Max(10) limite?: number;
}
