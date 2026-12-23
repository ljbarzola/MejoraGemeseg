import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateBy,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { KG_POR_QUINTAL_LIMITES, MSG_PESO_TOPE, PESO_TOPE_KG, PESO_TOPE_NUMERO_MAX } from '../../common/limites';

/** Unidades de entrada: kilo, tonelada, saco, quintal (100 lb) y libra. Todo se guarda en kg. */
export const UNIDADES_RECEPCION = ['KG', 'TON', 'SACO', 'QQ', 'LB'] as const;

/**
 * Cómo se pesó la entrega: por bultos (se cuentan y pesan los sacos) o en báscula (camión o
 * plataforma). Es un dato del ticket de pesaje, no cambia ningún cálculo.
 */
export const PERFILES_PESAJE = ['BULTOS', 'BASCULA'] as const;

/**
 * Kilos que vale una unidad de entrada para el tope duro del DTO. El saco es de cada empresa y el DTO no lo conoce: ahí
 * solo manda la revisión del servicio (que ya trabaja en kg).
 */
const KG_POR_UNIDAD_TOPE: Record<string, number> = { KG: 1, TON: 1000, QQ: KG_POR_QUINTAL_LIMITES, LB: 0.45359237 };

/** Tope duro de peso (1.000.000 kg): el número escrito, pasado a kg según la unidad de la recepción, no puede pasarse. */
function PesoBajoTope() {
  return ValidateBy({
    name: 'pesoBajoTope',
    validator: {
      validate: (valor: unknown, args) => {
        if (typeof valor !== 'number') return true; // otros decoradores validan el tipo
        const unidad = (args?.object as { unitOfMeasure?: string })?.unitOfMeasure ?? 'KG';
        return valor * (KG_POR_UNIDAD_TOPE[unidad] ?? 1) <= PESO_TOPE_KG;
      },
      defaultMessage: () => MSG_PESO_TOPE,
    },
  });
}

/** Un texto opcional: se recorta y, si queda vacío, se trata como «no se mandó». */
const textoOpcional = ({ value }: { value: unknown }) => {
  if (typeof value !== 'string') return value;
  const recortado = value.trim();
  return recortado === '' ? undefined : recortado;
};

/** Una pesada de un ticket pesado por tandas, en la unidad de la recepción. */
export class ReceptionWeighingDto {
  @IsNumber({}, { message: 'El peso bruto debe ser un número' })
  @IsPositive({ message: 'El peso bruto de cada pesada debe ser mayor a cero' })
  @Max(PESO_TOPE_NUMERO_MAX, { message: MSG_PESO_TOPE }) // tope suelto por pesada; el exacto es la suma en kg (lo revisa el servicio)
  grossWeight: number;

  @IsNumber({}, { message: 'La tara debe ser un número' })
  @Min(0, { message: 'La tara de cada pesada no puede ser negativa' })
  tare: number;
}

export class CreateReceptionDto {
  @IsDateString({}, { message: 'La fecha de la recepción no es válida' })
  date: string;

  /** Proveedor de la entrega. No se manda cuando `sinProveedor` es verdadero. */
  @ValidateIf((o: { sinProveedor?: boolean }) => !o.sinProveedor)
  @IsInt({ message: 'Selecciona el proveedor o marca «Sin proveedor todavía»' })
  supplierId?: number;

  /**
   * El ticket llegó sin proveedor identificado (p. ej. un camión en la báscula): se registra a nombre de
   * «Sin proveedor» y se asigna el real antes de liquidar.
   */
  @IsOptional()
  @IsBoolean({ message: 'El dato «Sin proveedor» no es válido' })
  sinProveedor?: boolean;

  /** Calificación en %: un solo porcentaje que descuenta peso al liquidar (además de humedad e impurezas). */
  @IsOptional()
  @IsNumber({}, { message: 'La calificación debe ser un número' })
  @Min(0, { message: 'La calificación va de 0 a 99,99 %' })
  @Max(99.99, { message: 'La calificación va de 0 a 99,99 %' })
  calificacionPct?: number;

  @IsString({ message: 'La guía de remisión debe ser un texto' })
  @MinLength(1, { message: 'La guía de remisión es requerida' })
  @MaxLength(60, { message: 'La guía de remisión admite como máximo 60 caracteres' })
  guideNumber: string;

  @IsOptional()
  @IsIn(UNIDADES_RECEPCION, { message: 'Unidad de medida no válida' })
  unitOfMeasure?: (typeof UNIDADES_RECEPCION)[number];

  /**
   * Peso bruto en la unidad indicada. Si el ticket se pesó por tandas (`weighings`), no se manda: el
   * servidor suma el de todas las pesadas.
   */
  @ValidateIf((o: { weighings?: unknown[] }) => !o.weighings?.length)
  @IsNumber({}, { message: 'El peso bruto debe ser un número' })
  @IsPositive({ message: 'El peso bruto debe ser mayor a cero' })
  @PesoBajoTope()
  grossWeight?: number;

  /** Tara en la unidad indicada (con tandas, el servidor suma la de cada pesada). */
  @ValidateIf((o: { weighings?: unknown[] }) => !o.weighings?.length)
  @IsNumber({}, { message: 'La tara debe ser un número' })
  @Min(0, { message: 'La tara no puede ser negativa' })
  tare?: number;

