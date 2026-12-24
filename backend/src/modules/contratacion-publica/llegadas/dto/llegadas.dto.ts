import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const texto = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class MarcarLlegadaDto {
  @Type(() => Number)
  @IsInt()
  puestoId: number;

  @Transform(texto)
  @IsString()
  @MaxLength(60)
  cedula: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitud?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitud?: number | null;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  precisionM?: number | null;

  /** Por qué no hay ubicación: permiso negado, sin GPS, tiempo agotado. */
  @IsOptional()
  @IsIn(['PERMISO_NEGADO', 'NO_DISPONIBLE', 'TIEMPO_AGOTADO', 'NO_SOPORTADO'])
  motivoSinUbicacion?: string | null;
}

export class HoyLlegadasQueryDto {
  @IsOptional()
  @Matches(FECHA, { message: 'La fecha debe tener el formato AAAA-MM-DD.' })
  fecha?: string;
}

export class ResumenLlegadasQueryDto {
  @IsOptional()
  @Matches(FECHA, { message: 'La fecha debe tener el formato AAAA-MM-DD.' })
  desde?: string;

  @IsOptional()
  @Matches(FECHA, { message: 'La fecha debe tener el formato AAAA-MM-DD.' })
  hasta?: string;

  @IsOptional()
  @Matches(/^(PUBLICA|PRIVADA)$/, { message: 'El tipo debe ser PUBLICA o PRIVADA.' })
  tipo?: string;
}

export class ConfigLlegadasDto {
  @Type(() => Number)
  @IsInt({ message: 'La tolerancia debe ser un número entero de minutos.' })
  @Min(0, { message: 'La tolerancia no puede ser negativa.' })
  @Max(180, { message: 'La tolerancia máxima es de 180 minutos.' })
  toleranciaMin: number;
}

export class UbicacionPuestoDto {
  @Type(() => Number)
  @IsNumber({}, { message: 'Escribe la latitud con números (p. ej. -2.170998).' })
  @Min(-90, { message: 'La latitud va de -90 a 90.' })
  @Max(90, { message: 'La latitud va de -90 a 90.' })
  latitud: number;

  @Type(() => Number)
  @IsNumber({}, { message: 'Escribe la longitud con números (p. ej. -79.922359).' })
  @Min(-180, { message: 'La longitud va de -180 a 180.' })
  @Max(180, { message: 'La longitud va de -180 a 180.' })
  longitud: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'El radio debe ser un número entero de metros.' })
  @Min(20, { message: 'El radio mínimo es de 20 metros.' })
  @Max(5000, { message: 'El radio máximo es de 5000 metros.' })
  radioM?: number;
}

export class ControlPuestoDto {
  @IsBoolean()
  activo: boolean;
}
