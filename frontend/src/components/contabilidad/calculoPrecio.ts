import { useEffect, useState } from 'react';
import { api } from '../../services/auth.service';
import type { Sugerencia } from '../../services/contabilidad-cobro-viajes.service';
import type { CalculoPorQue } from '../../utils/cotizador/porQuePrecio';
import type { EntradaCustodia, ResultadoCustodia } from '../../utils/cotizador/custodia';
import { mensajeDe } from '../../utils/facturacion';
import { totalBorrador } from './borradorPrecio';

/** El cálculo que se muestra en «Precio del viaje»: el completo y el del viaje solo (para separar los adicionales). */
export interface CalculoMostrado { total: CalculoPorQue; viaje: CalculoPorQue | null }

/** El desglose de un borrador del cotizador, si lo trae: el automático del servidor o el que se hizo en el cotizador. */
export function calculoDeSugerencia(s: Sugerencia | null): CalculoMostrado | null {
  if (!s || s.origen !== 'COTIZADOR') return null;
  if (s.calculo) return s.calculo;
  if (s.automatico) return { total: { ...s.automatico, precioSinIva: totalBorrador(s) }, viaje: s.automatico.viaje ?? null };
  return null;
}

const calcular = (entrada: EntradaCustodia): Promise<ResultadoCustodia> =>
  api.post('/contabilidad/cotizador-custodia/calcular', entrada).then((r) => r.data.resultado);

/**
 * El desglose de un precio ya guardado con el cotizador: se recalcula con los datos que se guardaron (dos llamadas: completo
 * y sin adicionales). Con las tarifas de hoy puede no dar lo mismo que se guardó; la pantalla lo avisa.
 */
export function useCalculoGuardado(entrada: EntradaCustodia | null) {
  const [datos, setDatos] = useState<CalculoMostrado | null>(null);
  const [error, setError] = useState('');
  const clave = entrada ? JSON.stringify(entrada) : '';
  useEffect(() => {
    setDatos(null);
    setError('');
    if (!entrada) return;
    let vivo = true;
    Promise.all([calcular(entrada), calcular({ ...entrada, horasEspera: 0, kmAdicionales: 0, otrosGastos: 0, extras: [] })])
      .then(([total, viaje]) => { if (vivo) setDatos({ total, viaje: viaje.ok ? viaje : null }); })
      .catch((e) => { console.error(e); if (vivo) setError(mensajeDe(e, 'No se pudo mostrar el cálculo. Ábrelo con «Editar cálculo».')); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);
  return { datos, error };
}
