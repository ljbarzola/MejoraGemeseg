import { IsEmail, IsOptional } from 'class-validator';

// Correo al que se manda el enlace para que el cliente complete su información.
// Si no viene, se usa el correo del documento.
export class EnviarEnlaceClienteDto {
  @IsOptional()
  @IsEmail({}, { message: 'Escribe un correo válido para el cliente.' })
  email?: string;
}
