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
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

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

  // ── «Nuevo» unificado (2026-12-18): a qué aplica y si se repite. Todo opcional: sin esto es un pedido general como antes.

  /** GENERAL | PROVINCIA | ENTIDAD | ARMA. */
  @IsString()
  @IsOptional()
  @MaxLength(20)
  alcance?: string;

  @IsString()
  @IsOptional()
  @MaxLength(80)
  provincia?: string;

  /** Entidad registrada (solo personal de Contratación Pública): el pedido va en la solicitud del mes de esa entidad. */
  @IsInt()
  @IsOptional()
  entidadId?: number;

  @IsInt()
  @IsOptional()
  armaId?: number;

  /** Repetir cada N meses (1, 3, 12 o lo que elija la persona). Vacío = no se repite. */
  @IsInt()
  @IsOptional()
  @Min(1)
  @Max(36)
  repetirCadaMeses?: number;

  /** Día del mes en que se crea solo el pedido de cada período (1 a 28). */
  @IsInt()
  @IsOptional()
  @Min(1)
  @Max(28)
  repetirDia?: number;

  /** «Guardar como borrador» (2026-12-21, Leidy): no se envía ni avisa; solo para una entidad registrada. Se envía luego con «Enviar». */
  @IsBoolean()
  @IsOptional()
  borrador?: boolean;

  /** «+ Agregar otro documento»: más documentos en el mismo pedido (misma entidad, mes y a qué aplica; cada uno con sus responsables). */
  @IsArray()
  @IsOptional()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => PedidoOtroDocumentoDto)
  otros?: PedidoOtroDocumentoDto[];
}

export class PedidoOtroDocumentoDto {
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
  tipoId?: number;

  @IsArray()
  @ArrayMaxSize(30)
  @IsInt({ each: true })
  responsableIds: number[];

  /** Vacío = la del pedido. */
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha límite no es válida.' })
  @IsOptional()
  fechaLimite?: string;
}

export class VincularSolicitudDto {
  @IsInt()
  entidadId: number;
}

/** Lo atrasado de todos los pedidos: los mismos filtros del Dashboard. */
export class AtrasadosQueryDto {
  @Matches(FECHA, { message: MSG_FECHA })
  desde: string;

  @Matches(FECHA, { message: MSG_FECHA })
  hasta: string;

  @IsOptional()
  @IsIn(['PUBLICA', 'PRIVADA'])
  tipo?: 'PUBLICA' | 'PRIVADA';
}
