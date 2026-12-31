import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

export const MODELOS_PRUEBA = [
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
  'qwen3-vl:2b',
] as const;
export type ModeloPrueba = (typeof MODELOS_PRUEBA)[number];

export class AnalizarFotosDto {
  @IsIn(MODELOS_PRUEBA)
  modelo: ModeloPrueba;

  /** JPEG en base64, sin el prefijo «data:». */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(4)
  @IsString({ each: true })
  @MaxLength(400_000, { each: true })
  @Matches(/^[A-Za-z0-9+/]+=*$/, { each: true })
  fotos: string[];

  @IsOptional()
  @IsString()
  @MaxLength(300)
  pregunta?: string;

  /** Solo modelo local: deja que escriba un borrador corto antes de contestar. */
  @IsOptional()
  @IsBoolean()
  pensar?: boolean;

  /** De dónde salieron las fotos (nombre del archivo o «Cámara»): solo para el historial local. */
  @IsOptional()
  @IsString()
  @MaxLength(150)
  origen?: string;
}
