import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  Max,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import {
  CATEGORIAS_ARMA,
  ESTADOS_ARMA,
  ITEMS_INSPECCION,
  MOMENTOS_INSPECCION,
  MAX_PIEZAS_MANTENIMIENTO,
  RESULTADOS_MANTENIMIENTO,
  TIPOS_ARTICULO,
  TIPOS_MANTENIMIENTO,
  TIPOS_MOVIMIENTO,
  TRABAJOS_MANTENIMIENTO,
} from '../inventario.util';

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const MSG_FECHA = 'La fecha debe tener el formato AAAA-MM-DD.';
const CLASES_ARMA = ['PISTOLA', 'REVOLVER', 'ESCOPETA', 'OTRA'] as const;

const texto = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CrearArticuloDto {
  @IsIn(TIPOS_ARTICULO as unknown as string[], { message: 'Elige si es uniforme, implemento o munición.' })
  tipo: string;

  @Transform(texto)
  @IsString()
  @MaxLength(120)
  nombre: string;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  variante?: string;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(30)
  unidad?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  stockMinimo?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  stockMaximo?: number | null;

  /** Meses de vida útil: con ella el artículo «caduca» (p. ej. los chalecos). null la quita. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(240)
  vidaUtilMeses?: number | null;
}

export class ActualizarArticuloDto {
  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(120)
  nombre?: string;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  variante?: string;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(30)
  unidad?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  stockMinimo?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  stockMaximo?: number | null;

  @IsOptional()
  activo?: boolean;

  /** Meses de vida útil: con ella el artículo «caduca» (p. ej. los chalecos). null la quita. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(240)
  vidaUtilMeses?: number | null;
}

export class CrearMovimientoDto {
  @Type(() => Number)
  @IsInt()
  articuloId: number;

  @IsIn(TIPOS_MOVIMIENTO as unknown as string[])
  tipo: string;

  /** Positiva en todos los tipos menos AJUSTE, que puede ser negativa (corrige un conteo). */
  @Type(() => Number)
  @IsInt()
  @Min(-1_000_000)
  @Max(1_000_000)
  cantidad: number;

  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  fecha?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  puestoId?: number | null;

  /** Puesto escrito (no registrado en la app): solo para devolver lo que se cargó del Excel con el nombre. */
  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(200)
  puestoNombre?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  guardiaCedula?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(160)
  guardiaNombre?: string | null;

  @IsOptional()
  @IsIn(['NUEVO', 'USADO', 'DANADO'])
  estadoDevuelto?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(300)
  motivo?: string | null;

  /** Número de factura, acta de entrega o guía que respalda el movimiento. */
  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(80)
  documento?: string | null;

  /** Caducidad del lote que entra (solo en ENTRADA). */
  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  vence?: string | null;

  /**
   * Lote que se entrega (solo en ENTREGA de lo que caduca): la fecha de caducidad (`vence`) del lote elegido. Sin esto se toma el
   * lote vigente que vence antes.
   */
  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  lote?: string | null;

  /** Quien registra confirmó en pantalla que entrega un lote vencido. Sin esto el servidor no lo permite. */
  @IsOptional()
  @IsBoolean()
  confirmarVencido?: boolean;
}

export class ListarMovimientosQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  articuloId?: number;

  @IsOptional()
  @IsIn(TIPOS_MOVIMIENTO as unknown as string[])
  tipo?: string;

  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  desde?: string;

  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  hasta?: string;
}

export class TenenciasQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  articuloId?: number;
}

class ItemInspeccionDto {
  @IsIn(ITEMS_INSPECCION as unknown as string[], { message: 'Uno de los puntos de la inspección no es válido.' })
  clave: string;

  @IsBoolean()
  ok: boolean;
}

/** Inspección del arma (cañón, corredera, óxido, cargadores, serie, estado general). Ver inventario.util.ts. */
export class InspeccionArmaDto {
  @IsOptional()
  @IsIn(MOMENTOS_INSPECCION as unknown as string[], { message: 'Elige cuándo se hizo la inspección.' })
  momento?: string;

  /** Día en que se revisó el arma (AAAA-MM-DD). Sin fecha = hoy. No puede ser futura. */
  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  fecha?: string;

