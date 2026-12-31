import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

export class ZonaDto {
  @IsString()
  @IsNotEmpty({ message: 'Cada zona necesita su número' })
  @MaxLength(10)
  numero: string;
  @IsString()
  @IsNotEmpty({ message: 'Cada zona necesita un nombre' })
  @MaxLength(80)
  nombre: string;
}

export class ContactoDto {
  @IsString()
  @IsNotEmpty({ message: 'Cada contacto necesita un nombre' })
  @MaxLength(100)
  nombre: string;
  @IsString()
  @IsNotEmpty({ message: 'Cada contacto necesita un teléfono' })
  @MaxLength(30)
  telefono: string;
  @IsOptional() @IsString() @MaxLength(60) relacion?: string;
}

export class UsuarioPanelDto {
  @IsString()
  @IsNotEmpty({ message: 'Cada usuario del panel necesita su número' })
  @MaxLength(10)
  numero: string;
  @IsString()
  @IsNotEmpty({ message: 'Cada usuario del panel necesita un nombre' })
  @MaxLength(80)
  nombre: string;
}

export const TIPOS_EQUIPO = [
  'PANEL',
  'CAMARA',
  'SENSOR',
  'GPS',
  'BOTON',
  'OTRO',
] as const;
/** Solo http(s) y sin credenciales (ni `usuario:clave@` ni `?password=`): el enlace lo ven todos los operadores. */
export const ENLACE_CAMARA =
  /^(?!.*[?&#](?:user(?:name)?|usuario|pass(?:word)?|pwd|clave)=)https?:\/\/[^\s/?#@]+(?:[/?#]\S*)?$/i;

export class EquipoDto {
  @IsIn(TIPOS_EQUIPO, { message: 'Elige el tipo de cada equipo' })
  tipo: (typeof TIPOS_EQUIPO)[number];
  @IsOptional() @IsString() @MaxLength(80) marca?: string;
  @IsOptional() @IsString() @MaxLength(120) ubicacion?: string;
  @IsOptional() @IsString() @MaxLength(10) zona?: string;
  @IsOptional()
  @IsString()
  @MaxLength(500)
  @Matches(ENLACE_CAMARA, {
    message:
      'El enlace de la cámara debe empezar con http:// o https:// y no llevar usuario ni contraseña',
  })
  enlace?: string;
  @IsIn(['INSTALADO', 'RETIRADO']) estado: 'INSTALADO' | 'RETIRADO';
}

export class CuentaDto {
  @IsString()
  @IsNotEmpty({ message: 'Escribe el número de cuenta' })
  @MaxLength(20)
  numero: string;
  @IsString()
  @IsNotEmpty({ message: 'Escribe el nombre de la cuenta' })
  @MaxLength(120)
  nombre: string;
  @IsOptional() @IsString() @MaxLength(200) direccion?: string | null;
  @IsOptional() @IsNumber() @Min(-90) @Max(90) lat?: number | null;
  @IsOptional() @IsNumber() @Min(-180) @Max(180) lng?: number | null;
  @IsOptional() @IsString() @MaxLength(60) palabraClave?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) notas?: string | null;
  @IsIn(['ACTIVA', 'PRUEBA', 'BAJA']) estado: 'ACTIVA' | 'PRUEBA' | 'BAJA';
  @IsOptional()
  @Matches(HORA, { message: 'La hora de apertura no es válida' })
  horaApertura?: string | null;
  @IsOptional()
  @Matches(HORA, { message: 'La hora de cierre no es válida' })
  horaCierre?: string | null;
  @IsArray()
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  dias: number[];
  @IsInt() @Min(0) @Max(240) toleranciaMin: number;
  @IsOptional() @IsInt() @Min(1) @Max(720) pruebaCadaHoras?: number | null;
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ZonaDto)
  zonas: ZonaDto[];
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ContactoDto)
  contactos: ContactoDto[];
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => UsuarioPanelDto)
  usuariosPanel: UsuarioPanelDto[];
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => EquipoDto)
  equipos: EquipoDto[];
  @IsOptional() @IsInt() salesClientId?: number | null;
  /** Solo cuenta con estado PRUEBA. Con zona horaria, para que no dependa de la hora del servidor. */
  @IsOptional()
  @IsISO8601(
    { strict: true },
    { message: 'La fecha de fin de la prueba no es válida' },
  )
  @Matches(/(Z|[+-]\d{2}:\d{2})$/, {
    message: 'La fecha de fin de la prueba no es válida',
  })
  pruebaHasta?: string | null;
}

