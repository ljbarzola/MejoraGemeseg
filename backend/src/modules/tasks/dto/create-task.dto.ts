import {
  IsString,
  IsOptional,
  IsEnum,
  IsNumber,
  IsDateString,
  IsArray,
  IsInt,
  Min,
  Max,
} from 'class-validator';

export class CreateTaskDto {
  @IsString()
  title: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsEnum(['LOW', 'MEDIUM', 'HIGH', 'URGENT'])
  priority?: string;

  /** Complejidad de 1 (simple) a 5 (muy compleja); nulo = sin definir. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  complexity?: number;

  @IsOptional()
  @IsDateString()
  startDate?: string;

  @IsOptional()
  @IsDateString()
  endDate?: string;

  @IsOptional()
  @IsNumber()
  estimatedHours?: number;

  @IsOptional()
  @IsArray()
  @IsNumber({}, { each: true })
  /** Responsables: quienes deben hacer la tarea (uno o varios). */
  assigneeIds?: number[];

  /** En copia: solo están al tanto (avisos y comentarios). */
  @IsOptional()
  @IsArray()
  @IsNumber({}, { each: true })
  ccIds?: number[];

  @IsOptional()
  // «CANCELLED» se retiró: ya no se ofrece ni se acepta. Sigue en el enum de la base solo para las tareas viejas.
  @IsEnum(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'])
  status?: string;

  /** Días respecto a la fecha fin en que se avisa a los asignados (0 = el mismo día; positivo = antes; negativo = avisar una vez, esos días después, si sigue sin terminar). */
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Min(-365, { each: true })
  @Max(365, { each: true })
  reminderDays?: number[];
}