  @IsArray()
  @ArrayMaxSize(ITEMS_INSPECCION.length)
  @ValidateNested({ each: true })
  @Type(() => ItemInspeccionDto)
  items: ItemInspeccionDto[];

  @IsOptional()
  @IsBoolean()
  noApta?: boolean;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(400)
  observaciones?: string | null;
}

export class CrearArmaDto {
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  serie: string;

  @IsOptional()
  @IsIn(CLASES_ARMA as unknown as string[])
  clase?: string;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  marca?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  modelo?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(40)
  calibre?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  permisoNumero?: string | null;

  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  permisoVence?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(300)
  notas?: string | null;

  @IsOptional()
  @IsIn(CATEGORIAS_ARMA as unknown as string[])
  categoria?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  municiones?: number | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  ciudad?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  uso?: string | null;

  /** Permiso de PORTE (el de tenencia es permisoNumero/permisoVence). */
  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  permisoPorteNumero?: string | null;

  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  permisoPorteVence?: string | null;

  /** De dónde vino el arma: compra, regreso de un puesto, reparación… (texto libre). */
  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(120)
  origen?: string | null;

  /** Solo al registrar: inspección de recepción (arma recibida de matriz). */
  @IsOptional()
  @ValidateNested()
  @Type(() => InspeccionArmaDto)
  inspeccion?: InspeccionArmaDto;
}

export class ActualizarArmaDto {
  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  serie?: string;

  @IsOptional()
  @IsIn(CLASES_ARMA as unknown as string[])
  clase?: string;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  marca?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  modelo?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(40)
  calibre?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  permisoNumero?: string | null;

  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  permisoVence?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(300)
  notas?: string | null;

  @IsOptional()
  @IsIn(CATEGORIAS_ARMA as unknown as string[])
  categoria?: string | null;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100000)
  municiones?: number | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  ciudad?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  uso?: string | null;

  /** Permiso de PORTE (el de tenencia es permisoNumero/permisoVence). */
  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  permisoPorteNumero?: string | null;

  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  permisoPorteVence?: string | null;

  /** De dónde vino el arma: compra, regreso de un puesto, reparación… (texto libre). */
  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(120)
  origen?: string | null;
}

export class AsignarArmaDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  puestoId?: number | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  guardiaCedula?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(160)
  guardiaNombre?: string | null;

  /** Inspección al entregar el arma. Si sale «no apta», el arma no se asigna. */
  @IsOptional()
  @ValidateNested()
  @Type(() => InspeccionArmaDto)
  inspeccion?: InspeccionArmaDto;
}

/** Devolver un arma al rastrillo: la observación y, opcionalmente, la revisión de los seis puntos (si sale «no apta» el arma queda no operativa). */
export class DevolverArmaDto {
  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(300)
  motivo?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => InspeccionArmaDto)
  inspeccion?: InspeccionArmaDto;
}

/** Mover un arma que YA está asignada a otro guardia o a otro puesto, sin pasar por el rastrillo. */
export class MoverArmaDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  puestoId?: number | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  guardiaCedula?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(160)
  guardiaNombre?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(300)
  motivo?: string | null;
}

/** Inspección de varias armas a la vez (la misma revisión para todas). */
export class InspeccionLoteDto {
  @IsArray({ message: 'Elige al menos un arma.' })
  @ArrayMaxSize(300, { message: 'Se pueden inspeccionar hasta 300 armas por vez.' })
  @IsInt({ each: true })
  armaIds: number[];

  @ValidateNested()
  @Type(() => InspeccionArmaDto)
  inspeccion: InspeccionArmaDto;
}

class MaterialEnvioDto {
  @Type(() => Number)
  @IsInt()
  articuloId: number;

  @Type(() => Number)
  @IsInt()
  @Min(1, { message: 'La cantidad de cada material debe ser mayor que cero.' })
  @Max(1_000_000)
  cantidad: number;

  /** Lote que se entrega (fecha de caducidad), si el artículo caduca; sin esto sale el vigente que vence antes. */
  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  lote?: string | null;
}

