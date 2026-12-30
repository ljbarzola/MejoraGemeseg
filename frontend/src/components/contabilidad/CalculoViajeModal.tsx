import { useEffect, useState } from 'react';
import { api } from '../../services/auth.service';
import ErrorBanner from '../common/ErrorBanner';
import DesglosePrecio from '../ventas/cotizador/DesglosePrecio';
import type { CalculoPorQue } from '../../utils/cotizador/porQuePrecio';
import type { EntradaCustodia, ResultadoCustodia } from '../../utils/cotizador/custodia';
import { mensajeDe } from '../../utils/facturacion';

const calcular = (entrada: EntradaCustodia): Promise<ResultadoCustodia> =>
  api.post('/contabilidad/cotizador-custodia/calcular', entrada).then((r) => r.data.resultado);

/**
 * «Ver el cálculo» desde «Cobro del viaje» (2026-12-30): el viaje y los adicionales, cada uno con su cuenta. Con el borrador
 * automático las cifras ya vienen del servidor; con un precio guardado se recalculan con los datos que se guardaron.
 */
export default function CalculoViajeModal({ numeroGuia, listo, entrada, notas, onClose }: {
  numeroGuia: string;
  /** Cálculo ya hecho (borrador automático). */
  listo?: { calculo: CalculoPorQue; viaje?: CalculoPorQue | null } | null;
  /** Datos guardados del cotizador, si no hay cálculo hecho. */
  entrada?: EntradaCustodia | null;
  notas?: Record<string, string>;
  onClose: () => void;
}) {
  const [datos, setDatos] = useState(listo ?? null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (listo || !entrada) return;
    Promise.all([calcular(entrada), calcular({ ...entrada, horasEspera: 0, kmAdicionales: 0, otrosGastos: 0, extras: [] })])
      .then(([total, viaje]) => setDatos({ calculo: total, viaje: viaje.ok ? viaje : null }))
      .catch((e) => { console.error(e); setError(mensajeDe(e, 'No se pudo calcular. Ábrelo desde «Ver detalle».')); });
  }, [listo, entrada]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [onClose]);

  return (
    <div className="modal-overlay" style={{ zIndex: 1300 }} onClick={onClose}>
      <div className="modal modal-ventas-md hc-calculo-modal" role="dialog" aria-modal="true" aria-label={`Cálculo del precio de ${numeroGuia}`} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Cálculo del precio · {numeroGuia}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar" autoFocus>×</button>
        </div>
        <div className="modal-body">
          <ErrorBanner mensaje={error} />
          {!datos && !error && <div className="hc-chico">Calculando…</div>}
          {datos && <DesglosePrecio calculo={datos.calculo} viaje={datos.viaje} notas={notas} />}
        </div>
      </div>
    </div>
  );
}
