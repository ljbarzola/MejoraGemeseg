/**
 * Las fotos de un viaje se muestran en tres tandas: salida, ruta y llegada (M-090). Copia del backend
 * (`custodias-fotos-fase.util.ts`): si cambia una, cambia la otra.
 */
export type FaseFoto = 'SALIDA' | 'RUTA' | 'LLEGADA';

export const FASES_FOTO: FaseFoto[] = ['SALIDA', 'RUTA', 'LLEGADA'];
export const ETIQUETA_FASE_FOTO: Record<FaseFoto, string> = {
  SALIDA: 'Fotos de salida',
  RUTA: 'Fotos de ruta',
  LLEGADA: 'Fotos de llegada',
};

export function faseDeFoto(momento: string, tomadaEn: string, salidaEn?: string | null, llegadaEn?: string | null): FaseFoto {
  if (momento === 'SALIDA' || momento === 'CARGA' || momento === 'SELLO') return 'SALIDA';
  if (momento === 'LLEGADA') return 'LLEGADA';
  if (momento === 'PUNTO' || momento === 'NOVEDAD' || momento === 'MARCACION') return 'RUTA';
  const t = new Date(tomadaEn).getTime();
  if (salidaEn && t < new Date(salidaEn).getTime()) return 'SALIDA';
  if (llegadaEn && t >= new Date(llegadaEn).getTime()) return 'LLEGADA';
  return 'RUTA';
}
