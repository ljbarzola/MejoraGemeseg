import { calcularCustodia, TIPOS_CUSTODIA, type EntradaCustodia, type TarifasCustodia } from '../ventas/cotizador-custodia.util';
import type { KmViaje } from './recorrido-viaje.util';
import type { Sugerencia } from './sugerencia-precio.util';

/**
 * Borrador de precio calculado solo con el cotizador (2026-12-30, Leidy: «¿y las que vienen de Custodias? Debería
 * calcularlo automáticamente y dar un borrador»). Con lo que el viaje ya sabe (tipo, salida, destino, km, personal y
 * días) se llena el mismo cotizador de Ventas y se calcula con sus tarifas: no hay fórmula propia. Si falta algo
 * imprescindible no se inventa: se dice qué falta.
 */
export interface DatosParaCotizar {
  tipo: string;
  /** Día del viaje (AAAA-MM-DD), para la tarifa de pago vigente; sin él, la de hoy. */
  fecha?: string;
  ciudadSalida: string | null;
  ciudadLlegada: string | null;
  /** «Bodega Norte (Av. Juan Tanca Marengo)», la dirección escrita del viaje o, si no hay, la ciudad. */
  origenTexto: string;
  /** De dónde sale el origen, en palabras («salida fija del cliente»…); vacío = la ciudad del viaje. */
  origenFuente: string;
  custodios: number;
  chofer: boolean;
  dias: number;
  horas: number;
  kmExtra: number | null;
  /** Horas de espera del cliente anotadas en las novedades para cobrar (se cobran con la tarifa «Espera por hora»). */
  horasEspera?: number | null;
  km: KmViaje | null;
  /** Sin km: por qué (el celular registró puntos sin moverse, o no hay ningún dato de ubicación). */
  sinKm?: string;
}

/** Ciudades de la Sierra (el resto se toma como Costa). Igual que la pantalla del cotizador de Contabilidad. */
const SIERRA = /quito|cuenca|loja|ambato|riobamba|ibarra|latacunga|tulc[aá]n|azogues|guaranda|otavalo|cayambe|sangolqu[ií]|machachi|salcedo|pujil[ií]|catamayo/i;

/** Detalle de los adicionales para la factura: «Espera 7 h; 320 km adicionales; Escolta adicional». */
export function detalleDeAdicionales(e: EntradaCustodia, nombres: string[] = []): string {
  return [
    e.horasEspera > 0 ? `Espera ${e.horasEspera} h` : '',
    e.kmAdicionales > 0 ? `${e.kmAdicionales} km adicionales` : '',
    ...nombres,
  ].filter(Boolean).join('; ');
}

export function regionDe(t: TarifasCustodia, ...ciudades: (string | null | undefined)[]): string {
  const sierra = SIERRA.test(ciudades.filter(Boolean).join(' '));
  return (t.regiones.find((r) => r.nombre.toLowerCase() === (sierra ? 'sierra' : 'costa')) ?? t.regiones[0])?.nombre ?? '';
}

/** De dónde salen los km, en palabras (pantalla y bitácora). */
export const TEXTO_FUENTE_KM: Record<KmViaje['fuente'], string> = {
  RECORRIDO: 'recorrido registrado por el celular del custodio',
  CARRETERA: 'distancia por carretera entre la salida y la llegada',
  MARCAS: 'puntos marcados en campo (en línea recta)',
  RUTA: 'ruta planificada (en línea recta)',
};

export function entradaAutomatica(d: DatosParaCotizar, t: TarifasCustodia): { entrada: EntradaCustodia; faltan: string[] } {
  const faltan: string[] = [];
  if (!d.ciudadLlegada?.trim()) faltan.push('la ciudad de llegada del viaje');
  if (!d.km) faltan.push(`los km: ${d.sinKm || 'no hay recorrido del celular ni ruta planificada: escribe los km en el cotizador'}`);
  if (d.custodios <= 0) faltan.push('los custodios asignados al viaje');
  const tipo = TIPOS_CUSTODIA.find((x) => x === d.tipo);
  const entrada: EntradaCustodia = {
    ...(tipo ? { tipo } : {}),
    ...(d.fecha ? { fecha: d.fecha } : {}),
    origen: (d.origenTexto || d.ciudadSalida || '').slice(0, 150),
    destino: (d.ciudadLlegada ?? '').slice(0, 150),
    kmIda: d.km?.km ?? 0,
    incluyeRegreso: false,
    kmRegreso: null,
    kmAdicionales: d.kmExtra ?? 0,
    vehiculoTipo: 'ALQUILADO',
    vehiculos: 1,
    diasAlquiler: Math.max(1, d.dias),
    region: regionDe(t, d.ciudadSalida, d.ciudadLlegada),
    viajes: 1,
    horasTraslado: d.horas,
    horasEspera: d.horasEspera && d.horasEspera > 0 ? d.horasEspera : 0,
    horasOtras: 0,
    agentes: Math.max(t.minAgentes, d.custodios),
    choferes: d.chofer ? 1 : 0,
    comidasAgente: 0,
    comidasChofer: 0,
    noches: 0,
    peajes: 0,
    parqueos: 0,
    trasladosExtra: 0,
    otrosGastos: 0,
    extras: [],
    imprevistosPct: null,
    margenPct: t.recargoPct,
  };
  return { entrada, faltan };
}

