/**
 * Panel «Pendientes y recomendaciones» (M-055, 2026-12-15): forma COMÚN para cualquier módulo. Cada módulo arma su lista con reglas
 * fijas (sin IA) y la pantalla la dibuja con `components/common/PanelPendientes.tsx`. Para sumarlo a otro módulo: un servicio que
 * devuelva `Pendiente[]` con `crearPendiente(...)` y `ordenarPendientes(...)`, un endpoint, y el componente con esa lista.
 */
export type GravedadPendiente = 'alta' | 'media' | 'baja';

export interface Pendiente {
  /** Identificador estable de la regla (p. ej. `facturas-vencidas`). */
  clave: string;
  /** Qué pasa, en una frase corta: «3 facturas vencidas». */
  titulo: string;
  /** Qué hacer o por qué importa, en una frase. */
  detalle: string;
  /** Cuántos casos hay (0 = la regla no aplica y no se muestra). */
  cantidad: number;
  /** Dinero involucrado, si aplica. */
  monto?: number;
  gravedad: GravedadPendiente;
  /** Ruta de la app donde se resuelve (con sus filtros en la URL). */
  enlace: string;
  /** Texto del botón que lleva a la solución: «Ver facturas». */
  accion: string;
}

const PESO: Record<GravedadPendiente, number> = { alta: 0, media: 1, baja: 2 };

/** Quita las reglas sin casos y deja primero lo más grave (y, dentro de cada gravedad, lo de más dinero o más casos). */
export function ordenarPendientes(lista: Pendiente[]): Pendiente[] {
  return lista
    .filter((p) => p.cantidad > 0)
    .sort((a, b) => PESO[a.gravedad] - PESO[b.gravedad] || (b.monto ?? 0) - (a.monto ?? 0) || b.cantidad - a.cantidad);
}

/** «1 factura vencida» / «3 facturas vencidas»: concuerda el número con el texto. */
export const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
