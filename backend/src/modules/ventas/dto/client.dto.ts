import {
  IsString,
  IsOptional,
  IsNumber,
  IsInt,
  IsBoolean,
  IsArray,
  IsIn,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { MotivoInputDto } from './opportunity.dto';

/** Tipos de identificación del comprador (facturación propia, Contabilidad). Vacío = sin definir. */
export const TIPOS_IDENTIFICACION_FISCAL = ['', 'CEDULA', 'RUC', 'PASAPORTE', 'EXTERIOR', 'CONSUMIDOR_FINAL'];

export class CreateSalesClientDto {
  @IsString()
  name: string;

  @IsString()
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  phone?: string;

  @IsString()
  @IsOptional()
  ruc?: string;

  @IsString()
  @IsOptional()
  address?: string;

  @IsString()
  @IsOptional()
  @IsIn(TIPOS_IDENTIFICACION_FISCAL)
  tipoIdentificacion?: string;

  @IsString()
  @IsOptional()
  razonSocial?: string;

  @IsString()
  @IsOptional()
  emailFacturacion?: string;

  @IsString()
  @IsOptional()
  observaciones?: string;

  @IsOptional()
  extra?: Record<string, string>;

  // 'YYYY-MM-DD'. Permite registrar prospectos de meses anteriores; sin
  // enviar, queda la fecha de hoy. No puede ser futura.
  @IsString()
  @IsOptional()
  fechaIngreso?: string;

  // true = «ya es cliente»: un cliente que venía contratando antes de usar el
  // sistema. Se registra con una oportunidad histórica ya Aceptada (queda como
  // Cliente, «Por contratar», sin entrar a las cifras de ventas nuevas).
  @IsBoolean()
  @IsOptional()
  yaEsCliente?: boolean;

  // true = el Directorio es solo de datos (2026-10-16): se guarda la empresa o
  // persona SIN oportunidad, SIN etapa y SIN responsable (esos pertenecen a la
  // oportunidad). Es lo que manda «Nueva empresa o persona» del Directorio.
  @IsBoolean()
  @IsOptional()
  soloDatos?: boolean;
}

export class UpdateSalesClientDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  phone?: string;

  @IsString()
  @IsOptional()
  ruc?: string;

  @IsString()
  @IsOptional()
  address?: string;

  @IsString()
  @IsOptional()
  @IsIn(TIPOS_IDENTIFICACION_FISCAL)
  tipoIdentificacion?: string;

  @IsString()
  @IsOptional()
  razonSocial?: string;

  @IsString()
  @IsOptional()
  emailFacturacion?: string;

  @IsString()
  @IsOptional()
  observaciones?: string;

  @IsOptional()
  extra?: Record<string, string>;

  // 'YYYY-MM-DD'. Solo se reescribe la fecha de creación si el día cambió.
  @IsString()
  @IsOptional()
  fechaIngreso?: string;

  // null o '' borran el siguiente paso; sin enviar, no se toca.
  @IsOptional()
  @IsString()
  nextActionText?: string | null;

  // 'YYYY-MM-DD' (solo día). null o '' la borran.
  @IsOptional()
  @IsString()
  nextActionDate?: string | null;
}

// {key,label}[] — el key es lo que se guarda en SalesClient.extra, el label
// se puede renombrar después sin corromper datos ya guardados (ver
// SalesClientField.options en schema.prisma).
export class SalesClientFieldSubOptionDto {
  @IsString()
  key: string;

  @IsString()
  label: string;
}

export class SalesClientFieldOptionDto {
  @IsString()
  key: string;

  @IsString()
  label: string;

  // Hijos de esta opción. En `servicio_requerido` son los sub-servicios.
  // En un campo `LISTA_SUBOPCIONES` son las casillas de esa opción. Sin
  // `children` declarado (undefined) = nunca se sembró; [] = sin hijos.
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SalesClientFieldSubOptionDto)
  children?: SalesClientFieldSubOptionDto[];
}

export class CreateSalesClientFieldDto {
  @IsString()
  label: string;

  @IsString()
  @IsOptional()
  key?: string;

  @IsString()
  @IsOptional()
  fieldType?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SalesClientFieldOptionDto)
  options?: SalesClientFieldOptionDto[];

  @IsOptional()
  @IsBoolean()
  allowOther?: boolean;

  @IsNumber()
  @IsOptional()
  order?: number;
}

export class UpdateSalesClientFieldDto {
  @IsString()
  @IsOptional()
  label?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SalesClientFieldOptionDto)
  options?: SalesClientFieldOptionDto[];

  @IsOptional()
  @IsBoolean()
  allowOther?: boolean;

  @IsNumber()
  @IsOptional()
  order?: number;
}

// Formulario abierto "Referir un cliente" — cualquier autenticado, no
// depende del permiso de sección VENTAS (ver VentasClientesController).
export class CreateReferralDto {
  @IsString()
  nombre: string;

  @IsString()
  @IsOptional()
  celular?: string;

  @IsString()
  @IsOptional()
  correo?: string;

  // Servicios del catálogo de Ventas → Configuración → Servicios (ids). Es lo que manda el formulario
  // «Referir un cliente» desde 2026-10-20: solo activos (los valida el servidor).
  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  serviceIds?: number[];

