import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MSG_FECHA = 'La fecha debe tener el formato AAAA-MM-DD.';

export class CreateSolicitudDto {
  @IsInt()
  @Min(2000)
  @Max(2100)
  anio: number;

  @IsInt()
  @Min(1)
  @Max(12)
  mes: number;

  /** Empieza con los documentos, fechas y personas de la última solicitud anterior. */
  @IsBoolean()
  @IsOptional()
  copiarMesAnterior?: boolean;
}

export class CreateEntregaDto {
  @IsString()
  @IsNotEmpty({ message: 'El nombre del documento es obligatorio.' })
  @MaxLength(200)
  nombre: string;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  descripcion?: string;

  @IsInt()
  @IsOptional()
  departmentId?: number;

  @Matches(FECHA, { message: MSG_FECHA })
  fechaLimite: string;

  @IsArray()
  @ArrayMaxSize(30)
  @IsInt({ each: true })
  responsableIds: number[];

  /** Tipo de documento (catálogo de «Documentos»): permite «Usar el vigente» y saber si exige archivo. */
  @IsInt()
  @IsOptional()
  tipoId?: number;

  /** «Adjuntar el vigente»: la versión vigente de un documento de la empresa que ya se entrega con el pedido. */
  @IsInt()
  @IsOptional()
  adjuntarVersionId?: number;
}

export class UpdateEntregaDto {
  @IsString()
  @IsNotEmpty({ message: 'El nombre del documento no puede quedar vacío.' })
  @MaxLength(200)
  @IsOptional()
  nombre?: string;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  descripcion?: string;

  /** null quita el área. */
  @IsInt()
  @IsOptional()
  departmentId?: number | null;

  @Matches(FECHA, { message: MSG_FECHA })
  @IsOptional()
  fechaLimite?: string;

  @IsArray()
  @ArrayMaxSize(30)
  @IsInt({ each: true })
  @IsOptional()
  responsableIds?: number[];
}

export class EntregarDto {
  /** NOTA = sin archivo: solo una nota (permitido cuando el tipo de documento no exige archivo). */
  @IsIn(['ARCHIVO', 'ENLACE', 'NOTA'])
  origen: 'ARCHIVO' | 'ENLACE' | 'NOTA';

  /** Obligatoria con ARCHIVO o ENLACE; no se usa con NOTA ni con «Usar el vigente». */
  @IsString()
  @IsOptional()
  @MaxLength(2000)
  url?: string;

  /** La nota de entrega (origen NOTA). */
  @IsString()
  @IsOptional()
  @MaxLength(2000)
  nota?: string;

  /** «Usar el vigente»: la versión vigente de un documento de la empresa (se copia a la carpeta del mes si hace falta). */
  @IsInt()
  @IsOptional()
  usarVersionId?: number;

  /**
   * Solo si ya había un archivo entregado antes (p. ej. uno rechazado): `true` borra
   * ese archivo de Drive al entregar el nuevo; `false` u omitido conserva ambos.
   */
  @IsOptional()
  @IsBoolean()
  reemplazarAnterior?: boolean;
}

export class RechazarEntregaDto {
  @IsString()
  @IsNotEmpty({ message: 'Escribe el motivo del rechazo.' })
  @MinLength(10, { message: 'El motivo del rechazo debe tener al menos 10 caracteres.' })
  @MaxLength(1000)
  motivo: string;
}

/** Al aprobar un pedido ligado a un documento («Renovar»): los datos nuevos del documento (el archivo ya viene en la entrega). */
export class AprobarEntregaDto {
  @IsString()
  @IsOptional()
  @MaxLength(80)
  numero?: string;

  @Matches(FECHA, { message: MSG_FECHA })
  @IsOptional()
  emitidoEl?: string;

  @Matches(FECHA, { message: MSG_FECHA })
  @IsOptional()
  venceEl?: string;
}

export class SaveCarpetaEntregasDto {
  @IsString()
  @IsNotEmpty({ message: 'Pega el enlace o el ID de la carpeta de Drive.' })
  @MaxLength(500)
  driveFolderId: string;
}

/** Pedido sin entidad registrada: general de la empresa (sin nombre) o de un proceso por participar (con nombre). */
export class CreateSolicitudSinRegistrarDto {
  @IsString()
  @IsOptional()
  @MaxLength(200)
  entidadNombre?: string;

  @IsInt()
  @Min(2000)
  @Max(2100)
  anio: number;

  @IsInt()
  @Min(1)
  @Max(12)
  mes: number;
}

/**
 * Pedir un documento (cualquier área). `entidadNombre` solo lo respeta el personal de Contratación Pública
 * (proceso por participar); para el resto el pedido es siempre general. El mes sale de la fecha límite.
 */
export class CreatePedidoDto {
  @IsString()
  @IsNotEmpty({ message: 'Escribe qué documento necesitas.' })
  @MaxLength(200)
  nombre: string;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  descripcion?: string;

  @IsInt()
  @IsOptional()
  departmentId?: number;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha límite no es válida.' })
  fechaLimite: string;

  @IsArray()
  @ArrayMaxSize(30)
  @IsInt({ each: true })
  responsableIds: number[];

  @IsString()
  @IsOptional()
  @MaxLength(200)
  entidadNombre?: string;

  /** Tipo de documento pedido (catálogo de «Documentos»). */
  @IsInt()
  @IsOptional()
  tipoId?: number;

  /** «Renovar»: el documento vivo que este pedido renueva (su tipo sale del documento). */
  @IsInt()
  @IsOptional()
  documentoId?: number;

  /** «Adjuntar el vigente»: ya se entrega con el pedido (no hace falta elegir a quién pedírselo). */
  @IsInt()
  @IsOptional()
  adjuntarVersionId?: number;
}

export class VincularSolicitudDto {
  @IsInt()
  entidadId: number;
}
