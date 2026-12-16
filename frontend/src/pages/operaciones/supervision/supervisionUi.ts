import type { EstadoUbicacion } from '../../../types/supervision';

/** Mensaje corto y entendible de un error de la API (nunca texto técnico). */
export function mensajeErrorSupervision(err: unknown, porDefecto: string): string {
  const e = err as { response?: { status?: number; data?: { message?: unknown } } };
  const m = e?.response?.data?.message;
  if (typeof m === 'string' && m.trim() && m.length < 300) return m;
  if (Array.isArray(m) && typeof m[0] === 'string' && m[0].length < 300) return m[0];
  if (e?.response?.status === 403) return 'No tienes permiso para hacer esto.';
  return porDefecto;
}

export const fechaCorta = (iso: string) => iso.split('-').reverse().slice(0, 2).join('/');
export const fechaLarga = (iso: string) => iso.split('-').reverse().join('/');

export const UBICACION_ESTILO: Record<EstadoUbicacion, { texto: string; fondo: string; color: string }> = {
  DENTRO: { texto: 'En el puesto', fondo: '#c6f6d5', color: '#276749' },
  FUERA: { texto: 'Fuera del puesto', fondo: '#fed7d7', color: '#c53030' },
  SIN_REFERENCIA: { texto: 'Ubicación tomada', fondo: '#bee3f8', color: '#2c5282' },
  SIN_UBICACION: { texto: 'Sin ubicación', fondo: '#edf2f7', color: '#4a5568' },
};