  // LEGADO (antes de 2026-10-20): key de una opción del campo núcleo `servicio_requerido`. Se sigue aceptando
  // por si queda una pestaña abierta con el formulario viejo; ya no lo manda la pantalla.
  @IsString()
  @IsOptional()
  servicioRequerido?: string;

  // LEGADO: keys de `children` de esa opción del servicio. Opcional.
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  subserviciosRequeridos?: string[];

  @IsString()
  @IsOptional()
  nota?: string;
}

export class ChangeSalesClientStageDto {
  // `key` de un SalesClientStage de la empresa (validado en el servicio, no
  // acá, ya que depende de la empresa del usuario autenticado).
  @IsString()
  toStatus: string;

  @IsOptional()
  @IsString()
  notes?: string;

  // Siguiente paso opcional que se deja al mover de etapa (ver
  // UpdateSalesClientDto). Si la etapa destino es final se borran siempre.
  @IsOptional()
  @IsString()
  nextActionText?: string | null;

  @IsOptional()
  @IsString()
  nextActionDate?: string | null;

  // Desde 2026-10-07 la etapa vive en la oportunidad: esta ruta cambia la de
  // la oportunidad principal del cliente, y pasar a una etapa de pérdida exige
  // motivo (ver VentasOportunidadesService.cambiarEtapa).
  @IsOptional()
  @ValidateNested()
  @Type(() => MotivoInputDto)
  motivo?: MotivoInputDto;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  quotedAmount?: number | null;

  @IsOptional()
  @IsString()
  quotedAt?: string | null;
}

// Tipos de actividad de la ficha del cliente. OTRO lleva una etiqueta libre
// (`otherLabel`) que la persona escribe. Se validan en el servicio para dar un
// mensaje claro en español en vez del genérico de class-validator.
// 2026-10-07: se sumaron COTIZACION_ENVIADA, QUEJA, INCIDENTE_SERVICIO y
// CONVERSACION_SALIDA. Sirven para que, cuando un cliente se pierde, quede
// escrito qué pasó con el servicio (lo operativo suele ser la causa real) y no
// solo lo comercial. `type` es un String en la base: no hace falta migración.
export const ACTIVITY_TYPES = [
  'NOTA',
  'LLAMADA',
  'REUNION',
  'CORREO',
  'COTIZACION_ENVIADA',
  'QUEJA',
  'INCIDENTE_SERVICIO',
  'CONVERSACION_SALIDA',
  'OTRO',
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const ETIQUETA_ACTIVIDAD: Record<string, string> = {
  NOTA: 'Nota',
  LLAMADA: 'Llamada',
  REUNION: 'Reunión',
  CORREO: 'Correo',
  COTIZACION_ENVIADA: 'Cotización enviada',
  QUEJA: 'Queja',
  INCIDENTE_SERVICIO: 'Incidente del servicio',
  CONVERSACION_SALIDA: 'Conversación de salida',
  OTRO: 'Otro',
};

export class CreateSalesClientActivityDto {
  @IsString()
  type: string;

  @IsOptional()
  @IsString()
  otherLabel?: string;

  @IsString()
  text: string;
}

export class UpdateSalesClientActivityDto {
  @IsOptional()
  @IsString()
  type?: string;

  @IsOptional()
  @IsString()
  otherLabel?: string;

  @IsOptional()
  @IsString()
  text?: string;
}

// "Hecho" de la vista Hoy: deja constancia de lo que se hizo (opcional) y el
// nuevo siguiente paso, todo en una sola operación.
export class MarkSalesClientDoneDto {
  // ¿Qué hiciste? Vacío = no se registra actividad.
  @IsOptional()
  @IsString()
  text?: string;

  @IsOptional()
  @IsString()
  type?: string;

  @IsOptional()
  @IsString()
  otherLabel?: string;

  @IsOptional()
  @IsString()
  nextActionText?: string | null;

  @IsOptional()
  @IsString()
  nextActionDate?: string | null;
}

export class CreateSalesClientStageDto {
  @IsString()
  key: string;

  @IsString()
  label: string;

  @IsOptional()
  @IsString()
  color?: string;

  @IsOptional()
  @IsInt()
  order?: number;

  @IsOptional()
  @IsBoolean()
  isInitial?: boolean;

  @IsOptional()
  @IsBoolean()
  isFinal?: boolean;
}

// Fase 2 del CRM (2026-10-18): varias personas de contacto por cliente, cada
// una con varios teléfonos/correos etiquetados (CASA, WHATSAPP, TRABAJO...).
export class SalesContactValueDto {
  @IsString()
  label: string;

  @IsString()
  value: string;
}

export class CreateSalesContactDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  role?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SalesContactValueDto)
  phones?: SalesContactValueDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SalesContactValueDto)
  emails?: SalesContactValueDto[];

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateSalesContactDto {
  @IsOptional()
  @IsString()
  name?: string;

  @IsOptional()
  @IsString()
  role?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SalesContactValueDto)
  phones?: SalesContactValueDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => SalesContactValueDto)
  emails?: SalesContactValueDto[];

  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateSalesClientStageDto {
  @IsOptional()
  @IsString()
  label?: string;

  @IsOptional()
  @IsString()
  color?: string;

  @IsOptional()
  @IsInt()
  order?: number;

  @IsOptional()
  @IsBoolean()
  isInitial?: boolean;

  @IsOptional()
  @IsBoolean()
  isFinal?: boolean;
}
