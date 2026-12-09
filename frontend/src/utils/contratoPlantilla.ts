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
