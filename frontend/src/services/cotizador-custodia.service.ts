import { api } from './auth.service';
import type {
  EntradaCustodia,
  ResultadoCustodia,
  RutaCalculada,
  TarifasCustodia,
} from '../utils/cotizador/custodia';

// Custodia móvil del Cotizador. El cálculo lo hace siempre el servidor (una sola fórmula para la
// pantalla y para el bot de WhatsApp); aquí solo se piden las tarifas, el cálculo y la ruta del mapa.

export async function getTarifasCustodia(): Promise<TarifasCustodia> {
  const r = await api.get('/ventas/cotizador/custodia/tarifas');
  return r.data;
}

/** Las mismas tarifas se editan desde Ventas y desde Contabilidad, cada una con su permiso. */
export type OrigenTarifas = 'ventas' | 'contabilidad';
export interface CambioTarifaCustodia {
  fecha: string;
  usuario: string;
  origen: string;
  campo: string;
  antes: string;
  despues: string;
}

const RUTA_TARIFAS: Record<OrigenTarifas, string> = {
  ventas: '/ventas/cotizador/custodia/tarifas',
  contabilidad: '/contabilidad/tarifas-cotizador',
};

export const getTarifasEditables = (o: OrigenTarifas): Promise<TarifasCustodia> => api.get(RUTA_TARIFAS[o]).then((r) => r.data);
export const getHistorialTarifas = (o: OrigenTarifas): Promise<CambioTarifaCustodia[]> => api.get(`${RUTA_TARIFAS[o]}/historial`).then((r) => r.data);
/** Solo se envía lo que cambió: así no se pisa lo que otra persona guardó mientras tanto. */
export const guardarTarifasCustodia = (o: OrigenTarifas, cambios: Partial<TarifasCustodia>): Promise<TarifasCustodia> =>
  api.put(RUTA_TARIFAS[o], cambios).then((r) => r.data);

export async function calcularCustodia(
  entrada: EntradaCustodia,
): Promise<{ entrada: EntradaCustodia; resultado: ResultadoCustodia }> {
  const r = await api.post('/ventas/cotizador/custodia/calcular', entrada);
  return r.data;
}

export async function rutaPorCarretera(
  origen: { lat: number; lng: number },
  destino: { lat: number; lng: number },
): Promise<RutaCalculada> {
  const r = await api.get('/ventas/ubicaciones/ruta', {
    params: { olat: origen.lat, olng: origen.lng, dlat: destino.lat, dlng: destino.lng },
  });
  return r.data;
}