/** Enviar armas y material a un puesto (y, si aplica, las armas a un guardia). */
export class EnviarAPuestoDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsInt({ each: true })
  armas?: number[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => MaterialEnvioDto)
  material?: MaterialEnvioDto[];

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  guardiaCedula?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(160)
  guardiaNombre?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(300)
  motivo?: string | null;

  /** Revisión de las armas al entregarlas (la misma para todas). Si sale «no apta», el envío se rechaza. */
  @IsOptional()
  @ValidateNested()
  @Type(() => InspeccionArmaDto)
  inspeccion?: InspeccionArmaDto;
}

class ArmaRetiroDto {
  @Type(() => Number)
  @IsInt()
  id: number;

  /** Revisión rápida al volver: BIEN (sin novedad), NOVEDAD (apta con observaciones) o NO_APTA. */
  @IsIn(['BIEN', 'NOVEDAD', 'NO_APTA'], { message: 'Revisa cada arma: elige si volvió bien, con novedad o no apta.' })
  revision: string;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(400)
  observaciones?: string | null;
}

class MaterialRetiroDto {
  @Type(() => Number)
  @IsInt()
  articuloId: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  cantidad: number;

  @IsIn(['NUEVO', 'USADO', 'DANADO'], { message: 'Elige en qué estado vuelve cada material.' })
  estadoDevuelto: string;
}

/** Retirar todo lo de un puesto (se acabó el contrato o el puesto): devuelve armas y material al rastrillo en un paso. */
export class RetirarDePuestoDto {
  /** Puesto registrado en la aplicación, o su nombre escrito (inventario cargado del Excel sin enlazar). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  puestoId?: number | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(200)
  puestoNombre?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => ArmaRetiroDto)
  armas?: ArmaRetiroDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => MaterialRetiroDto)
  material?: MaterialRetiroDto[];

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(300)
  motivo?: string | null;
}

export class MotivoArmaDto {
  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(300)
  motivo?: string;
}

export class ListarArmasQueryDto {
  @IsOptional()
  @IsIn(ESTADOS_ARMA as unknown as string[])
  estado?: string;
}

/** Qué se le hizo al arma en un mantenimiento (todo opcional en el DTO; el servicio exige lo obligatorio). */
class DetalleMantenimientoDto {
  @IsOptional()
  @IsIn(TIPOS_MANTENIMIENTO as unknown as string[], { message: 'Elige el tipo de mantenimiento.' })
  tipo?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(TRABAJOS_MANTENIMIENTO.length)
  @IsIn(TRABAJOS_MANTENIMIENTO as unknown as string[], { each: true, message: 'Uno de los trabajos elegidos no es válido.' })
  trabajos?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_PIEZAS_MANTENIMIENTO, { message: `Máximo ${MAX_PIEZAS_MANTENIMIENTO} piezas.` })
  @Transform(({ value }) => (Array.isArray(value) ? value.map((v) => (typeof v === 'string' ? v.trim() : v)) : value))
  @IsString({ each: true })
  @MaxLength(80, { each: true, message: 'Cada pieza: máximo 80 caracteres.' })
  piezas?: string[];

  @IsOptional()
  @IsIn(RESULTADOS_MANTENIMIENTO as unknown as string[], { message: 'Elige el resultado del mantenimiento.' })
  resultado?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'El costo debe ser un número con hasta 2 decimales.' })
  @Min(0, { message: 'El costo no puede ser negativo.' })
  @Max(1_000_000, { message: 'El costo es demasiado alto.' })
  costo?: number | null;
}

export class MantenimientoArmaDto extends DetalleMantenimientoDto {
  @Matches(FECHA, { message: MSG_FECHA })
  fecha: string;

  // Obligatorio, pero se valida en el servicio para dar un solo mensaje claro si falta.
  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(150, { message: 'Quién lo hizo: máximo 150 caracteres.' })
  realizadoPor?: string;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(1000, { message: 'Las observaciones son demasiado largas.' })
  observaciones?: string;
}

/** Al reactivar un arma se puede indicar el mantenimiento que se le hizo (todo opcional). */
export class ReactivarArmaDto extends DetalleMantenimientoDto {
  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  fecha?: string;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(150)
  realizadoPor?: string;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(1000)
  observaciones?: string;
}

