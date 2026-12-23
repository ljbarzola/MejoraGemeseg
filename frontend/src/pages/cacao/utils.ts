export function formatDateEc(date: string | Date): string {
  const d = new Date(date);
  const day = String(d.getUTCDate()).padStart(2, '0');
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const year = d.getUTCFullYear();
  return `${day}/${month}/${year}`;
}

export function formatMoney(n: number): string {
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Peso con separador de miles y hasta 2 decimales (mismo formato que el dinero: 1,234.5 kg). UN solo formato para todo el
 * módulo: el espacio antes de «kg» es duro (no se parte en dos líneas). Los «NN kg» no se escriben a mano.
 */
export function formatKg(n: number | null | undefined, decimales = 2): string {
  // Pesos con decimales fijos (ronda 9): «884.50 kg», no «884.5 kg», para que las sumas se vean cuadradas.
  return formatNum(n, decimales, true) + '\u00A0kg';
}

/** Cifra con separador de miles; por defecto hasta 2 decimales sin ceros de relleno. */
export function formatNum(n: number | null | undefined, decimales = 2, fijo = false): string {
  const v = Number(n) || 0;
  return v.toLocaleString('en-US', { minimumFractionDigits: fijo ? decimales : 0, maximumFractionDigits: decimales });
}

/**
 * Texto de error para mostrar al usuario. Los mensajes propios del servidor ya vienen en
 * español y cortos; el validador de Nest devuelve listas y frases técnicas en inglés
 * ("lots.0.quantity must be..."), que no se muestran tal cual.
 */
/** Mensaje de class-validator por defecto (inglés, nombres internos): no se muestra al usuario. */
const esMensajeTecnico = (m: string) => /\b(must|should|property|each value|is not|are not|allowed|exist)\b/i.test(m) || /\w+\.\d+\./.test(m);

export function apiErrorMessage(err: any, fallback: string): string {
  // El servidor responde «Forbidden resource» cuando el rol no puede hacer la acción (p. ej. un gerente que paga).
  if (err?.response?.status === 403) {
    // Si el servidor da una razón concreta («la debe aprobar un administrador», «la debe aprobar otra
    // persona»), se muestra: es más útil que el aviso genérico. El «Forbidden resource» de un rol sin
    // permiso sigue mostrándose con el mensaje de siempre.
    const razon = err?.response?.data?.message;
    if (typeof razon === 'string' && razon.trim() && !/forbidden|unauthorized/i.test(razon)) return razon;
    return 'No tienes permiso para hacer esto. Contacta a un administrador de tu empresa.';
  }
  const raw = err?.response?.data?.message;
  // Una lista de mensajes del validador: se muestran los que escribió el DTO en español (dicen qué campo falla y el
  // límite); los técnicos en inglés se descartan. Si no queda ninguno, el texto de cada pantalla.
  const lista: unknown[] = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  const propios = [...new Set(lista.filter((m): m is string => typeof m === 'string' && m.trim() !== '' && !esMensajeTecnico(m)))];
  // El aviso genérico del servidor («Hay datos no válidos… contacta a Sistemas») no ayuda: vale más el de cada pantalla.
  if (propios.length === 0 || (propios.length === 1 && /^Hay datos no válidos/i.test(propios[0]))) return fallback;
  return propios.slice(0, 3).join('. ');
}

export interface EstadoVisual {
  label: string;
  /** Tono de la pastilla `<Estado>` (ui.tsx). */
  tono: 'neutro' | 'espera' | 'info' | 'ok' | 'alerta' | 'naranja' | 'morado';
  bg: string;
  color: string;
}

/** Estados de una liquidación: PENDING (por aprobar) → APPROVED → PAID; REJECTED y CANCELLED. */
export function estadoLiquidacion(status: string): EstadoVisual {
  switch (status) {
    case 'APPROVED': return { tono: 'info', label: 'Aprobada', bg: '#bee3f8', color: '#2b6cb0' };
    case 'PAID': return { tono: 'ok', label: 'Pagada', bg: '#c6f6d5', color: '#276749' };
    case 'REJECTED': return { tono: 'alerta', label: 'Rechazada', bg: '#fed7d7', color: '#9b2c2c' };
    case 'CANCELLED': return { tono: 'neutro', label: 'Anulada', bg: '#e2e8f0', color: '#4a5568' };
    default: return { tono: 'espera', label: 'Por aprobar', bg: '#fefcbf', color: '#975a16' };
  }
}

/** Estados de una cuenta por pagar o por cobrar. */
export function estadoCuenta(status: string): EstadoVisual {
  switch (status) {
    case 'PAID':
    case 'RECEIVED': return { tono: 'ok', label: status === 'PAID' ? 'Pagada' : 'Cobrada', bg: '#c6f6d5', color: '#276749' };
    case 'PARTIAL': return { tono: 'info', label: 'Parcial', bg: '#fefcbf', color: '#975a16' };
    case 'CANCELLED': return { tono: 'neutro', label: 'Anulada', bg: '#e2e8f0', color: '#4a5568' };
    default: return { tono: 'espera', label: 'Pendiente', bg: '#fed7d7', color: '#9b2c2c' };
  }
}

export const PAYMENT_METHOD_LABEL: Record<string, string> = {
  TRANSFER: 'Transferencia',
  CASH: 'Efectivo',
  CHECK: 'Cheque',
  // Solo en la forma de pago prevista de una liquidación: la parte que se deja a plazo.
  CREDIT: 'Crédito',
};

/**
 * Descuento de peso que se le paga menos al proveedor (humedad + impurezas + calificación medidas en los tickets
 * del lote, ponderado por peso neto), en %. Mismo cálculo que el servidor usa para «Inventario valorado» y para
 * pre-llenar la liquidación. Sin tickets medidos, 0.
 */
export function descuentoMedidoPct(receptions: { netWeight: number; humidity?: number | null; impurities?: number | null; calificacionPct?: number | null; voidedAt?: string | null }[] | null | undefined): number {
  const medidas = (receptions ?? []).filter((r) => !r.voidedAt && Number.isFinite(r.humidity) && Number.isFinite(r.impurities));
  const total = medidas.reduce((s, r) => s + r.netWeight, 0);
  if (total <= 0) return 0;
  const pond = (f: (r: (typeof medidas)[number]) => number) => Math.round((medidas.reduce((s, r) => s + f(r) * r.netWeight, 0) / total) * 100) / 100;
  const pct = pond((r) => Number(r.humidity)) + pond((r) => Number(r.impurities)) + pond((r) => Number(r.calificacionPct ?? 0));
  return Math.min(Math.max(pct, 0), 100);
}

/**
 * Valor de lo que queda del lote. Fuente única (2026-12-21): el servidor manda `valorActual` = lo liquidado según la
 * liquidación + lo no liquidado a valor provisional (peso menos descuentos medidos, por el precio). Sin ese dato
 * (respuesta vieja) se calcula lo provisional aquí.
 */
export function valorPagableLote(l: { netWeight: number; averageCost: number; receptions?: any[] | null; valorActual?: number | null }): number {
  if (typeof l.valorActual === 'number') return l.valorActual;
  return l.netWeight * (1 - descuentoMedidoPct(l.receptions) / 100) * l.averageCost;
}

/**
 * Rótulo del valor del inventario cuando hay kilos sin precio (ronda 8): el valor NO los cuenta y debe decirlo igual
 * en el panel, en Lotes y en Reportes. Ej.: «sin contar 40,490 kg sin precio».
 */
/** Kárdex de un lote sin precio (ronda 8): «Sin precio» en vez de «$0.0000», y «—» en los valores. */
export const unitarioKardex = (unitario: number): string => (unitario > 0 ? formatUnitario(unitario) : 'Sin precio');
export const valorKardex = (valor: number, unitario: number): string => (unitario > 0 ? formatMoney(valor) : '—');

export function textoSinPrecio(kgSinPrecio: number): string {
  return `sin contar ${formatKg(kgSinPrecio)} sin precio`;
}

/** Cómo se rotula el valor del lote: pagado según liquidación, en parte, o provisional. */
export function rotuloValorLote(estado?: string | null, enAprobacion?: boolean): string {
  // Una liquidación «Por aprobar» todavía no es definitiva: el valor puede cambiar si se rechaza.
  if (estado === 'LIQUIDADO') return enAprobacion ? 'En aprobación: según la liquidación, que todavía no está aprobada' : 'Según la liquidación';
  if (estado === 'PARCIAL') return enAprobacion ? 'En parte según una liquidación por aprobar; el resto provisional' : 'En parte según la liquidación; el resto provisional';
  return 'Provisional: aún sin liquidar (peso menos descuentos medidos, por el precio)';
}

/**
 * Ganancia sobre costo en %: (venta ÷ costo − 1) × 100, con un decimal. ÚNICA fórmula (2026-12-22), la misma que
 * `common/ganancia.util.ts` del servidor: formulario y detalle de embarque, lista, panel y Reportes dan la misma cifra.
 */
export function gananciaSobreCosto(venta: number, costo: number): number {
  return costo > 0 ? Math.round(((venta / costo - 1) * 100 + Number.EPSILON) * 10) / 10 : 0;
}

/** Redondeo al centavo, el único que usan los montos de Cacao. */
export const alCentavo = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Costo o precio unitario por kg con 4 decimales (ronda 7): kg × unitario mostrado = total al centavo. */
export function formatUnitario(n: number | null | undefined): string {
  return '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
}

/** Hoy en Ecuador (UTC−5) como `AAAA-MM-DD`: la fecha que propone el selector al registrar un pago. */
export const hoyLocal = (): string => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);
