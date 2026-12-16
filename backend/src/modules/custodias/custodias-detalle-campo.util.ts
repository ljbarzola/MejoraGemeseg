/**
 * M-087 (2026-12-15): el celular del custodio no debe tener el detalle del viaje (ruta, contenedor, hora de salida)
 * mucho antes de salir. La empresa elige desde cuántas horas antes se muestra (por defecto 2; 0 = siempre visible).
 * Solo aplica a un viaje que aún no salió (LISTO_PARA_CUSTODIAR) y que tiene hora de salida programada.
 */
export const HORAS_DETALLE_CAMPO_DEFECTO = 2;
export const HORAS_DETALLE_CAMPO_MAX = 72;

/** Horas válidas (entero de 0 a 72) o null si lo guardado/recibido no sirve. */
export function horasDetalleValidas(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isInteger(valor) && valor >= 0 && valor <= HORAS_DETALLE_CAMPO_MAX
    ? valor
    : null;
}

/** Segundos que faltan para que el celular pueda ver el detalle; 0 o menos = ya se ve. */
export function segundosParaVerDetalle(
  estado: string,
  salida: Date | null | undefined,
  horas: number,
  ahora: Date = new Date(),
): number {
  if (estado !== 'LISTO_PARA_CUSTODIAR' || horas <= 0 || !salida) return 0;
  const desde = salida.getTime() - horas * 3_600_000;
  return Math.max(0, Math.ceil((desde - ahora.getTime()) / 1000));
}

/** ¿Hay que esconder el detalle del viaje en el celular? */
export const detalleOculto = (
  estado: string,
  salida: Date | null | undefined,
  horas: number,
  ahora: Date = new Date(),
): boolean => segundosParaVerDetalle(estado, salida, horas, ahora) > 0;
