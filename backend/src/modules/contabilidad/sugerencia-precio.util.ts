/**
 * Borrador de precio de un viaje sin precio (2026-12-30), en este orden: la cotización de Ventas de ese cliente, el último
 * precio facturado a ese cliente por la misma ruta y tipo, y el último de esa ruta a cualquier cliente. Siempre dice de
 * dónde sale; nunca guarda nada: Contabilidad lo confirma o lo cambia.
 */
export interface Sugerencia {
  monto: number;
  origen: 'COTIZACION' | 'CLIENTE' | 'RUTA' | 'COTIZADOR';
  /** Frase completa (va a la bitácora al confirmar y es el respaldo de la pantalla). */
  texto: string;
  /** Solo de una cotización (2026-12-30): sus datos por separado para que la pantalla agrupe y muestre las líneas. */
  cotizacion?: {
    numero: string; fecha: string; descripcion: string; porDia?: { dias: number; tarifa: number };
    /** Trazabilidad (2026-12-30): qué cotización, de qué cliente y de qué oportunidad, para que se vea qué registro es. */
    quoteId?: number; cliente?: string; oportunidad?: { id: number; titulo: string } | null;
    /** Línea del cotizador hecha sin tipo de custodia: hay que revisarla. */
    aviso?: string;
  };
  /** Solo del historial: la factura de la que sale el precio. */
  factura?: { numero: string; fecha: string; id?: number };
  /** Solo del historial: el viaje cuyo precio se toma. */
  viaje?: { id: number; numeroGuia: string };
  /** Parámetros del cotizador con que se calculó ese precio (línea del Cotizador de custodia o cálculo de Contabilidad). */
  entrada?: unknown;
  /** Solo del cotizador: lo que va como «adicionales» (segunda línea de la factura); monto = solo el viaje. */
  adicionales?: { monto: number; detalle: string };
  /** Solo del cálculo automático con el cotizador: resumen de los datos usados. */
  detalle?: string;
  /** Solo del cálculo automático: de dónde salen km y origen, y el desglose del cálculo (para mostrar «por qué»). */
  automatico?: {
    fuenteKm: string;
    origenFuente: string;
    notas?: Record<string, string>;
    conceptos: { clave: string; concepto: string; unidades: number; costoUnitario: number; total: number }[];
    imprevistosPct: number; imprevistos: number; costoDirecto: number; margenPct: number; utilidad: number;
    baseImprevistos?: number;
    /** El mismo cálculo sin los adicionales (solo si hay adicionales). */
    viaje?: {
      conceptos: { clave: string; concepto: string; unidades: number; costoUnitario: number; total: number }[];
      imprevistosPct: number; imprevistos: number; costoDirecto: number; margenPct: number; utilidad: number; precioSinIva: number;
      baseImprevistos?: number;
    };
  };
}

export interface ViajeRuta {
  clienteId: number | null;
  tipo: string;
  ciudadSalida: string | null;
  ciudadLlegada: string | null;
  /** Días calendario que duró el viaje (mínimo 1), para las líneas «por día». */
  dias?: number;
}

export interface PrecioFacturado {
  clienteId: number | null;
  tipo: string;
  ciudadSalida: string | null;
  ciudadLlegada: string | null;
  precio: number;
  factura: string;
  /** dd/mm/aaaa */
  fecha: string;
  facturaId?: number;
  custodiaId?: number;
  numeroGuia?: string;
  /** Parámetros del cotizador guardados con ese precio, si se calculó con él. */
  entrada?: unknown;
}

/** Una línea de una cotización de ese cliente (del catálogo, del kit o del cotizador de custodia). */
export interface LineaCotizada {
  clienteId: number;
  cotizacion: string;
  fecha: string;
  descripcion: string;
  precio: number;
  quoteId?: number;
  cliente?: string;
  oportunidad?: { id: number; titulo: string } | null;
  /** Solo las líneas hechas con el Cotizador de custodia: sus parámetros. */
  entrada?: unknown;
}

