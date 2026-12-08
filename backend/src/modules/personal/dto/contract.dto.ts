import {
  IsString,
  IsOptional,
  IsNumber,
  IsArray,
  IsBoolean,
  IsNotEmpty,
  IsIn,
  IsObject,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { TIPOS_DATO_CONTRATO, type TipoDatoContrato } from '../utils/dato-contrato-tipo.util';

export class CreateContractTemplateDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsNotEmpty()
  type: string;

  @IsString()
  @IsOptional()
  driveUrl?: string;

  // Ciudad donde se firma el documento (variable CIUDAD_FIRMA). Vacío = sin ciudad.
  @IsString()
  @IsOptional()
  @MaxLength(100)
  ciudadFirma?: string;

  // Valor de los datos propios del contrato en esta plantilla: { [key]: texto }. El servicio se queda solo
  // con las keys de datos propios que la empresa tiene definidos y recorta los valores (máx. 500).
  @IsOptional()
  @IsObject()
  datosContrato?: Record<string, string>;
}

export class UpdateContractTemplateDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  type?: string;

  @IsString()
  @IsOptional()
  driveUrl?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  ciudadFirma?: string;

  // Si no llega no se toca; si llega reemplaza TODOS los valores de la plantilla.
  @IsOptional()
  @IsObject()
  datosContrato?: Record<string, string>;
}

export class CreateContractDataDto {
  @IsString({ message: 'Escribe el nombre del dato.' })
  @IsNotEmpty({ message: 'Escribe el nombre del dato.' })
  @MaxLength(100, { message: 'El nombre del dato admite hasta 100 caracteres.' })
  label: string;

  // El largo según el tipo lo revisa el servicio (el texto largo admite más).
  @IsOptional()
  @IsString()
  @MaxLength(3000, { message: 'El valor habitual admite hasta 3000 caracteres.' })
  valorHabitual?: string;

  @IsOptional()
  @IsIn(TIPOS_DATO_CONTRATO, { message: 'Elige un tipo de dato de la lista.' })
  tipo?: TipoDatoContrato;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  opciones?: string[];
}

export class UpdateContractDataDto {
  @IsOptional()
  @IsString()
  @MaxLength(3000, { message: 'El valor habitual admite hasta 3000 caracteres.' })
  valorHabitual?: string;

  @IsOptional()
  @IsIn(TIPOS_DATO_CONTRATO, { message: 'Elige un tipo de dato de la lista.' })
  tipo?: TipoDatoContrato;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  opciones?: string[];

  @IsOptional()
  @IsString({ message: 'Escribe el nombre del dato.' })
  @IsNotEmpty({ message: 'Escribe el nombre del dato.' })
  @MaxLength(100, { message: 'El nombre del dato admite hasta 100 caracteres.' })
  label?: string;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}

export class ContractFieldDto {
  @IsString()
  @Matches(/^[A-Za-zÀ-ÿ_][A-Za-zÀ-ÿ0-9_ .()/-]*$/, {
    message:
      'variableName debe ser el nombre detectado en el documento (letras, números, espacios, acentos, puntos, paréntesis, "/" o "-")',
  })
  variableName: string;

  @IsString()
  @IsNotEmpty()
  label: string;

  @IsBoolean()
  @IsOptional()
  isRequired?: boolean;

  @IsString()
  @IsOptional()
  systemField?: string;

  @IsNumber()
  @IsOptional()
  order?: number;
}

export class SaveContractFieldsDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ContractFieldDto)
  fields: ContractFieldDto[];
}

export class UpdateContractDto {
  @IsString()
  @IsOptional()
  generatedUrl?: string;

  @IsString()
  @IsOptional()
  status?: string;
}

export class GenerateContractDto {
  @IsNumber()
  templateId: number;

  // Opcional: en modo manual el documento se genera para alguien que no está
  // en el padrón de guardias (un cliente, un tercero, un guardia todavía sin
  // ficha), así que no hay cédula que seleccionar. El nombre sí es
  // obligatorio siempre — es a nombre de quién sale el documento.
  @IsOptional()
  @IsString()
  cedula?: string;

  @IsString()
  @IsNotEmpty()
  nombreGuardia: string;

  @IsOptional()
  fieldValues?: Record<string, string>;

  // Solo cuando se eligió un guardia del padrón. "general" es la carpeta fija
  // de Documentación; "guardia" es la carpeta de Drive de esa persona.
  // En "Llenar a mano" no se pregunta: siempre queda en la carpeta general.
  @IsOptional()
  @IsIn(['general', 'guardia'])
  guardarEn?: 'general' | 'guardia';
}
