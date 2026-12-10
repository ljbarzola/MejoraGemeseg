import type { PuntoMes } from './useHistorialMeses';
import { mesCorto, mesLegible, num1, plural } from './util';

/**
 * Ingresos y salidas de los últimos 6 meses (columnas agrupadas, un solo eje de personas) y, debajo, la rotación
 * neta de cada mes como una fila de cifras: otra medida, otra escala, así que NO va en un segundo eje.
 * El mes elegido se marca en el eje. Cada columna tiene su tooltip (ratón o teclado).
 */
export default function TendenciaMeses({ puntos, cargando }: { puntos: PuntoMes[]; cargando: boolean }) {
  const actual = puntos[puntos.length - 1]?.mes ?? '';
  const anioRef = actual.slice(0, 4);
  const max = Math.max(1, ...puntos.flatMap((p) => (p.resumen ? [p.resumen.ingresos, p.resumen.salidas] : [])));
  const alto = (v: number) => `${(v / max) * 100}%`;

  return (
    <div className="rd-tend" style={{ opacity: cargando ? 0.55 : 1, transition: 'opacity 0.2s' }}>
      <ul className="rd-leyenda" style={{ margin: 0 }}>
        <li><i style={{ background: 'var(--rd-entra)' }} />Ingresos</li>
        <li><i style={{ background: 'var(--rd-sale)' }} />Salidas</li>
      </ul>
      <div className="rd-tend-plot" role="list" aria-label="Ingresos y salidas por mes">
        {puntos.map((p) => {
          const r = p.resumen;
          const esActual = p.mes === actual;
          return (
            <div key={p.mes} className={`rd-col${esActual ? ' rd-col--actual' : ''}`} role="listitem" tabIndex={0}
              aria-label={r ? `${mesLegible(p.mes)}: ${r.ingresos} ingresos y ${r.salidas} salidas` : `${mesLegible(p.mes)}: sin datos`}>
              {r ? (
                <>
                  <span className={`rd-col-b${r.ingresos === 0 ? ' rd-col-b--cero' : ''}`} style={{ height: alto(r.ingresos), background: 'var(--rd-entra)' }}>{r.ingresos > 0 && <em>{r.ingresos}</em>}</span>
                  <span className={`rd-col-b${r.salidas === 0 ? ' rd-col-b--cero' : ''}`} style={{ height: alto(r.salidas), background: 'var(--rd-sale)' }}>{r.salidas > 0 && <em>{r.salidas}</em>}</span>
                </>
              ) : (
                <span style={{ alignSelf: 'center', fontSize: 11, color: '#a0aec0' }}>—</span>
              )}
              {r && (
                <span className="rd-tip" role="presentation">
                  <b style={{ textTransform: 'capitalize' }}>{mesLegible(p.mes)}</b>
                  <span><i style={{ background: 'var(--rd-entra)' }} />{plural(r.ingresos, 'ingreso', 'ingresos')}</span>
                  <span><i style={{ background: 'var(--rd-sale)' }} />{plural(r.salidas, 'salida', 'salidas')} ({r.salidasQueCuentan} cuentan)</span>
                  <span>Activos al cierre: {r.activosCierre}</span>
                  <span>Rotación neta: {r.rotacionNeta === null ? '—' : `${num1(r.rotacionNeta)}%`}</span>
                </span>
              )}
            </div>
          );
        })}
      </div>
      <div className="rd-tend-eje" aria-hidden>
        {puntos.map((p) => <span key={p.mes} className={p.mes === actual ? 'rd-actual' : undefined}>{mesCorto(p.mes, anioRef)}</span>)}
      </div>
      <p className="rd-tend-rotulo">Rotación neta</p>
      <div className="rd-tend-fila">
        {puntos.map((p) => {
          const v = p.resumen?.rotacionNeta;
          return <span key={p.mes} className={v === null || v === undefined ? 'rd-nulo' : undefined}>{v === null || v === undefined ? '—' : `${num1(v)}%`}</span>;
        })}
      </div>
    </div>
  );
}