const llano = (s: string | null | undefined) =>
  (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const dinero = (n: number) => `$${n.toFixed(2)}`;

export const esDeCustodia = (descripcion: string) => /custodi|escolta|\bvip\b|seguridad personal/.test(llano(descripcion));

/**
 * Palabras con que una línea de cotización nombra cada tipo de custodia (2026-12-30, Leidy: «el tipo es lo principal»).
 * Los tipos son el enum CustodiaType del esquema (HACIENDA, PUERTO, VIP): no hay tipos creados por el usuario en la
 * configuración de Custodias, así que la lista sigue al enum. «Custodia móvil» sola no dice el tipo: no cuenta.
 */
export const PALABRAS_TIPO: Record<string, RegExp> = {
  // «Escolta» no cuenta: se usa igual para camiones que para personas.
  VIP: /\bvip\b|ejecutiv|seguridad personal/,
  // «Puerto Bolívar», «Puerto López»… son ciudades, no el servicio de contenedores.
  PUERTO: /contenedor|naviera|\bpuertos?\b(?! (bolivar|lopez|ayora|baquerizo|villamil|quito|inca|el carmen|el morro|francisco))/,
  HACIENDA: /hacienda|finca|flota|bananer/,
};

/** Tipos que nombra una línea, sin contar las ciudades del viaje (que pueden contener «puerto»). */
export function tiposDeLinea(descripcion: string, ciudades: (string | null | undefined)[] = []): string[] {
  let t = llano(descripcion);
  for (const c of ciudades.map(llano).filter(Boolean)) t = t.split(c).join(' ');
  return Object.keys(PALABRAS_TIPO).filter((k) => PALABRAS_TIPO[k].test(t));
}

export const AVISO_SIN_TIPO = 'Sin tipo en la cotización: revísalo';

/** Lo que guarda una línea del Cotizador de custodia y sirve para reconocerla. */
type DatosLinea = { tipo?: string; origen?: string; destino?: string } | undefined;

/**
 * Cuánto sirve una línea para este viaje; puntos 0 = no sirve. Primero el tipo, obligatorio y sin mezcla: el que guarda la
 * línea del cotizador o, en las demás, el que nombra su texto (una custodia de hacienda nunca toma un precio VIP). Solo
 * entre esas se mira la ruta: sin la ciudad de llegada no se sugiere (casi todo sale de las mismas ciudades) y la de salida
 * suma. Las líneas del cotizador sin tipo (anteriores) solo valen si coinciden salida y llegada, y salen con aviso.
 */
function puntos(v: ViajeRuta, c: LineaCotizada): { p: number; sinTipo: boolean } {
  const datos = c.entrada as DatosLinea;
  const no = { p: 0, sinTipo: false };
  const tipos = datos?.tipo ? [datos.tipo] : tiposDeLinea(c.descripcion, [v.ciudadSalida, v.ciudadLlegada]);
  const sinTipo = !!datos && tipos.length === 0;
  if (!sinTipo && (tipos.length !== 1 || tipos[0] !== v.tipo)) return no;
  const t = llano([c.descripcion, datos?.origen, datos?.destino].filter(Boolean).join(' '));
  const salida = llano(v.ciudadSalida);
  const llegada = llano(v.ciudadLlegada);
  if (!llegada || !t.includes(llegada)) return no;
  const conSalida = !!salida && t.includes(salida);
  if (sinTipo) return conSalida ? { p: 1, sinTipo } : no;
  return { p: 2 + (conSalida ? 2 : 0), sinTipo };
}

export function sugerenciasDe(v: ViajeRuta, historial: PrecioFacturado[], cotizadas: LineaCotizada[]): Sugerencia[] {
  const res: Sugerencia[] = cotizadas
    .filter((c) => c.clienteId === v.clienteId && c.precio > 0 && esDeCustodia(c.descripcion))
    .map((c) => ({ c, ...puntos(v, c) }))
    .filter((x) => x.p > 0)
    .sort((a, b) => b.p - a.p) // estable: entre iguales queda primero la cotización más reciente
    .slice(0, 5)
    .map(({ c, sinTipo }) => {
      const porDia = /por dia|diari|x dia|\/ ?dia/.test(llano(c.descripcion));
      const dias = v.dias ?? 1;
      const monto = Math.round(c.precio * (porDia ? dias : 1) * 100) / 100;
      const calculo = porDia ? ` (${dias} ${dias === 1 ? 'día' : 'días'} × ${dinero(c.precio)})` : '';
      return {
        monto,
        origen: 'COTIZACION' as const,
        texto: `Según la cotización ${c.cotizacion} del ${c.fecha}: ${c.descripcion}, ${dinero(monto)}${calculo}${sinTipo ? `. ${AVISO_SIN_TIPO}` : ''}`,
        cotizacion: {
          numero: c.cotizacion, fecha: c.fecha, descripcion: c.descripcion, ...(porDia ? { porDia: { dias, tarifa: c.precio } } : {}),
          quoteId: c.quoteId, cliente: c.cliente, oportunidad: c.oportunidad ?? null,
          ...(sinTipo ? { aviso: AVISO_SIN_TIPO } : {}),
        },
        ...(c.entrada ? { entrada: c.entrada } : {}),
      };
    });

  const salida = llano(v.ciudadSalida);
  const llegada = llano(v.ciudadLlegada);
  if (!salida || !llegada) return res;
  // `historial` llega de lo más reciente a lo más antiguo.
  const deRuta = historial.filter((h) => h.tipo === v.tipo && llano(h.ciudadSalida) === salida && llano(h.ciudadLlegada) === llegada);
  const delCliente = v.clienteId ? deRuta.find((h) => h.clienteId === v.clienteId) : undefined;
  const h = delCliente ?? deRuta[0];
  if (h) {
    res.push({
      monto: h.precio,
      origen: delCliente ? 'CLIENTE' : 'RUTA',
      texto: `${delCliente ? 'Último precio a este cliente' : 'Referencia de la ruta'}: ${dinero(h.precio)}${h.numeroGuia ? ` (viaje ${h.numeroGuia})` : ''}, factura ${h.factura}, ${h.fecha}`,
      factura: { numero: h.factura, fecha: h.fecha, ...(h.facturaId ? { id: h.facturaId } : {}) },
      ...(h.custodiaId && h.numeroGuia ? { viaje: { id: h.custodiaId, numeroGuia: h.numeroGuia } } : {}),
      ...(h.entrada ? { entrada: h.entrada } : {}),
    });
  }
  return res;
}
