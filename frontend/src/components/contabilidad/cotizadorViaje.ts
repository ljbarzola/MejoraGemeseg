import { api } from '../../services/auth.service';
import type { FilaCobro } from '../../services/contabilidad-cobro-viajes.service';
import { entradaInicial, type EntradaCustodia, type ResultadoCustodia, type TarifasCustodia, type TipoCustodia } from '../../utils/cotizador/custodia';

const SIERRA = /quito|cuenca|loja|ambato|riobamba|ibarra|latacunga|tulc[aá]n|azogues|guaranda/i;

/** Horas de espera del cliente anotadas en las novedades para cobrar (2026-12-30: suben el precio con «Espera por hora»). */
const esperaDe = (f: FilaCobro): number | null => (f.esperaOrigen === 'ANOTADA' && f.esperaHoras && f.esperaHoras > 0 ? f.esperaHoras : null);

/** El tipo y el día (para la tarifa de pago vigente) los manda el viaje, sobre lo que traigan los datos heredados. */
const conTipo = (f: FilaCobro) => ({ tipo: f.tipo as TipoCustodia, fecha: f.fecha });

/** Lo que el viaje ya sabe, puesto en el formulario del cotizador; los kilómetros no se guardan en el viaje. */
function entradaDeViaje(f: FilaCobro, t: TarifasCustodia, heredada: EntradaCustodia | null = null): EntradaCustodia {
  const d = f.datosViaje;
  const horas = f.salida && f.llegada ? Math.max(0, Math.round((Date.parse(f.llegada) - Date.parse(f.salida)) / 360_000) / 10) : 0;
  const sierra = SIERRA.test(`${d?.ciudadSalida} ${d?.ciudadLlegada}`);
  const region = t.regiones.find((r) => r.nombre.toLowerCase() === (sierra ? 'sierra' : 'costa')) ?? t.regiones[0];
  // Con datos heredados (de la cotización o del cálculo de otro viaje) se parte de ellos y solo se ajusta lo que este viaje
  // dice de verdad: ciudades, personal, días y desvíos. Los km se reemplazan luego si hay recorrido real.
  if (heredada) {
    return {
      ...entradaInicial(t),
      ...heredada,
      ...conTipo(f),
      origen: d?.ciudadSalida || heredada.origen,
      destino: d?.ciudadLlegada || heredada.destino,
      agentes: d?.custodios ? Math.max(t.minAgentes, d.custodios) : heredada.agentes,
      choferes: d ? (d.chofer ? 1 : 0) : heredada.choferes,
      diasAlquiler: d?.dias ?? heredada.diasAlquiler,
      kmAdicionales: f.kmExtra ?? heredada.kmAdicionales,
      horasEspera: esperaDe(f) ?? heredada.horasEspera,
      viajes: 1,
    };
  }
  return {
    ...entradaInicial(t),
    ...conTipo(f),
    origen: d?.ciudadSalida ?? '',
    destino: d?.ciudadLlegada ?? '',
    region: region.nombre,
    agentes: Math.max(t.minAgentes, d?.custodios ?? 0),
    choferes: d?.chofer ? 1 : 0,
    vehiculos: 1,
    diasAlquiler: d?.dias ?? 1,
    horasTraslado: horas,
    kmAdicionales: f.kmExtra ?? 0,
    horasEspera: esperaDe(f) ?? 0,
  };
}

/** De dónde salen los km que se precargan (lo que pasó en el viaje, o lo planificado). */
const FUENTE_KM: Record<string, string> = {
  RECORRIDO: 'Km según el recorrido registrado en campo. Corrígelos si hace falta.',
  MARCAS: 'Km según los puntos marcados en campo (en línea recta). Revísalos.',
  RUTA: 'Km según la ruta planificada (en línea recta). Revísalos.',
  CARRETERA: 'Km por carretera entre la salida y el punto de llegada. Revísalos.',
};

/** El cotizador de custodia de Ventas servido por Contabilidad (mismo cálculo, sin crear cotizaciones). */
export const cotizadorDeViaje = (
  f: FilaCobro, heredada: EntradaCustodia | null = null, deDonde = '', exacta = false,
  /** guardado: se reabre el cálculo del precio guardado (sus km ya los revisó Contabilidad: no se reemplazan). */
  opciones: { extrasLibres?: { concepto: string; valor: number }[]; guardado?: boolean } = {},
) => ({
  tarifas: (): Promise<TarifasCustodia> => api.get('/contabilidad/cotizador-custodia/tarifas').then((r) => r.data),
  calcular: (entrada: EntradaCustodia): Promise<{ entrada: EntradaCustodia; resultado: ResultadoCustodia }> =>
    api.post('/contabilidad/cotizador-custodia/calcular', entrada).then((r) => r.data),
  // «exacta»: los datos ya los armó el servidor con el viaje (borrador automático, con la salida fija como origen): tal cual.
  entrada: (t: TarifasCustodia) => (exacta && heredada ? { ...entradaInicial(t), ...heredada, ...conTipo(f) } : entradaDeViaje(f, t, heredada)),
  /** «Valores tomados de la cotización N» o «del cálculo de GEM-00xx»; vacío si se parte de cero. */
  notas: esperaDe(f) ? { espera: 'de las novedades del viaje' } : undefined,
  aviso: heredada ? (exacta ? `${deDonde}.` : `${deDonde || 'Valores heredados'}, ajustados a este viaje (ciudades, personal y días).`) : '',
  novedades: { kmExtra: f.kmExtra ?? null, espera: esperaDe(f) },
  extrasLibres: opciones.extrasLibres ?? [],
  titulo: `Calcular el precio del viaje ${f.numeroGuia}`,
  textoConfirmar: 'Usar como borrador',
  kmReales: opciones.guardado ? undefined : (): Promise<{ km: number; fuente: string } | null> =>
    api.get(`/contabilidad/cotizador-custodia/viaje/${f.id}/km`).then((r) => {
      const k = r.data?.km as { km: number; fuente: 'RECORRIDO' | 'CARRETERA' | 'MARCAS' | 'RUTA'; desde?: string } | null;
      return k ? { km: k.km, fuente: k.fuente === 'CARRETERA' && k.desde ? `Km por carretera desde ${k.desde} hasta el punto de llegada. Revísalos.` : FUENTE_KM[k.fuente] ?? 'km calculados' } : null;
    }),
});
