/**
 * Lógica pura de los recordatorios de cobro (sin base de datos): plantillas, días configurados y a qué «hito» le toca
 * recordatorio hoy. Un hito es el punto de la cobranza: «ANTES» (por vencer) o «D<n>» (n días después del vencimiento).
 */

export const PLANTILLA_POR_VENCER = {
  asunto: 'Recordatorio: la factura {numero} vence el {vence}',
  cuerpo:
    'Estimados {cliente},\n\n' +
    'Les recordamos que la factura {numero} por {saldo} USD vence el {vence} (faltan {dias} día(s)).\n' +
    'Adjuntamos una copia. Si ya realizaron el pago, por favor ignoren este mensaje o envíennos el comprobante.\n\n' +
    'Saludos cordiales,\n{empresa}',
};

export const PLANTILLA_VENCIDA = {
  asunto: 'Factura {numero} vencida hace {dias} día(s)',
  cuerpo:
    'Estimados {cliente},\n\n' +
    'Según nuestros registros, la factura {numero} por {saldo} USD venció el {vence} (hace {dias} día(s)) y aún tiene saldo pendiente.\n' +
    'Adjuntamos una copia. Si ya realizaron el pago, por favor envíennos el comprobante para actualizar nuestro registro.\n\n' +
    'Saludos cordiales,\n{empresa}',
};

export const VARIABLES_PLANTILLA = ['{cliente}', '{numero}', '{saldo}', '{total}', '{vence}', '{dias}', '{empresa}'];

export interface VariablesRecordatorio {
  cliente: string;
  numero: string;
  saldo: string;
  total: string;
  vence: string;
  dias: string;
  empresa: string;
}

/** Reemplaza {cliente}, {numero}… Lo que no es una variable conocida se deja tal cual. */
export function rellenarPlantilla(plantilla: string, v: VariablesRecordatorio): string {
  const texto = plantilla.replace(/\{(cliente|numero|saldo|total|vence|dias|empresa)\}/g, (_m, k: keyof VariablesRecordatorio) => v[k]);
  // «día(s)» de las plantillas: «1 día» o «3 días» según los días de la factura.
  return texto.replace(/ día\(s\)/g, Number(v.dias) === 1 ? ' día' : ' días');
}

/** «3,10,20» → [3, 10, 20] (enteros 1..365, sin repetir, de menor a mayor). Ignora lo que no es un número. */
export function parsearDiasDespues(texto: string | null | undefined): number[] {
  const dias = (texto ?? '')
    .split(/[,;\s]+/)
    .map((s) => Number(s))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 365);
  return [...new Set(dias)].sort((a, b) => a - b);
}

export interface ConfigHitos {
  diasAntes: number;
  diasDespues: number[];
}

/**
 * ¿Qué hito le toca hoy a una factura con saldo? `diasParaVencer` es negativo si ya venció.
 * - Por vencer: si faltan entre 0 y `diasAntes` días (y `diasAntes` > 0) → «ANTES».
 * - Vencida: el hito más alto que ya pasó (así, si el aviso de un día no corrió, se alcanza al siguiente).
 * Devuelve null si no toca ninguno.
 */
export function hitoDeHoy(diasParaVencer: number, cfg: ConfigHitos): string | null {
  if (diasParaVencer >= 0) return cfg.diasAntes > 0 && diasParaVencer <= cfg.diasAntes ? 'ANTES' : null;
  const atraso = -diasParaVencer;
  const pasados = cfg.diasDespues.filter((d) => d <= atraso);
  return pasados.length ? `D${pasados[pasados.length - 1]}` : null;
}

export const esCorreoValido = (s: string) => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(s);
