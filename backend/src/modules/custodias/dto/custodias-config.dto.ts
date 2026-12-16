import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

// Los textos largos y las listas se revisan a fondo en los servicios (con mensajes en español);
// aquí solo se declara cada campo para que el ValidationPipe (whitelist) no lo rechace.

export class UpdateCustodiasConfigDto {
  @IsOptional()
  @IsIn(['SALIDA', 'LLEGADA', 'AMBOS'])
  firmaMomento?: string;

  @IsOptional()
  @IsBoolean()
  firmaObligatoria?: boolean;

  @IsOptional()
  @IsArray()
  correoCopias?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(300)
  correoAsunto?: string;

  @IsOptional()
  @IsString()
  @MaxLength(6000)
  correoTexto?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  telefonoOperaciones?: string | null;

  /** Días que dura el enlace de fotos del correo al cliente (1 a 730). */
  @IsOptional()
  @IsInt()
  diasEnlaceFotos?: number;

  /** Fotos que se piden al custodio por tipo de servicio y momento; se revisan a fondo en el servicio. */
  @IsOptional()
  @IsObject()
  fotosPedidas?: Record<string, unknown>;

  /** Firma del cliente por tipo de servicio: { HACIENDA|PUERTO|VIP: SALIDA|LLEGADA|AMBOS|NINGUNA|GENERAL }; se revisa en el servicio. */
  @IsOptional()
  @IsObject()
  firmaPorTipo?: Record<string, unknown>;

  /** Tipos de sello que ofrece el celular del custodio (sin «Otro»); se revisan a fondo en el servicio. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  tiposSello?: string[];

  // Marcaciones, ubicación y paradas (Fase C): los rangos se revisan en el servicio con mensajes en español.
  @IsOptional()
  @IsInt()
  intervaloMarcacionMin?: number;

  @IsOptional()
  @IsInt()
  ubicacionAutoMin?: number;

  @IsOptional()
  @IsInt()
  toleranciaMarcacionMin?: number;

  @IsOptional()
  @IsInt()
  paradaMinutos?: number;

  @IsOptional()
  @IsInt()
  paradaRadioM?: number;

  @IsOptional()
  @IsInt()
  puntoRutaRadioM?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @IsString({ each: true })
  paradaMotivos?: string[];

  /** M-087: horas antes de la salida desde las que el celular del custodio ve la ruta, el contenedor y la hora (0 a 72). */
  @IsOptional()
  @IsInt()
  horasDetalleCampo?: number;

  // Documentos para el cliente (Fase D). El control de documentos puede traer solo el tipo que se edita; se revisa a fondo
  // en el servicio (códigos y fechas), con mensajes en español.
  /** { GUIA|TRAZABILIDAD: { codigo?, version?, vigenteDesde?, mostrar? } }. */
  @IsOptional()
  @IsObject()
  controlDocumentos?: Record<string, unknown>;

  /** Al llegar el viaje, el servidor envía solo los documentos al cliente. */
  @IsOptional()
  @IsBoolean()
  envioAutomaticoLlegada?: boolean;

  /** Qué documentos van en el envío automático (al menos uno). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2)
  @IsIn(['GUIA', 'TRAZABILIDAD'], { each: true })
  documentosAutomaticos?: string[];

  @IsOptional()
  @IsBoolean()
  incluirNoRealizadasAutomatico?: boolean;
}

export class FirmaClienteDto {
  @IsIn(['SALIDA', 'LLEGADA', 'AMBOS'])
  firmaMomento: string;
}

export class RutaDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  nombre: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  origen?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  destino?: string;

  @IsOptional()
  @IsArray()
  puntos?: { nombre: string; minutosDesdeAnterior?: number; lat?: number | null; lng?: number | null }[];
}

export class ActivoDto {
  @IsBoolean()
  activo: boolean;
}

export class CampoDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  nombre: string;

  @IsIn(['PUERTO', 'HACIENDA', 'VIP', 'TODOS'])
  tipoServicio: string;

  @IsIn(['GENERAL', 'CONTENEDOR', 'HACIENDA'])
  bloque: string;

  @IsIn(['TEXTO', 'NUMERO', 'FECHA', 'LISTA', 'SI_NO'])
  tipo: string;

  @IsOptional()
  @IsArray()
  opciones?: string[];

  @IsOptional()
  @IsBoolean()
  obligatorio?: boolean;

  @IsOptional()
  @IsIn(['OFICINA', 'CUSTODIO', 'AMBOS'])
  llenaQuien?: string;

  @IsOptional()
  @IsBoolean()
  enPdf?: boolean;

  @IsOptional()
  @IsBoolean()
  esSello?: boolean;
}

export class OrdenCamposDto {
  @IsArray()
  @IsInt({ each: true })
  ids: number[];
}

export class CrearClienteDirectorioDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  ruc?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  phone?: string;
}

export class EnviarGuiaDto {
  /** Destinatarios. Se sigue aceptando; si viene `destinatarios`, manda sobre este. Hace falta uno de los dos. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  para?: string[];

  /** Los correos marcados con casilla en la ventana «Enviar al cliente» (Fase D). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  destinatarios?: string[];

  @IsOptional()
  @IsArray()
  copia?: string[];

  /** Qué se adjunta; por defecto solo la guía. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2)
  @IsIn(['GUIA', 'TRAZABILIDAD'], { each: true })
  documentos?: string[];

  /** Solo cuenta si se adjunta el reporte de trazabilidad: lista también las marcaciones que no se hicieron. */
  @IsOptional()
  @IsBoolean()
  incluirNoRealizadas?: boolean;

  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  asunto: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(6000)
  texto: string;
}
