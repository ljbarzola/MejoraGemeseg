import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBase64,
  IsIn,
  IsString,
  MaxLength,
} from 'class-validator';

// Lo que manda el botón «Exportar» de cualquier tabla. Los límites (60 columnas,
// 20.000 filas, título de 80 letras) viven aquí, en un solo lugar, y valen para
// todas las rutas que dan formato (la común y la de Ventas).
export class ExportarTablaDto {
  @IsIn(['pdf', 'xlsx'])
  formato: 'pdf' | 'xlsx';

  @IsString()
  @MaxLength(80)
  titulo: string;

  // Columnas en el orden que eligió la persona.
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(60)
  columns: { key: string; label: string }[];

  // Filas ya filtradas y ordenadas en la pantalla, con los valores en texto.
  // No se valida la forma interna: las claves dependen de cada tabla.
  @IsArray()
  @ArrayMaxSize(20000)
  rows: Record<string, unknown>[];
}

/** Un Excel ya armado (en base64) para sacarle el PDF. */
export class LibroPdfDto {
  @IsString()
  @MaxLength(80)
  titulo: string;

  @IsBase64()
  archivo: string;
}
