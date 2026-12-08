/**
 * QR de los puntos de ronda. El QR lleva `GRD-R:<codigo>` y el código va impreso debajo para escribirlo a mano.
 * Se lee con `BarcodeDetector` del navegador si existe (Chrome en Android); no hay librería de QR.
 */

const PREFIJO = 'GRD-R:';
const MAX = 64;

/** Saca el código de punto de lo leído o escrito. Acepta `GRD-R:ABC123` o el código pelado. Vacío si no sirve. */
export function codigoDePuntoGuardia(texto: string): string {
  let t = (texto ?? '').trim();
  if (t.toUpperCase().startsWith(PREFIJO)) t = t.slice(PREFIJO.length).trim();
  t = t.replace(/\s+/g, '');
  if (!t || t.length > MAX) return '';
  return t.toUpperCase();
}

interface CodigoDetectado { rawValue: string }
export interface DetectorQrGuardia { detect: (fuente: CanvasImageSource) => Promise<CodigoDetectado[]> }
type ConstructorDetector = new (opciones?: { formats?: string[] }) => DetectorQrGuardia;

/** El lector de QR del navegador, o null si no hay (iPhone, Firefox, escritorio sin soporte). */
export function crearDetectorQrGuardia(): DetectorQrGuardia | null {
  const w = window as unknown as { BarcodeDetector?: ConstructorDetector };
  if (!w.BarcodeDetector) return null;
  try { return new w.BarcodeDetector({ formats: ['qr_code'] }); } catch { return null; }
}
