import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ALCANCES } from '../documentos.util';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MSG_FECHA = 'La fecha debe tener el formato AAAA-MM-DD.';

// Llega como formulario (multipart): todo es texto. Un texto vacío significa «sin dato» y se guarda como null.
const texto = ({ value }: { value: unknown }) => {
  const t = typeof value === 'string' ? value.trim() : value;
  return t === '' ? null : t;
};
const entero = ({ value }: { value: unknown }) => (value === '' || value === null || value === undefined ? null : Number(value));

class DatosDocumentoDto {
  @IsOptional() @Transform(texto) @IsString() @MaxLength(160)
  nombre?: string | null;

  @IsOptional() @Transform(texto) @IsIn([...ALCANCES], { message: 'Elige a qué aplica el documento.' })
  alcance?: string | null;

  @IsOptional() @Transform(texto) @IsString() @MaxLength(60)
  provincia?: string | null;

  @IsOptional() @Transform(entero) @IsInt() @Min(1)
  entidadId?: number | null;

  @IsOptional() @Transform(entero) @IsInt() @Min(1)
  armaId?: number | null;

  @IsOptional() @Transform(texto) @IsString() @MaxLength(80)
  numero?: string | null;

  @IsOptional() @Transform(texto) @IsString() @MaxLength(160)
  emisor?: string | null;

  @IsOptional() @Transform(texto) @Matches(FECHA, { message: MSG_FECHA })
  emitidoEl?: string | null;

  @IsOptional() @Transform(texto) @Matches(FECHA, { message: MSG_FECHA })
  venceEl?: string | null;

  /** «Renovar desde» propio (2026-12-18). Vacío: se calcula con los días del tipo. */
  @IsOptional() @Transform(texto) @Matches(FECHA, { message: MSG_FECHA })
  renovarDesde?: string | null;

  /** «Repetir»: cada cuántos meses se le pide la renovación al responsable (al llegar «Renovar desde»). Vacío = no se repite. */
  @IsOptional() @Transform(entero) @IsInt() @Min(1) @Max(36)
  repetirCadaMeses?: number | null;

  @IsOptional() @Transform(entero) @IsInt() @Min(1)
  responsableId?: number | null;

  @IsOptional() @Transform(texto) @IsString() @MaxLength(2000)
  notas?: string | null;

  /** Enlace al documento (Drive u otro sitio), cuando no hay archivo. */
  @IsOptional() @Transform(texto) @Matches(/^https?:\/\/\S+$/i, { message: 'El enlace debe empezar con http:// o https://.' }) @MaxLength(2000)
  enlace?: string | null;
}

export class CrearDocumentoDto extends DatosDocumentoDto {
  @Transform(entero) @IsInt({ message: 'Elige el tipo de documento.' }) @Min(1)
  tipoId: number;
}

/**
 * «Editar» (2026-12-18, pedido de Leidy) puede corregir también el tipo y a qué aplica: si vienen, se cambian; si no, se
 * conservan. Los archivos ya subidos se quedan en su carpeta de Drive; los avisos del tipo nuevo empiezan de cero.
 */
export class ActualizarDocumentoDto extends DatosDocumentoDto {
  @IsOptional() @Transform(entero) @IsInt({ message: 'Elige el tipo de documento.' }) @Min(1)
  tipoId?: number | null;
}

export class TipoDocumentoDto {
  @IsString() @IsNotEmpty({ message: 'Escribe el nombre del tipo de documento.' }) @MaxLength(120)
  nombre: string;

  @IsIn([...ALCANCES], { message: 'Elige a qué aplica por defecto.' })
  alcance: string;

  @IsBoolean()
  vence: boolean;

  @IsOptional() @IsInt() @Min(1) @Max(600)
  vigenciaMeses?: number | null;

  @IsInt() @Min(1) @Max(730)
  diasRenovar: number;

  @IsArray() @ArrayMaxSize(8) @IsInt({ each: true }) @Min(1, { each: true }) @Max(730, { each: true })
  diasAviso: number[];

  @IsBoolean()
  exigeArchivo: boolean;

  @IsOptional() @Transform(texto) @Matches(/^https?:\/\/\S+$/i, { message: 'El enlace de verificación debe empezar con http:// o https://.' }) @MaxLength(500)
  enlaceVerificar?: string | null;

  @IsOptional() @Transform(texto) @IsString() @MaxLength(400)
  descripcion?: string | null;

  @IsOptional() @IsBoolean()
  activo?: boolean;

  /** Tipos generales: si no está cargado, sale en «Faltan». */
  @IsOptional() @IsBoolean()
  esencial?: boolean;

  /** Tipos de provincia: se exige desde esta cantidad de puestos (null = siempre). */
  @IsOptional() @IsInt({ message: 'Los puestos deben ser un número entero.' }) @Min(1) @Max(500)
  desdePuestos?: number | null;

  /** Tipos de provincia: si este está vigente, el otro tipo no cuenta como faltante (null = ninguno). */
  @IsOptional() @IsInt({ message: 'Elige un tipo válido en «También cubre a».' }) @Min(1)
  cubreATipoId?: number | null;
}

/** Lo que se movió al eliminar un tipo, para «Deshacer». */
export class MovidoTipoDto {
  @IsOptional() @IsArray() @ArrayMaxSize(5000) @IsInt({ each: true })
  documentos?: number[];
  @IsOptional() @IsArray() @ArrayMaxSize(5000) @IsInt({ each: true })
  pedidos?: number[];
  @IsOptional() @IsArray() @ArrayMaxSize(5000) @IsInt({ each: true })
  reglas?: number[];
  @IsOptional() @IsArray() @ArrayMaxSize(5000) @IsInt({ each: true })
  sinTitulo?: number[];
}

export class RestaurarDocumentoDto {
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsInt({ each: true })
  reglas?: number[];
}