/** La sugerencia «Calculado con el cotizador» o, si falta algo, la lista de lo que falta (sin sugerencia). */
export function sugerenciaAutomatica(d: DatosParaCotizar, t: TarifasCustodia): { sugerencia: Sugerencia | null; faltan: string[] } {
  const { entrada, faltan } = entradaAutomatica(d, t);
  if (faltan.length || !d.km) return { sugerencia: null, faltan };
  const r = calcularCustodia(entrada, t);
  if (!r.ok || !(r.precioSinIva > 0)) return { sugerencia: null, faltan: r.errores.length ? r.errores : ['datos para el cotizador'] };
  // Viaje y adicionales por separado (2026-12-30): la factura lleva dos líneas. Los adicionales (espera, km adicionales,
  // otros gastos y extras) llevan imprevistos y ganancia igual que el viaje (como la hoja): son la diferencia entre el cálculo completo
  // y el mismo cálculo sin ellos, así que viaje + adicionales = precio del cotizador.
  const sinExtras = calcularCustodia({ ...entrada, horasEspera: 0, kmAdicionales: 0, otrosGastos: 0, extras: [] }, t);
  const viaje = sinExtras.ok ? sinExtras.precioSinIva : r.precioSinIva;
  const adicionales = Math.round((r.precioSinIva - viaje) * 100) / 100;
  const detalleAdicionales = detalleDeAdicionales(entrada);
  const fuenteKm = TEXTO_FUENTE_KM[d.km.fuente];
  const personal = `${entrada.agentes} ${entrada.agentes === 1 ? 'custodio' : 'custodios'}${entrada.choferes ? ' y chofer' : ''}`;
  const conPago = r.conceptos.some((c) => c.clave === 'agentes' && c.concepto.includes('(tarifa de pago'));
  const base = conPago ? 'tarifa de pago del tipo' : `región ${entrada.region}`;
  const detalle = `${entrada.origen} → ${entrada.destino}: ${d.km.km} km, ${personal}, ${entrada.diasAlquiler} ${entrada.diasAlquiler === 1 ? 'día' : 'días'}${entrada.horasEspera > 0 ? `, ${entrada.horasEspera} h de espera (novedades del viaje)` : ''}${entrada.kmAdicionales > 0 ? `, ${entrada.kmAdicionales} km adicionales (novedades del viaje)` : ''}, ${base}`;
  return {
    faltan: [],
    sugerencia: {
      monto: viaje,
      ...(adicionales > 0 ? { adicionales: { monto: adicionales, detalle: detalleAdicionales } } : {}),
      origen: 'COTIZADOR',
      texto: `Calculado con el cotizador con los datos del viaje: $${r.precioSinIva.toFixed(2)} (${detalle}; km según ${fuenteKm})`,
      detalle,
      entrada,
      automatico: {
        fuenteKm: d.km.fuente === 'CARRETERA' && d.km.desde
          ? `${d.km.km} km por carretera desde ${d.km.desde} hasta la llegada marcada en campo`
          : `${d.km.km} km según ${fuenteKm}${d.km.pendiente ? ' (se afinará con la distancia por carretera)' : ''}`,
        origenFuente: d.origenFuente,
        // Qué líneas del desglose vienen de las novedades que registró Operaciones.
        notas: entrada.horasEspera > 0 ? { espera: 'de las novedades del viaje' } : {},
        conceptos: r.conceptos.map(({ clave, concepto, unidades, costoUnitario, total }) => ({ clave, concepto, unidades, costoUnitario, total })),
        imprevistosPct: r.imprevistosPct,
        imprevistos: r.imprevistos,
        costoDirecto: r.costoDirecto,
        margenPct: r.margenPct,
        utilidad: r.utilidad,
        // El mismo cálculo sin los adicionales: el desglose muestra el viaje y los adicionales cada uno con su cuenta.
        ...(adicionales > 0 && sinExtras.ok ? { viaje: {
          conceptos: sinExtras.conceptos.map(({ clave, concepto, unidades, costoUnitario, total }) => ({ clave, concepto, unidades, costoUnitario, total })),
          imprevistosPct: sinExtras.imprevistosPct, imprevistos: sinExtras.imprevistos, costoDirecto: sinExtras.costoDirecto,
          margenPct: sinExtras.margenPct, utilidad: sinExtras.utilidad, precioSinIva: sinExtras.precioSinIva,
        } } : {}),
      },
    },
  };
}
