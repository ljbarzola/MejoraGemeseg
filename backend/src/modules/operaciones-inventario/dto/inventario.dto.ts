import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  Max,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import {
  CATEGORIAS_ARMA,
  ESTADOS_ARMA,
  MAX_PIEZAS_MANTENIMIENTO,
  RESULTADOS_MANTENIMIENTO,
  TIPOS_ARTICULO,
  TIPOS_MANTENIMIENTO,
  TIPOS_MOVIMIENTO,
  TRABAJOS_MANTENIMIENTO,
} from '../inventario.util';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MSG_FECHA = 'La fecha debe tener el formato AAAA-MM-DD.';
const CLASES_ARMA = ['PISTOLA', 'REVOLVER', 'ESCOPETA', 'OTRA'] as const;

const texto = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CrearArticuloDto {
  @IsIn(TIPOS_ARTICULO as unknown as string[], { message: 'Elige si es uniforme, implemento o munición.' })
  tipo: string;

  @Transform(texto)
  @IsString()
  @MaxLength(120)
  nombre: string;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  variante?: string;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(30)
  unidad?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  stockMinimo?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  stockMaximo?: number | null;
}

export class ActualizarArticuloDto {
  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(120)
  nombre?: string;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  variante?: string;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(30)
  unidad?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  stockMinimo?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  stockMaximo?: number | null;

  @IsOptional()
  activo?: boolean;
}

export class CrearMovimientoDto {
  @Type(() => Number)
  @IsInt()
  articuloId: number;

  @IsIn(TIPOS_MOVIMIENTO as unknown as string[])
  tipo: string;

  /** Positiva en todos los tipos menos AJUSTE, que puede ser negativa (corrige un conteo). */
  @Type(() => Number)
  @IsInt()
  @Min(-1_000_000)
  @Max(1_000_000)
  cantidad: number;

  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  fecha?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  puestoId?: number | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  guardiaCedula?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(160)
  guardiaNombre?: string | null;

  @IsOptional()
  @IsIn(['NUEVO', 'USADO', 'DANADO'])
  estadoDevuelto?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(300)
  motivo?: string | null;

  /** Número de factura, acta de entrega o guía que respalda el movimiento. */
  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(80)
  documento?: string | null;
}

export class ListarMovimientosQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  articuloId?: number;

  @IsOptional()
  @IsIn(TIPOS_MOVIMIENTO as unknown as string[])
  tipo?: string;

  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  desde?: string;

  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  hasta?: string;
}

export class TenenciasQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  articuloId?: number;
}

export class CrearArmaDto {
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  serie: string;

  @IsOptional()
  @IsIn(CLASES_ARMA as unknown as string[])
  clase?: string;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  marca?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  modelo?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(40)
  calibre?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  permisoNumero?: string | null;

  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  permisoVence?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(300)
  notas?: string | null;

  @IsOptional()
  @IsIn(CATEGORIAS_ARMA as unknown as string[])
  categoria?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  municiones?: number | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  ciudad?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  uso?: string | null;
}

export class ActualizarArmaDto {
  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  serie?: string;

  @IsOptional()
  @IsIn(CLASES_ARMA as unknown as string[])
  clase?: string;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  marca?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  modelo?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(40)
  calibre?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  permisoNumero?: string | null;

  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  permisoVence?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(300)
  notas?: string | null;

  @IsOptional()
  @IsIn(CATEGORIAS_ARMA as unknown as string[])
  categoria?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  municiones?: number | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  ciudad?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  uso?: string | null;
}

export class AsignarArmaDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  puestoId?: number | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  guardiaCedula?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(160)
  guardiaNombre?: string | null;
}

export class MotivoArmaDto {
  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(300)
  motivo?: string;
}

export class ListarArmasQueryDto {
  @IsOptional()
  @IsIn(ESTADOS_ARMA as unknown as string[])
  estado?: string;
}

/** Qué se le hizo al arma en un mantenimiento (todo opcional en el DTO; el servicio exige lo obligatorio). */
class DetalleMantenimientoDto {
  @IsOptional()
  @IsIn(TIPOS_MANTENIMIENTO as unknown as string[], { message: 'Elige el tipo de mantenimiento.' })
  tipo?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(TRABAJOS_MANTENIMIENTO.length)
  @IsIn(TRABAJOS_MANTENIMIENTO as unknown as string[], { each: true, message: 'Uno de los trabajos elegidos no es válido.' })
  trabajos?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_PIEZAS_MANTENIMIENTO, { message: `Máximo ${MAX_PIEZAS_MANTENIMIENTO} piezas.` })
  @Transform(({ value }) => (Array.isArray(value) ? value.map((v) => (typeof v === 'string' ? v.trim() : v)) : value))
  @IsString({ each: true })
  @MaxLength(80, { each: true, message: 'Cada pieza: máximo 80 caracteres.' })
  piezas?: string[];

  @IsOptional()
  @IsIn(RESULTADOS_MANTENIMIENTO as unknown as string[], { message: 'Elige el resultado del mantenimiento.' })
  resultado?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'El costo debe ser un número con hasta 2 decimales.' })
  @Min(0, { message: 'El costo no puede ser negativo.' })
  @Max(1_000_000, { message: 'El costo es demasiado alto.' })
  costo?: number | null;
}

export class MantenimientoArmaDto extends DetalleMantenimientoDto {
  @Matches(FECHA, { message: MSG_FECHA })
  fecha: string;

  // Obligatorio, pero se valida en el servicio para dar un solo mensaje claro si falta.
  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(150, { message: 'Quién lo hizo: máximo 150 caracteres.' })
  realizadoPor?: string;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(1000, { message: 'Las observaciones son demasiado largas.' })
  observaciones?: string;
}

/** Al reactivar un arma se puede indicar el mantenimiento que se le hizo (todo opcional). */
export class ReactivarArmaDto extends DetalleMantenimientoDto {
  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  fecha?: string;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(150)
  realizadoPor?: string;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(1000)
  observaciones?: string;
}

export class ConfigInventarioDto {
  @Type(() => Number)
  @IsInt({ message: 'Los meses deben ser un número entero.' })
  @Min(1, { message: 'El plazo mínimo es 1 mes.' })
  @Max(60, { message: 'El plazo máximo es 60 meses.' })
  mantenimientoMeses: number;
}
