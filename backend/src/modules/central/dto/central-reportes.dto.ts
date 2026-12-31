import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** Rango por fecha de entrada, en días de Ecuador. Sin fechas: los últimos 7 días. */
export class PeriodoDto {
  @IsOptional()
  @Matches(DIA, { message: 'La fecha «desde» no es válida.' })
  desde?: string;
  @IsOptional()
  @Matches(DIA, { message: 'La fecha «hasta» no es válida.' })
  hasta?: string;
}

export class HistoricoDto extends PeriodoDto {
  /** Número o nombre de la cuenta. */
  @IsOptional()
  @IsString()
  @MaxLength(80, { message: 'El texto de la cuenta es demasiado largo.' })
  texto?: string;
}
