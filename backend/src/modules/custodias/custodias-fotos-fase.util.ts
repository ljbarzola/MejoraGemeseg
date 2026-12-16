/**
 * Las fotos de un viaje se muestran en tres tandas: salida, ruta y llegada (M-090, 2026-12-15). La copia del
 * frontend vive en `frontend/src/utils/fasesFotos.ts`: si cambia una, cambia la otra.
 *  - SALIDA: la foto de la salida, de la carga y de los sellos (se toman al cargar y salir).
 *  - LLEGADA: la foto de la llegada.
 *  - RUTA: puntos de control, novedades y marcaciones.
 *  - «Otras fotos» (LIBRE): según la hora: antes de la salida, de salida; desde la llegada, de llegada; el resto, de ruta.
 */
export type FaseFoto = 'SALIDA' | 'RUTA' | 'LLEGADA';

export const FASES_FOTO: FaseFoto[] = ['SALIDA', 'RUTA', 'LLEGADA'];
export const ETIQUETA_FASE_FOTO: Record<FaseFoto, string> = {
  SALIDA: 'Fotos de salida',
  RUTA: 'Fotos de ruta',
  LLEGADA: 'Fotos de llegada',
};

export function faseDeFoto(
  momento: string,
  tomadaEn: Date | string,
  salidaEn?: Date | string | null,
  llegadaEn?: Date | string | null,
): FaseFoto {
  if (momento === 'SALIDA' || momento === 'CARGA' || momento === 'SELLO') return 'SALIDA';
  if (momento === 'LLEGADA') return 'LLEGADA';
  if (momento === 'PUNTO' || momento === 'NOVEDAD' || momento === 'MARCACION') return 'RUTA';
  const t = new Date(tomadaEn).getTime();
  if (salidaEn && t < new Date(salidaEn).getTime()) return 'SALIDA';
  if (llegadaEn && t >= new Date(llegadaEn).getTime()) return 'LLEGADA';
  return 'RUTA';
}
