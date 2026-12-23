import { Type } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';

// Los textos se revisan a fondo en el servicio (con mensajes en español); aquí solo se declara cada campo para que
// el ValidationPipe (whitelist + forbidNonWhitelisted) rechace cualquier otro: Custodias NO puede cambiar el nombre,
// el RUC ni nada comercial del cliente, solo sus datos de contacto.

/** Agregar a la lista: un cliente que ya existe en el Directorio (`salesClientId`) o uno nuevo «solo datos». */
export class AgregarClienteCustodiasDto {
  @IsOptional()
  @IsInt()
  salesClientId?: number;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  nombre?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  ruc?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  telefono?: string;

  @IsOptional()
  @IsString()
  @MaxLength(254)
  correo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  direccion?: string;
}

export class ValorContactoDto {
  @IsString()
  @MaxLength(30)
  label: string;

  @IsString()
  @MaxLength(254)
  value: string;
}

/** Una persona de contacto del cliente: con `id` se edita, sin `id` se agrega. */
export class ContactoCustodiasDto {
  @IsOptional()
  @IsInt()
  id?: number;

  @IsString()
  @MaxLength(150)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  role?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ValorContactoDto)
  phones?: ValorContactoDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ValorContactoDto)
  emails?: ValorContactoDto[];
}

/** Editar datos de contacto (teléfono, correo, dirección y personas de contacto) y corregir el RUC o la cédula. */
export class EditarContactoClienteDto {
  @IsOptional()
  @IsString()
  @MaxLength(20)
  ruc?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  telefono?: string;

  @IsOptional()
  @IsString()
  @MaxLength(254)
  correo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  direccion?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ContactoCustodiasDto)
  contactos?: ContactoCustodiasDto[];
}
