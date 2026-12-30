import { IsString, IsNotEmpty, IsIn, IsOptional } from 'class-validator';
import { EsFechaReal } from '../../../common/utils/fecha-real';

export class UpdateEstadoDto {
  @IsString()
  @IsNotEmpty()
  @IsIn(['LISTO_PARA_CUSTODIAR', 'EN_CAMINO', 'LLEGO'])
  estado: string;

  /**
   * Cuándo salió (al pasar a EN_CAMINO) o llegó (al pasar a LLEGO) de verdad, porque no siempre se alcanza a marcar
   * a tiempo. Sin este dato se toma el momento de marcar.
   */
  @IsOptional()
  @EsFechaReal('en que salió o llegó')
  fecha?: string;
}
