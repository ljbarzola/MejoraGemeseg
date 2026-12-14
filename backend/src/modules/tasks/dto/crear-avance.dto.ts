import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

/** Un avance nuevo: un comentario, un porcentaje (0-100) o las dos cosas. */
export class CrearAvanceDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  comment?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  progress?: number;
}
