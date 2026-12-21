import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { IdentificacionEcuatoriana } from '../../common/identificacion.util';

export class UpdateClientDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsOptional()
  @IsNotEmpty({ message: 'El nombre no puede quedar vacío' })
  @MaxLength(150, { message: 'El nombre admite como máximo 150 caracteres' })
  name?: string;

  @IsString()
  @IsOptional()
  country?: string;

  @IsString()
  @IsOptional()
  contact?: string;

  // Opcional: vacío o null se acepta (la pantalla manda texto vacío cuando no hay correo).
  @ValidateIf((o: { email?: string | null }) => !!o.email)
  @IsEmail({}, { message: 'El correo no es válido' })
  email?: string | null;

  @IsString()
  @IsOptional()
  phone?: string;

  /** Tipo de identificación del cliente (RUC o cédula). Vacío o `null` la borra al editar. */
  @IsOptional()
  @IsIn(['RUC', 'CEDULA', 'PASAPORTE', 'OTRO'], {
    message: 'El tipo de identificación no es válido',
  })
  idType?: 'RUC' | 'CEDULA' | 'PASAPORTE' | 'OTRO' | null;

  /** RUC, cédula o pasaporte: letras, números y guion, sin espacios. */
  @IsOptional()
  @IsString()
  @MaxLength(20, { message: 'La identificación admite como máximo 20 caracteres' })
  @Matches(/^[A-Za-z0-9-]*$/, {
    message: 'La identificación solo admite letras, números y guion',
  })
  @IdentificacionEcuatoriana({ conPais: true })
  idNumber?: string | null;
}
