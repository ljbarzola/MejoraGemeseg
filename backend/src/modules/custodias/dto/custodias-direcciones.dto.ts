import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';

export class DireccionSalidaDto {
  @IsString()
  @MaxLength(60, { message: 'El nombre puede tener hasta 60 letras.' })
  nombre: string;

  @IsString()
  @MaxLength(250, { message: 'La dirección puede tener hasta 250 letras.' })
  direccion: string;

  @IsOptional()
  @ValidateIf((o) => o.lat !== null)
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number | null;

  @IsOptional()
  @ValidateIf((o) => o.lng !== null)
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number | null;

  @IsOptional()
  @IsBoolean()
  porDefecto?: boolean;
}

export class OrdenDireccionesDto {
  @IsArray()
  @ArrayMaxSize(100)
  @IsInt({ each: true })
  ids: number[];
}
