import { IsString, IsOptional, Matches, MaxLength } from 'class-validator';

export class UpdateCompanyDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  slug?: string;

  @IsOptional()
  @IsString()
  logoUrl?: string;

  @IsOptional()
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/, {
    message: 'primaryColor debe ser un color hex válido',
  })
  primaryColor?: string;

  @IsOptional()
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/, {
    message: 'secondaryColor debe ser un color hex válido',
  })
  secondaryColor?: string;

  @IsOptional()
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/, {
    message: 'accentColor debe ser un color hex válido',
  })
  accentColor?: string;

  @IsOptional()
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/, {
    message: 'bgColor debe ser un color hex válido',
  })
  bgColor?: string;

  @IsOptional()
  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/, {
    message: 'textColor debe ser un color hex válido',
  })
  textColor?: string;

  @IsOptional()
  @IsString()
  domain?: string;

  // RUC de la empresa (13 dígitos). Vacío = borrarlo. El formato lo valida CompaniesService.update
  // con un mensaje en español.
  @IsOptional()
  @IsString()
  @MaxLength(30)
  ruc?: string;

  // Representante legal: sale en los documentos de RRHH (variable EMPRESA_REPRESENTANTE).
  @IsOptional()
  @IsString()
  @MaxLength(150)
  representanteLegal?: string;
}
