import { lotesDeCaducidad } from './inventario.util';

/**
 * Lotes de lo que caduca (chalecos…) al ENTREGAR (Inventario UX, 2026-12-15).
 *
 * Decisión: no hay una tabla de lotes. Un lote es la fecha de caducidad (`vence`) de una entrada. Para saber de qué lote sale
 * lo que se entrega, el movimiento de ENTREGA guarda el `vence` del lote elegido en su propia columna `InvMovimiento.vence`
 * (la misma que usan las entradas). La devolución o la baja de quien lo tiene guarda el `vence` del lote que le queda más
 * viejo, así se sabe qué lote vuelve. Todo se calcula desde los movimientos; no hay saldo escrito.
 */
export interface MovLote {
  tipo: string;
  cantidad: number;
  /** Fecha del movimiento (AAAA-MM-DD). */
  fecha: string;
  /** Caducidad del lote (AAAA-MM-DD) cuando el movimiento la trae. */
  vence: string | null;
  /** Clave de tenedor (guardia o puesto); null si es de la bodega. */
  tenedor: string | null;
}

export interface LoteBodega {
  vence: string;
  /** Cuántas unidades de este lote existen (en el rastrillo y entregadas). */
  existentes: number;
  /** Cuántas están en el rastrillo y se pueden entregar. */
  disponible: number;
}

/** Lotes del artículo con lo que queda en el rastrillo de cada uno, del que vence antes al que vence después. */
export function lotesEnBodega(movs: MovLote[], vidaUtilMeses: number | null): LoteBodega[] {
  const entradas = movs
    .filter((m) => m.tipo === 'ENTRADA')
    .map((m) => ({ fecha: m.fecha, cantidad: m.cantidad, vence: m.vence }));
  const salidas = movs.reduce((n, m) => n + (m.tipo === 'BAJA' ? m.cantidad : m.tipo === 'AJUSTE' && m.cantidad < 0 ? -m.cantidad : 0), 0);
  const porFecha = new Map<string, number>();
  for (const l of lotesDeCaducidad(entradas, salidas, vidaUtilMeses)) porFecha.set(l.vence, (porFecha.get(l.vence) ?? 0) + l.cantidad);

  // Lo que está fuera del rastrillo, por lote: entregas menos devoluciones y bajas de quien lo tenía.
  const fuera = new Map<string, number>();
  let sinLote = 0;
  for (const m of movs) {
    if (m.tipo === 'ENTREGA') {
      if (m.vence) fuera.set(m.vence, (fuera.get(m.vence) ?? 0) + m.cantidad);
      else sinLote += m.cantidad;
    } else if (m.tipo === 'DEVOLUCION' || (m.tipo === 'BAJA' && m.tenedor)) {
      if (m.vence) fuera.set(m.vence, (fuera.get(m.vence) ?? 0) - m.cantidad);
      else sinLote -= m.cantidad;
    }
  }
  const lotes = [...porFecha.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([vence, existentes]) => ({ vence, existentes, disponible: Math.max(0, existentes - Math.max(0, fuera.get(vence) ?? 0)) }));
  // Lo entregado sin lote (antes de existir esta función) se supone tomado de los lotes que vencen antes.
  let pendiente = Math.max(0, sinLote);
  for (const l of lotes) {
    const quitar = Math.min(l.disponible, pendiente);
    l.disponible -= quitar;
    pendiente -= quitar;
  }
  return lotes;
}

/** Lo que tiene una persona o un puesto, por lote (solo lo entregado con lote), del que vence antes al que vence después. */
export function lotesDeTenedor(movs: MovLote[], tenedor: string): { vence: string; cantidad: number }[] {
  const mapa = new Map<string, number>();
  for (const m of movs) {
    if (m.tenedor !== tenedor || !m.vence) continue;
    if (m.tipo === 'ENTREGA') mapa.set(m.vence, (mapa.get(m.vence) ?? 0) + m.cantidad);
    else if (m.tipo === 'DEVOLUCION' || m.tipo === 'BAJA') mapa.set(m.vence, (mapa.get(m.vence) ?? 0) - m.cantidad);
  }
  return [...mapa.entries()]
    .filter(([, c]) => c > 0)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([vence, cantidad]) => ({ vence, cantidad }));
}

