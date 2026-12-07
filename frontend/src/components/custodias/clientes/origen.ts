import type { OrigenClienteCustodias } from '../../../services/custodiasClientes.service';

/** Cómo llegó el cliente a la lista de Custodias, con las palabras de la pantalla. */
export const ETIQUETA_ORIGEN: Record<OrigenClienteCustodias, string> = {
  MANUAL: 'Agregado por Custodias',
  VENTAS: 'Llegó de Ventas',
  VIAJE: 'Tiene viajes',
};

export const COLOR_ORIGEN: Record<OrigenClienteCustodias, { bg: string; fg: string }> = {
  MANUAL: { bg: '#e9d8fd', fg: '#6b46c1' },
  VENTAS: { bg: '#bfdbfe', fg: '#1d4ed8' },
  VIAJE: { bg: '#c6f6d5', fg: '#276749' },
};

/** Día de un viaje: «03/12/2026». Sin fecha, «—». */
export function formatoDia(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('es-EC', { day: '2-digit', month: '2-digit', year: 'numeric' });
}