export class CodigoDto {
  @IsString()
  @IsNotEmpty({ message: 'Escribe el código' })
  @MaxLength(20)
  codigo: string;
  @IsString()
  @IsNotEmpty({ message: 'Escribe el nombre del código' })
  @MaxLength(80)
  nombre: string;
  @IsIn(['NORMAL', 'APERTURA', 'CIERRE', 'PRUEBA']) funcion:
    'NORMAL' | 'APERTURA' | 'CIERRE' | 'PRUEBA';
  @IsInt() @Min(1) @Max(4) prioridad: number;
  @IsBoolean() suena: boolean;
  @IsBoolean() requiereAtencion: boolean;
}

export class CatalogoDto {
  @IsIn(['RESOLUCION', 'CATEGORIA', 'RESULTADO_LLAMADA']) tipo:
    'RESOLUCION' | 'CATEGORIA' | 'RESULTADO_LLAMADA';
  @IsString()
  @IsNotEmpty({ message: 'Escribe el nombre' })
  @MaxLength(80)
  nombre: string;
  @IsBoolean() activo: boolean;
}

export class TiemposDto {
  @IsInt() @Min(1) @Max(1440) minutosDemorado: number;
  @IsInt() @Min(1) @Max(1440) minutosAvisoSupervisor: number;
  @IsArray() @ArrayMaxSize(50) @IsInt({ each: true }) supervisores: number[];
}

export class LlamadaDto {
  @IsString()
  @IsNotEmpty({ message: 'Indica a quién llamaste' })
  @MaxLength(100)
  contacto: string;
  @IsOptional() @IsString() @MaxLength(30) telefono?: string;
  @IsInt({ message: 'Elige el resultado de la llamada' }) resultadoId: number;
  @IsOptional() @IsString() @MaxLength(500) nota?: string;
}

export class MotivoDto {
  @IsOptional() @IsString() @MaxLength(300) motivo?: string;
}

export class CerrarDto {
  @IsInt({ message: 'Elige la resolución' }) resolucionId: number;
  @IsInt({ message: 'Elige la categorización' }) categoriaId: number;
  @IsOptional() @IsString() @MaxLength(1000) observacion?: string;
}

/** Corregir un evento cerrado: el motivo es obligatorio porque cambia lo que quedó registrado. */
export class RecategorizarDto {
  @IsInt({ message: 'Elige la resolución' }) resolucionId: number;
  @IsInt({ message: 'Elige la categorización' }) categoriaId: number;
  @IsString()
  @Matches(/\S/, { message: 'Escribe el motivo del cambio' })
  @MaxLength(300)
  motivo: string;
}

export class ComentarioDto {
  @IsString()
  @Matches(/\S/, { message: 'Escribe el comentario' })
  @MaxLength(1000)
  comentario: string;
}

/** Proceso múltiple: hasta 100 eventos por vez. */
export class VariosDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Marca al menos un evento' })
  @ArrayMaxSize(100, { message: 'Son demasiados: marca hasta 100 eventos' })
  @ArrayUnique()
  @IsInt({ each: true })
  ids: number[];
}

export class CerrarVariosDto extends CerrarDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Marca al menos un evento' })
  @ArrayMaxSize(100, { message: 'Son demasiados: marca hasta 100 eventos' })
  @ArrayUnique()
  @IsInt({ each: true })
  ids: number[];
}

export class SenalEjemploDto {
  @IsString()
  @IsNotEmpty({ message: 'Elige la cuenta' })
  @MaxLength(20)
  cuenta: string;
  @IsString()
  @IsNotEmpty({ message: 'Elige el código' })
  @MaxLength(20)
  codigo: string;
  @IsOptional() @IsString() @MaxLength(10) zona?: string;
}