export class ConfigInventarioDto {
  @Type(() => Number)
  @IsInt({ message: 'Los meses deben ser un número entero.' })
  @Min(1, { message: 'El plazo mínimo es 1 mes.' })
  @Max(60, { message: 'El plazo máximo es 60 meses.' })
  mantenimientoMeses: number;

  /** Cada cuántos meses toca inspeccionar un arma (6 por defecto). */
  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: 'Los meses de la inspección deben ser un número entero.' })
  @Min(1, { message: 'El plazo mínimo es 1 mes.' })
  @Max(60, { message: 'El plazo máximo es 60 meses.' })
  inspeccionMeses?: number;
}

/* ── Dotación del contrato ── */
export class AgregarDotacionDto {
  @IsInt()
  contratoId: number;

  /** Sin puesto = para todo el contrato. */
  @IsOptional()
  @IsInt()
  puestoId?: number | null;

  @IsIn(['ARMA', 'CHALECO', 'MUNICION'])
  articulo: 'ARMA' | 'CHALECO' | 'MUNICION';

  @IsOptional()
  @IsIn(['LETAL', 'LETAL_MOVIL', 'NO_LETAL', 'TRAUMATICA', 'FOGUEO'])
  categoria?: string | null;

  @IsOptional()
  @IsIn(CLASES_ARMA as unknown as string[])
  clase?: string | null;

  @IsInt()
  @Min(1, { message: 'La cantidad debe ser de al menos 1.' })
  @Max(100000, { message: 'La cantidad es demasiado grande.' })
  cantidad: number;
}

export class EditarDotacionDto {
  /** Puesto (nulo = todo el contrato). Solo en filas sin serie anotadas por una persona. */
  @IsOptional()
  @IsInt()
  puestoId?: number | null;

  @IsOptional()
  @IsIn(['ARMA', 'CHALECO', 'MUNICION'])
  articulo?: 'ARMA' | 'CHALECO' | 'MUNICION';

  @IsOptional()
  @IsIn(['LETAL', 'LETAL_MOVIL', 'NO_LETAL', 'TRAUMATICA', 'FOGUEO'])
  categoria?: string | null;

  @IsOptional()
  @IsIn(CLASES_ARMA as unknown as string[])
  clase?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  serie?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  marca?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  modelo?: string | null;

  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  vence?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1, { message: 'La cantidad debe ser de al menos 1.' })
  @Max(100000, { message: 'La cantidad es demasiado grande.' })
  cantidad?: number;
}

export class ArmaDeFilaDto {
  @IsInt()
  armaId: number;

  /** Solo si la fila es «para todo el contrato». */
  @IsOptional()
  @IsInt()
  puestoId?: number | null;
}

export class ArmaNuevaDeFilaDto {
  @IsOptional()
  @IsInt()
  puestoId?: number | null;

  @Transform(texto)
  @IsString()
  @MaxLength(60)
  serie: string;

  @IsOptional()
  @IsIn(CLASES_ARMA as unknown as string[])
  clase?: string;

  @IsOptional()
  @IsIn(CATEGORIAS_ARMA as unknown as string[])
  categoria?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  marca?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  modelo?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(40)
  calibre?: string | null;

  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  permisoVence?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100000)
  municiones?: number | null;
}

/** Deshacer, en los segundos siguientes, una asignación hecha desde el listado. */
export class DeshacerAsignacionDto {
  @IsInt()
  armaId: number;
}

/** Deshacer una devolución al rastrillo: el arma vuelve al mismo puesto (y a la misma fila si sigue vacía). */
export class DeshacerDevolucionDto {
  @IsInt()
  armaId: number;

  @IsInt()
  puestoId: number;

  @IsOptional()
  @IsInt()
  filaId?: number | null;
}

/** Corregir los datos de un arma ya asignada desde el listado (la serie no: eso es devolver una y asignar otra). */
export class CorregirArmaDeFilaDto {
  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  marca?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(60)
  modelo?: string | null;

  @IsOptional()
  @Transform(texto)
  @IsString()
  @MaxLength(40)
  calibre?: string | null;

  @IsOptional()
  @Matches(FECHA, { message: MSG_FECHA })
  permisoVence?: string | null;
}
