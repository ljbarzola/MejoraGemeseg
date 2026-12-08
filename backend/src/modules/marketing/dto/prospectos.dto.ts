import { ArrayMaxSize, IsArray, IsEmail, IsInt, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

/** Perfil de cliente ideal. Todo opcional: se guarda lo que la persona haya llenado. */
export class IcpDto {
  @IsOptional() @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) @MaxLength(80, { each: true })
  industrias?: string[];

  @IsOptional() @IsArray() @ArrayMaxSize(3) @IsString({ each: true }) @MaxLength(20, { each: true })
  sectores?: string[];

  @IsOptional() @IsArray() @ArrayMaxSize(5) @IsString({ each: true }) @MaxLength(20, { each: true })
  tamanios?: string[];

  @IsOptional() @IsArray() @ArrayMaxSize(15) @IsString({ each: true }) @MaxLength(80, { each: true })
  zonas?: string[];

  @IsOptional() @IsArray() @ArrayMaxSize(8) @IsString({ each: true }) @MaxLength(80, { each: true })
  cargos?: string[];

  @IsOptional() @IsString() @MaxLength(1500)
  dolores?: string;

  @IsOptional() @IsString() @MaxLength(1500)
  senales?: string;

  @IsOptional() @IsString() @MaxLength(800)
  excluir?: string;
}

/** Prospecto escrito a mano (por ejemplo, una empresa que el equipo encontró en una feria o en un gremio). */
export class ProspectoManualDto {
  @IsString() @MinLength(2, { message: 'Escribe el nombre de la empresa o persona' }) @MaxLength(150)
  empresa!: string;

  @IsOptional() @IsString() @MaxLength(150)
  contacto?: string;

  @IsOptional() @IsString() @MaxLength(80)
  cargo?: string;

  @IsOptional() @IsEmail({}, { message: 'El correo no tiene un formato válido' }) @MaxLength(150)
  email?: string;

  @IsOptional() @IsString() @MaxLength(40)
  telefono?: string;

  @IsOptional() @IsString() @MaxLength(80)
  ciudad?: string;

  @IsOptional() @IsString() @MaxLength(120)
  segmento?: string;

  @IsOptional() @IsString() @MaxLength(500)
  nota?: string;
}

export class AprobarProspectosDto {
  @IsArray() @ArrayMaxSize(100, { message: 'Pasa como máximo 100 prospectos a la vez' }) @IsInt({ each: true })
  ids!: number[];
}
