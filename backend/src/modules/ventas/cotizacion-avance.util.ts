// Cotización → oportunidad (2026-12-28): cuándo una cotización unida pasa la oportunidad a «Cotizada» y qué
// servicios del catálogo de Ventas se deducen de sus líneas. Funciones puras: las usan la app y
// scripts/ajustar-cotizadas.mjs (el mismo ajuste sobre los datos anteriores).

export const ETAPA_COTIZADA = 'COTIZADO';
export const ETAPA_ACEPTADA = 'ACEPTADO';
export const ETAPA_PERDIDA = 'RECHAZADO';
/** Así empieza la nota de los cambios de etapa que hace una cotización. */
export const NOTA_AUTOMATICA = 'Automático: cotización';

/**
 * Cierre que corresponde a una oportunidad ABIERTA según los estados de sus cotizaciones unidas:
 * alguna aceptada → ganada; rechazada(s) y ninguna otra viva (borrador, enviada, vista o aceptada) → perdida.
 * null = no se cierra.
 */
export function cierrePorCotizaciones(estados: string[]): typeof ETAPA_ACEPTADA | typeof ETAPA_PERDIDA | null {
  if (estados.includes('aceptada')) return ETAPA_ACEPTADA;
  if (estados.includes('rechazada') && estados.every((e) => e === 'rechazada' || e === 'vencida')) {
    return ETAPA_PERDIDA;
  }
  return null;
}

/**
 * ¿La cotización ya salió al cliente? Solo así cuenta como «Cotizada». Un borrador nunca; «enviada», «vista»,
 * «aceptada» y «rechazada» sí; «vencida» solo si llegó a tener enlace para el cliente.
 */
export function cotizacionEnviada(status: string, tieneEnlace: boolean): boolean {
  if (status === 'vencida') return tieneEnlace;
  return status === 'enviada' || status === 'vista' || status === 'aceptada' || status === 'rechazada';
}

export interface EtapaAvance {
  key: string;
  order: number;
  isFinal: boolean;
}

/** Solo avanza: abierta y en una etapa anterior a «Cotizada». Nunca retrocede ni reabre. */
export function debePasarACotizada(etapas: EtapaAvance[], actual: string | null, cerrada: boolean): boolean {
  const destino = etapas.find((e) => e.key === ETAPA_COTIZADA);
  if (!destino || cerrada) return false;
  if (!actual) return true;
  const hoy = etapas.find((e) => e.key === actual);
  return !!hoy && !hoy.isFinal && hoy.order < destino.order;
}

/** Lo que interesa de una línea de cotización: del producto del catálogo o, si no está, de la propia línea. */
export interface LineaCotizada {
  subcategory?: string | null;
  name?: string | null;
}

const normalizar = (s: unknown) =>
  (typeof s === 'string' ? s : '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** Nombre del servicio (del catálogo de fábrica) que corresponde a una línea; null si no es claro. */
function servicioDeLinea(l: LineaCotizada): string | null {
  const sub = normalizar(l.subcategory);
  const nombre = normalizar(l.name);
  const todo = `${sub} ${nombre}`;
  if (/video ?monitoreo/.test(todo)) return 'Monitoreo de Cámaras';
  if (/gps|seguimiento de vehiculo/.test(todo)) return 'Monitoreo de Vehículos';
  if (/monitoreo/.test(nombre) && /alarma/.test(nombre)) return 'Monitoreo de Alarmas';
  if (sub === 'monitoreo') return 'Monitoreo de Alarmas';
  if (/custodia vip|seguridad (personal )?vip/.test(nombre)) return 'Seguridad VIP';
  if (/custodia movil|custodio de flotas|custodia armada/.test(nombre)) return 'Custodia de Mercadería en Movimiento';
  if (/eventos:|seguridad para eventos/.test(nombre)) return 'Seguridad para Eventos';
  if (sub === 'guardia de seguridad fisica' || /(puesto|punto) .*(seguridad fisica|agentes? de seguridad)/.test(nombre))
    return 'Agentes de Seguridad';
  if (/incendio|detector de humo/.test(todo)) return 'Detección de Incendios';
  if (/cerco|energizador/.test(todo)) return 'Cerco Eléctrico';
  if (/control de acceso|video portero|biometric|cerradura/.test(todo)) return 'Control de Accesos';
  if (/^alarma/.test(sub) || /\balarma\b/.test(nombre)) return 'Alarmas de intrusión';
  if (/camara|ezviz|ptz|^(dvr|xvr|nvr)/.test(sub) || /\bcamaras?\b|\b(dvr|xvr|nvr)\b/.test(nombre))
    return 'Cámaras de Seguridad con IA';
  if (/punto de red|cableado estructurado/.test(nombre)) return 'Cableado Estructurado';
  return null;
}

/** Nombres de servicio que se deducen de las líneas, sin repetir. */
export function serviciosDeLineas(lineas: LineaCotizada[]): string[] {
  return [...new Set(lineas.map(servicioDeLinea).filter((s): s is string => s !== null))];
}

/** Ids del catálogo de la empresa (solo activos) para esos nombres; lo que la empresa no tenga se omite. */
export function idsDeServicios(nombres: string[], catalogo: { id: number; name: string }[]): number[] {
  const porNombre = new Map(catalogo.map((s) => [normalizar(s.name), s.id]));
  return nombres.map((n) => porNombre.get(normalizar(n))).filter((id): id is number => id !== undefined);
}

/** Junta cada línea de la cotización con su producto (por código). */
export function lineasCotizadas(
  items: unknown,
  productos: { code: string; subcategory: string; name: string }[],
): LineaCotizada[] {
  if (!Array.isArray(items)) return [];
  const porCodigo = new Map(productos.map((p) => [p.code, p]));
  return (items as { code?: string; subcategory?: string; description?: string }[]).map((l) => {
    const p = l?.code ? porCodigo.get(l.code) : undefined;
    return { subcategory: p?.subcategory || l?.subcategory, name: p?.name || l?.description };
  });
}
