import {
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** Fecha de calendario `AAAA-MM-DD` (sin hora: la renovación es un día, no un instante). */
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
/** De 1 a 120 caracteres (un solo mensaje, aunque falte o sea demasiado largo). */
const NOMBRE = /^[\s\S]{1,120}$/;

export class CreateLicenciaDto {
  @Matches(NOMBRE, { message: 'El nombre es obligatorio y admite hasta 120 caracteres.' })
  nombre: string;

  /** A qué empresa o sucursal pertenece (Matriz, Sucursal…). */
  @IsOptional()
  @IsString()
  @MaxLength(120, { message: 'La empresa admite hasta 120 caracteres.' })
  empresa?: string;

  @Matches(FECHA, { message: 'La fecha de renovación debe tener el formato AAAA-MM-DD.' })
  renovacion: string;

  /** Cuántos días antes de la renovación se avisa (por defecto 30). */
  @IsOptional()
  @IsInt({ message: 'Los días de aviso deben ser un número entero.' })
  @Min(0, { message: 'Los días de aviso van de 0 a 365.' })
  @Max(365, { message: 'Los días de aviso van de 0 a 365.' })
  avisoDias?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'Las notas admiten hasta 500 caracteres.' })
  notas?: string;
}

export class UpdateLicenciaDto {
  @IsOptional()
  @Matches(NOMBRE, { message: 'El nombre es obligatorio y admite hasta 120 caracteres.' })
  nombre?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120, { message: 'La empresa admite hasta 120 caracteres.' })
  empresa?: string;

  @IsOptional()
  @Matches(FECHA, { message: 'La fecha de renovación debe tener el formato AAAA-MM-DD.' })
  renovacion?: string;

  @IsOptional()
  @IsInt({ message: 'Los días de aviso deben ser un número entero.' })
  @Min(0, { message: 'Los días de aviso van de 0 a 365.' })
  @Max(365, { message: 'Los días de aviso van de 0 a 365.' })
  avisoDias?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500, { message: 'Las notas admiten hasta 500 caracteres.' })
  notas?: string;
}