  /**
   * Pesadas (tandas) de un mismo ticket: la recepción guarda la suma y el detalle de cada una. Todas
   * van en la unidad de la recepción y del mismo producto (una calidad, un lote).
   */
  @IsOptional()
  @IsArray({ message: 'Las pesadas no son válidas' })
  @ArrayMaxSize(50, { message: 'Un ticket admite como máximo 50 pesadas' })
  @ValidateNested({ each: true })
  @Type(() => ReceptionWeighingDto)
  weighings?: ReceptionWeighingDto[];

  /** Humedad medida, en %. */
  @IsNumber({}, { message: 'La humedad debe ser un número' })
  @Min(0, { message: 'La humedad va de 0 a 100 %' })
  @Max(100, { message: 'La humedad va de 0 a 100 %' })
  humidity: number;

  /** Impurezas medidas, en %. */
  @IsNumber({}, { message: 'Las impurezas deben ser un número' })
  @Min(0, { message: 'Las impurezas van de 0 a 100 %' })
  @Max(100, { message: 'Las impurezas van de 0 a 100 %' })
  impurities: number;

  @IsOptional()
  @IsNumber({}, { message: 'El precio provisional debe ser un número' })
  @Min(0, { message: 'El precio provisional no puede ser negativo' })
  @Max(30, { message: 'El precio por kilo no puede pasar de $30' })
  provisionalPrice?: number;

  @IsOptional()
  @IsNumber({}, { message: 'El diferencial debe ser un número' })
  @Min(-100000, { message: 'El diferencial ($/T) es demasiado bajo: revisa el valor' })
  @Max(100000, { message: 'El diferencial ($/T) es demasiado alto: revisa el valor' })
  differential?: number;

  /**
   * La persona ya vio el aviso de que el precio queda fuera del rango de la calidad y decidió
   * registrarlo igual. Sin esto, un precio fuera de rango se rechaza.
   */
  @IsOptional()
  @IsBoolean({ message: 'La confirmación del precio no es válida' })
  confirmPriceOutOfRange?: boolean;

  /**
   * La persona ya vio el aviso de que ese proveedor ya tiene una recepción con la misma guía (puede venir
   * en dos pesadas) y confirmó que es otra pesada. Sin esto, una guía repetida se responde con 409.
   */
  @IsOptional()
  @IsBoolean({ message: 'La confirmación de la guía repetida no es válida' })
  confirmDuplicateGuide?: boolean;

  /**
   * La persona ya vio el aviso de que el peso (más de 50.000 kg) o el precio (menos de $50/qq) están muy fuera de lo
   * habitual y confirmó que están bien. Sin esto, el servidor responde 409 con el aviso (código VALOR_INUSUAL).
   */
  @IsOptional()
  @IsBoolean({ message: 'La confirmación del valor inusual no es válida' })
  confirmUnusual?: boolean;

  /**
   * Entrega en consignación (se le paga al proveedor después de venderla). Es una marca para las
   * listas y el informe: no cambia las reglas de liquidar.
   */
  @IsOptional()
  @IsBoolean({ message: 'El dato «consignación» no es válido' })
  consigned?: boolean;

  /** Calidad del cacao recibido: es obligatoria y debe ser de la empresa. */
  @IsInt({ message: 'Selecciona la calidad del cacao' })
  qualityId: number;

  @IsOptional()
  @IsInt({ message: 'El lote no es válido' })
  lotId?: number;

  // ─── Datos del ticket de pesaje (todos opcionales) ───

  /** Número del ticket que imprimió la báscula o el comprobante de pesaje. Único por empresa. */
  @IsOptional()
  @Transform(textoOpcional)
  @IsString({ message: 'El número de ticket debe ser un texto' })
  @MaxLength(40, {
    message: 'El número de ticket admite como máximo 40 caracteres',
  })
  ticketNumber?: string;

  /** Cómo se pesó: BULTOS o BASCULA. */
  @IsOptional()
  @IsIn(PERFILES_PESAJE, { message: 'El perfil de pesaje no es válido' })
  weighingProfile?: (typeof PERFILES_PESAJE)[number];

  /**
   * Punto de acopio donde se recibió la entrega. Es obligatorio apenas la empresa tiene algún
   * punto activo; mientras no tenga ninguno, no se pide.
   */
  @IsOptional()
  @IsInt({ message: 'Selecciona el punto de acopio' })
  puntoId?: number;

  /** Quién transportó la entrega. */
  @IsOptional()
  @Transform(textoOpcional)
  @IsString({ message: 'El nombre del chofer debe ser un texto' })
  @MaxLength(80, {
    message: 'El nombre del chofer admite como máximo 80 caracteres',
  })
  driverName?: string;

  /** Placa del vehículo; se guarda en mayúsculas y sin espacios en los extremos. */
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    const t = textoOpcional({ value });
    return typeof t === 'string' ? t.toUpperCase() : t;
  })
  @IsString({ message: 'La placa debe ser un texto' })
  @MaxLength(15, { message: 'La placa admite como máximo 15 caracteres' })
  vehiclePlate?: string;
}
