import type { ContratoComercial } from '../services/ventas.service';
import { dineroEnLetras } from './numeroEnLetras';

/**
 * Datos del contrato que un campo de la plantilla puede traer solo al elegir el contrato en «Nuevo documento».
 * Se guardan en `clientFieldKey` con el prefijo «contrato:» (esa columna ya existía para los datos del cliente;
 * así no hace falta tocar la base).
 */
export const CAMPOS_CONTRATO = [
  { key: 'contrato:servicios', label: 'Servicios contratados' },
  { key: 'contrato:valorMensual', label: 'Valor mensual (número)' },
  { key: 'contrato:valorMensualLetras', label: 'Valor mensual en letras (UN MIL DOSCIENTOS… 00/100 DÓLARES…)' },
  { key: 'contrato:valorTotal', label: 'Valor total de la venta (número)' },
  { key: 'contrato:valorTotalLetras', label: 'Valor total de la venta en letras' },
  { key: 'contrato:fechaInicio', label: 'Fecha de inicio' },
  { key: 'contrato:fechaFin', label: 'Fecha de fin' },
] as const;

export const esCampoContrato = (key?: string | null): boolean => !!key && key.startsWith('contrato:');

/** Texto sin mayúsculas, tildes, signos ni espacios repetidos: «Contrato.Valor Mensual del Servicio(letras)» → «contrato valor mensual del servicio letras». */
const sinAcentos = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Dato del contrato al que corresponde un campo de la plantilla. Manda la configuración explícita (`clientFieldKey`);
 * si el campo no tiene ninguna, se reconoce por el nombre de la variable o su etiqueta (las plantillas hechas antes de
 * existir «Datos del contrato» no traen la clave). Misma regla en el backend (`documento-formato.util.ts`).
 */
export function claveContratoDe(f: { variableName?: string | null; label?: string | null; fieldType?: string | null; clientFieldKey?: string | null; isClientField?: boolean }): string | null {
  if (f.clientFieldKey) return esCampoContrato(f.clientFieldKey) ? f.clientFieldKey : null;
  if (f.isClientField || f.fieldType === 'TABLE' || f.fieldType === 'CONTRACT_NUMBER' || f.fieldType === 'CHECKBOX') return null;
  for (const texto of [f.variableName, f.label]) {
    const t = sinAcentos(texto ?? '');
    if (!t) continue;
    if (/\bservicios? contratados?\b/.test(t)) return 'contrato:servicios';
    if (/\bletras\b/.test(t) && /\b(valor|monto|precio|canon|cuota|mensual|total)\b/.test(t)) {
      return /\bmensual\b/.test(t) || !/\b(total|venta)\b/.test(t) ? 'contrato:valorMensualLetras' : 'contrato:valorTotalLetras';
    }
    if (/\b(valor|monto|canon|cuota)\b.*\bmensual\b|\bmensual\b.*\b(valor|monto|canon|cuota)\b/.test(t)) return 'contrato:valorMensual';
    if (/\b(valor|monto)\b.*\b(total|venta)\b/.test(t)) return 'contrato:valorTotal';
    if (/\bfecha\b.*\b(inicio|comienzo)\b/.test(t)) return 'contrato:fechaInicio';
    if (/\bfecha\b.*\b(fin|finalizacion|vencimiento|termino|terminacion)\b/.test(t)) return 'contrato:fechaFin';
  }
  return null;
}

const dia = (v?: string | null) => (v ? v.slice(0, 10) : '');

/** Valor de un dato del contrato para un campo de la plantilla. Los servicios van como lista. */
export function valorDeContrato(key: string, c: ContratoComercial): string | string[] {
  switch (key) {
    case 'contrato:servicios':
      return c.services.map((s) => s.name);
    case 'contrato:valorMensual':
      return c.monthlyValue != null ? String(c.monthlyValue) : '';
    case 'contrato:valorMensualLetras':
      return dineroEnLetras(c.monthlyValue);
    case 'contrato:valorTotal':
      return c.totalValue != null ? String(c.totalValue) : '';
    case 'contrato:valorTotalLetras':
      return dineroEnLetras(c.totalValue);
    case 'contrato:fechaInicio':
      return dia(c.startDate);
    case 'contrato:fechaFin':
      return dia(c.endDate);
    default:
      return '';
  }
}

export interface CampoDelCliente {
  label: string;
  /** ENLACE = tabla que llena en la página del enlace; FIRMA = campo que completa al firmar. */
  donde: 'ENLACE' | 'FIRMA';
}

const TIPOS_AL_FIRMAR = ['CHECKBOX', 'SIGNATURE', 'INITIAL', 'TEXT', 'EMAIL', 'NUMBER', 'DATE'];

/**
 * Qué le toca completar al cliente, con la etiqueta de cada campo: las tablas (por el enlace) y los campos de firma
 * (al firmar). Un campo del cliente que ya trae valor (se autocompletó desde su ficha) no se le pide otra vez.
 * Misma regla que `camposDelCliente` del backend (`ventas-cliente-completa.util.ts`).
 */
export function camposDelCliente(
  fields: Array<{ variableName: string; label: string; fieldType: string; isClientField?: boolean }>,
  fieldValues: Record<string, unknown> = {},
): CampoDelCliente[] {
  const tieneValor = (v: unknown) => (Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && String(v).trim() !== '');
  const salida: CampoDelCliente[] = [];
  for (const f of fields) {
    if (!f.isClientField) continue;
    if (f.fieldType === 'TABLE') salida.push({ label: f.label, donde: 'ENLACE' });
    else if (TIPOS_AL_FIRMAR.includes(f.fieldType) && !tieneValor(fieldValues[f.variableName])) salida.push({ label: f.label, donde: 'FIRMA' });
  }
  return salida;
}

/** «A», «A y B», «A, B y C». */
export function listaEnTexto(items: string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
}
