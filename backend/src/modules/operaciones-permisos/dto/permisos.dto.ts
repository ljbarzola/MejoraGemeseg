import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { AMBITOS } from '../permisos.util';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MSG_FECHA = 'La fecha debe tener el formato AAAA-MM-DD.';

// Los textos llegan sin espacios sobrantes; un texto vacío significa «sin dato» y se guarda como null en el servicio.
const textoReq = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const texto = ({ value }: { value: unknown }) => {
  const t = typeof value === 'string' ? value.trim() : value;
  return t === '' ? null : t;
};

export class CrearPermisoDto {
  @Type(() => Number) @IsInt({ message: 'Elige el tipo de permiso.' }) @Min(1)
  tipoId: number;

  @IsOptional() @Transform(texto) @IsString() @MaxLength(160)
  titulo?: string | null;

  @IsOptional() @Transform(texto) @IsString() @MaxLength(60)
  provincia?: string | null;

  @IsOptional() @Transform(texto) @IsString() @MaxLength(160)
  ubicacion?: string | null;

  @IsOptional() @Transform(texto) @IsString() @MaxLength(160)
  emisor?: string | null;

  @IsOptional() @Transform(texto) @IsString() @MaxLength(80)
  numero?: string | null;

  @IsOptional() @Transform(texto) @Matches(FECHA, { message: MSG_FECHA })
  emitidoEl?: string | null;

  @IsOptional() @Transform(texto) @Matches(FECHA, { message: MSG_FECHA })
  venceEl?: string | null;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  responsableId?: number | null;

  @IsOptional() @Transform(texto) @IsString() @MaxLength(2000)
  notas?: string | null;
}

/** El tipo no se cambia después de crear el permiso (cambiaría su checklist y sus avisos). */
export class ActualizarPermisoDto {
  @IsOptional() @Transform(texto) @IsString() @MaxLength(160)
  titulo?: string | null;

  @IsOptional() @Transform(texto) @IsString() @MaxLength(60)
  provincia?: string | null;

  @IsOptional() @Transform(texto) @IsString() @MaxLength(160)
  ubicacion?: string | null;

  @IsOptional() @Transform(texto) @IsString() @MaxLength(160)
  emisor?: string | null;

  @IsOptional() @Transform(texto) @IsString() @MaxLength(80)
  numero?: string | null;

  @IsOptional() @Transform(texto) @Matches(FECHA, { message: MSG_FECHA })
  emitidoEl?: string | null;

  @IsOptional() @Transform(texto) @Matches(FECHA, { message: MSG_FECHA })
  venceEl?: string | null;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1)
  responsableId?: number | null;

  @IsOptional() @Transform(texto) @IsString() @MaxLength(2000)
  notas?: string | null;
}

export class TipoPermisoDto {
  @Transform(textoReq) @IsString() @MinLength(2, { message: 'Escribe el nombre del tipo.' }) @MaxLength(120)
  nombre: string;

  @IsIn(AMBITOS as unknown as string[], { message: 'Ámbito no válido.' })
  ambito: string;

  @IsBoolean()
  vence: boolean;

  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(240)
  vigenciaMeses?: number | null;

  @IsArray() @ArrayMaxSize(8) @Type(() => Number) @IsInt({ each: true }) @Min(1, { each: true }) @Max(730, { each: true })
  diasAviso: number[];

  @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @MaxLength(200, { each: true })
  checklist: string[];

  @IsBoolean()
  informaSercop: boolean;

  @IsOptional() @Transform(texto) @IsString() @MaxLength(40)
  dependeDeCodigo?: string | null;

  @IsOptional() @Transform(texto) @IsString() @MaxLength(400)
  descripcion?: string | null;

  @IsOptional() @IsBoolean()
  activo?: boolean;
}

export class UmbralPuestosDto {
  @Type(() => Number) @IsInt({ message: 'Escribe cuántos puestos.' }) @Min(1, { message: 'El mínimo es 1 puesto.' }) @Max(500, { message: 'El máximo es 500 puestos.' })
  umbral: number;
}
