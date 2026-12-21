/**
 * Quita el dinero de una respuesta de Cacao para quien no tiene el permiso «Cacao · Pagos y cobros»
 * (CACAO_PAGOS): quien opera la báscula ve pesos, calidades y proveedores, pero ningún costo, precio,
 * valor ni margen. Se aplica en el SERVIDOR (no solo en la pantalla) con `CacaoSinDineroInterceptor`.
 *
 * Es un recorrido por claves: sirve aunque el dinero venga anidado (el lote dentro de una recepción,
 * dentro de un embarque, etc.). Solo recorre objetos planos y listas: fechas, buffers y archivos pasan
 * intactos.
 */
export const CLAVES_DE_DINERO = new Set([
  // Lotes y recepciones
  'averageCost',
  'differential',
  'provisionalPrice',
  // Valor real del lote (valor-lote.util): solo quien maneja dinero
  'valorActual',
  'valorRecibido',
  'costoKgReal',
  'valorLiquidado',
  // Kárdex
  'unitCost',
  'totalCost',
  'balanceCost',
  // Embarques
  'salePrice',
  'salePricePerKg',
  'saleAmount',
  'margin',
  'receivable',
  // Fijaciones de precio que cuelgan del lote
  'priceFixings',
  // Calidades y ajustes
  'fixedPrice',
  'minPrice',
  'maxPrice',
  'precioIce',
  'montoAprobacionAdmin',
  'pagosRequierenAutorizacion',
  // Proveedores: saldo de anticipos y datos bancarios (a dónde se les paga)
  'advanceBalance',
  'bank',
  'bankAccountType',
  'bankAccountNumber',
  'bankAccountHolder',
]);

const MENSAJE_PRECIO =
  'Hay un aviso sobre el precio de esta fila: revísalo con quien lleva los pagos.';

function esObjetoPlano(v: unknown): v is Record<string, unknown> {
  if (v === null || typeof v !== 'object') return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

// Campos de texto de avisos y errores (p. ej. de la importación de tickets), donde puede venir un monto.
const CLAVES_DE_AVISO = new Set(['avisos', 'errores', 'error', 'aviso', 'mensaje', 'message']);

export function quitarDinero<T>(valor: T, clave = ''): T {
  if (Array.isArray(valor)) {
    return valor.map((v) => quitarDinero(v, clave)) as unknown as T;
  }
  if (typeof valor === 'string') {
    // Un aviso con un monto escrito en el texto («se usó $4.20/kg») tampoco se muestra.
    return (CLAVES_DE_AVISO.has(clave) && /\$\s?\d/.test(valor) ? MENSAJE_PRECIO : valor) as unknown as T;
  }
  if (esObjetoPlano(valor)) {
    const salida: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(valor)) {
      if (CLAVES_DE_DINERO.has(k)) continue;
      salida[k] = quitarDinero(v, k);
    }
    return salida as T;
  }
  return valor;
}
