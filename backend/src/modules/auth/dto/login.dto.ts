import { IsEmail, IsNotEmpty, IsString } from 'class-validator';

export class LoginDto {
  @IsEmail({}, { message: 'Escribe un correo válido' })
  email: string;

  // Solo se exige que no esté vacía: el largo mínimo (8) rige al CREAR o CAMBIAR una clave, no al entrar. Hay
  // usuarios con claves antiguas más cortas que no deben quedar fuera (2026-12-22).
  @IsString({ message: 'Escribe tu contraseña' })
  @IsNotEmpty({ message: 'Escribe tu contraseña' })
  password: string;
}
