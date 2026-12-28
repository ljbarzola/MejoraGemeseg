import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { JORNADAS } from '../supervision.util';

export class CrearCronogramaDto {
  @IsInt()
  contratoId: number;

  @IsDateString()
  fechaInicio: string;

  @IsDateString()
  fechaFin: string;
}

export class EditarPuntoDto {
  /** null = quitar la persona del sistema (queda solo el nombre escrito). */
  @IsOptional()
  @IsInt()
  supervisorUserId?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  supervisorNombre?: string;

  /** Persona del padrón (cargo Supervisor) que supervisa el punto; null = quitarla. */
  @IsOptional()
  @IsInt()
  supervisorGuardiaId?: number | null;

  @IsOptional()
  @IsIn(JORNADAS as unknown as string[])
  jornada?: string;
}

export class ReemplazarDiasDto {
  @IsArray()
  @ArrayMaxSize(70)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { each: true, message: 'Cada día debe ser AAAA-MM-DD.' })
  fechas: string[];
}

export class RegistrarVisitaDto {
  @Type(() => Number)
  @IsInt()
  puestoId: number;

  /** AAAA-MM-DD; sin valor = hoy. */
  @IsOptional()
  @IsDateString()
  fecha?: string;

  @IsOptional()
  @IsString()
  hora?: string;

  @IsIn(['SI', 'NO', 'NO_APLICA'])
  guardiaPresente: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  observacion?: string;

  /** Ubicación del celular en el momento de tocar «Registrar visita» (llega como texto en el formulario con foto). */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  lat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  lng?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  precisionM?: number;
}

export class PerfilSupervisorDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  provincia?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  ciudad?: string | null;

  /** Usuario de la app de esta persona; null = desenlazar. */
  @IsOptional()
  @IsInt()
  userId?: number | null;
}

export class AsignarPuestosDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsInt({ each: true })
  puestoIds: number[];
}

export class SupervisoresPuestoDto {
  @IsArray()
  @ArrayMaxSize(2, { message: 'Un puesto puede tener hasta dos supervisores.' })
  @IsInt({ each: true })
  guardiaIds: number[];

  /** De lo escrito en el Excel sin enlazar, lo que se conserva. */
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  sinEnlazar: string[];
}

export class UbicacionPuestoDto {
  @IsNumber()
  lat: number;

  @IsNumber()
  lng: number;
}

export class ConfigSupervisionDto {
  @IsOptional()
  @IsInt()
  radioM?: number;

  @IsOptional()
  @IsInt()
  diasSinVisita?: number;

  @IsOptional()
  @IsBoolean()
  avisosActivos?: boolean;
}

export class SalidaRecorridoDto {
  @Type(() => Number)
  @IsInt()
  km: number;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  vehiculo?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  lat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  lng?: number;
}

export class LlegadaRecorridoDto {
  @Type(() => Number)
  @IsInt()
  km: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  lat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  lng?: number;
}

export class UsoIndebidoDto {
  @IsBoolean()
  usoIndebido: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  nota?: string;
}

export class ListarVisitasQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  puestoId?: number;

  @IsOptional()
  @IsDateString()
  desde?: string;

  @IsOptional()
  @IsDateString()
  hasta?: string;
}
