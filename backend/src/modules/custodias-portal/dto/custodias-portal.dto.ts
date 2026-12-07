import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

/** Entrar al portal. `empresa` (slug) es opcional: solo desempata si el mismo correo existe en dos empresas. */
export class IngresarPortalDto {
  @IsString()
  @IsNotEmpty({ message: 'Escribe tu correo.' })
  @MaxLength(254)
  email: string;

  @IsString()
  @IsNotEmpty({ message: 'Escribe tu contraseña.' })
  @MaxLength(200)
  password: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  empresa?: string;
}

/** El token del enlace del correo (invitación o restablecer). */
export class EnlacePortalDto {
  @IsString()
  @IsNotEmpty({ message: 'Falta el enlace.' })
  @MaxLength(200)
  token: string;
}

export class DefinirContrasenaPortalDto extends EnlacePortalDto {
  @IsString()
  @IsNotEmpty({ message: 'Escribe la contraseña.' })
  @MaxLength(200)
  password: string;
}

export class OlvidePortalDto {
  @IsString()
  @IsNotEmpty({ message: 'Escribe tu correo.' })
  @MaxLength(254)
  email: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  empresa?: string;
}

/** La oficina da acceso al portal a una persona de un cliente. */
export class CrearAccesoPortalDto {
  @IsString()
  @IsNotEmpty({ message: 'Escribe el nombre de la persona.' })
  @MaxLength(120)
  nombre: string;

  @IsString()
  @IsNotEmpty({ message: 'Escribe el correo.' })
  @MaxLength(254)
  email: string;
}
