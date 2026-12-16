/** Funciones puras de Caja chica (sin base de datos). */
import { r2 } from '../ventas/cotizador-precios.util';

export const IVA_MOVIMIENTO = 0.15;

/** IVA y total de un gasto menor con comprobante: IVA = 15 % de la base gravada; total = bases + IVA. */
export function totalesMovimiento(subtotal15: number, subtotal0: number) {
  const iva = r2(subtotal15 * IVA_MOVIMIENTO);
  return { iva, total: r2(subtotal15 + subtotal0 + iva) };
}

/** Saldo de la caja: el fondo, más los ingresos registrados, menos lo gastado que aún no se repone. */
export const saldoCaja = (montoFondo: number, gastado: number, ingresos = 0) => r2(montoFondo + ingresos - gastado);

export const dinero = (n: number) => `$${r2(n).toFixed(2)}`;

export const ADJUNTO_TIPOS: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' };
export const ADJUNTO_MAX = 5 * 1024 * 1024;
