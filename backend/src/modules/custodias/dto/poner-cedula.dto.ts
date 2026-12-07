import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * Poner la cédula o documento a una persona que aparece «Sin cédula» (2026-12-02). La clave interna de esas
 * personas (ID-…, SC-…) no sale del servidor, así que lo normal es identificarlas por el nombre.
 */
export class PonerCedulaPersonaDto {
  /** Clave interna actual, si se conoce (opcional: sin ella se busca a la persona por su nombre). */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  claveActual?: string;

  /** Nombre tal como sale en la lista («Apellidos Nombres»). */
  @IsString()
  @IsNotEmpty({ message: 'Falta el nombre de la persona.' })
  @MaxLength(120)
  nombre: string;

  /** Cédula o documento de identidad (5 a 20 caracteres, sin espacios). */
  @IsString()
  @IsNotEmpty({ message: 'Escribe la cédula o el documento.' })
  @MaxLength(40)
  cedula: string;
}
