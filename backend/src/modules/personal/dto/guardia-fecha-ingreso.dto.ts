import { IsOptional, IsString, Matches } from 'class-validator';

/** Corregir SOLO la fecha de ingreso de un guardia. `null` (o ausente) la borra. */
export class GuardiaFechaIngresoDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha de ingreso debe venir como AAAA-MM-DD.',
  })
  fechaIngreso?: string | null;
}
