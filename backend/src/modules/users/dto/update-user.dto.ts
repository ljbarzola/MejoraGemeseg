import {
  IsEmail,
  IsOptional,
  IsString,
  IsEnum,
  IsInt,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { UserRole } from '@prisma/client';
import {
  TELEFONO_USUARIO_MENSAJE,
  TELEFONO_USUARIO_REGEX,
} from '../phone.const';

export class UpdateUserDto {
  @IsString({ message: 'Escribe el nombre completo' })
  @IsOptional()
  fullName?: string;

  @IsEmail({}, { message: 'Escribe un correo válido, por ejemplo nombre@empresa.com' })
  @IsOptional()
  email?: string;

  @IsString({ message: 'Escribe la contraseña' })
  @MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres' })
  @IsOptional()
  password?: string;

  @IsEnum(UserRole, { message: 'Elige un rol válido' })
  @IsOptional()
  role?: UserRole;

  @IsString()
  @IsOptional()
  documentNumber?: string;

  @IsString()
  @IsOptional()
  position?: string;

  // null o vacío = sin teléfono.
  @IsString()
  @IsOptional()
  @MaxLength(25)
  @Matches(TELEFONO_USUARIO_REGEX, { message: TELEFONO_USUARIO_MENSAJE })
  phone?: string | null;

  @IsInt()
  @IsOptional()
  departmentId?: number | null;

  @IsInt()
  @IsOptional()
  roleId?: number | null;

  @IsInt()
  @IsOptional()
  locationId?: number | null;

  @IsOptional()
  isActive?: boolean;
}
