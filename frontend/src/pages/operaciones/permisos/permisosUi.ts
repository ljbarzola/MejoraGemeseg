import type { EstadoFila, NivelProvincia } from '../../../types/permisos';
import { fechaCorta } from '../../../utils/bitacoras';

export { mensajeError } from '../inventario/inventarioUi';

/** Semáforo: verde al día, amarillo vence en 90 días o menos, rojo vencido o falta, gris no vence. */
export const COLOR_ESTADO_PERMISO: Record<EstadoFila, { bg: string; fg: string }> = {
  VIGENTE: { bg: '#c6f6d5', fg: '#276749' },
  POR_VENCER: { bg: '#fefcbf', fg: '#975a16' },
  VENCIDO: { bg: '#fed7d7', fg: '#c53030' },
  SIN_VENCIMIENTO: { bg: '#e2e8f0', fg: '#4a5568' },
  SIN_FECHA: { bg: '#fefcbf', fg: '#975a16' },
  FALTA: { bg: '#fff5f5', fg: '#c53030' },
};

export const COLOR_NIVEL: Record<NivelProvincia, { bg: string; fg: string; texto: string }> = {
  ROJO: { bg: '#fed7d7', fg: '#c53030', texto: 'Falta permiso' },
  AMARILLO: { bg: '#fefcbf', fg: '#975a16', texto: 'Revisar' },
  VERDE: { bg: '#c6f6d5', fg: '#276749', texto: 'Al día' },
  GRIS: { bg: '#e2e8f0', fg: '#4a5568', texto: 'Sin provincia' },
};

export const ORDEN_ESTADO: EstadoFila[] = ['VENCIDO', 'FALTA', 'SIN_FECHA', 'POR_VENCER', 'VIGENTE', 'SIN_VENCIMIENTO'];
export const ORDEN_NIVEL: NivelProvincia[] = ['ROJO', 'AMARILLO', 'GRIS', 'VERDE'];

export const formatoFecha = (iso: string | null | undefined): string => (iso ? fechaCorta(iso) : '—');

/** «En 25 días», «Hace 12 días», «Vence hoy». */
export function textoDias(dias: number | null): string {
  if (dias === null) return '—';
  if (dias === 0) return 'Vence hoy';
  if (dias === 1) return 'Vence mañana';
  if (dias > 1) return `En ${dias} días`;
  if (dias === -1) return 'Venció ayer';
  return `Hace ${Math.abs(dias)} días`;
}
