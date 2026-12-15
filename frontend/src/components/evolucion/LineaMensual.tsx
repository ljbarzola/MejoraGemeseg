import { useEffect, useId, useMemo, useRef, useState, type MouseEvent } from 'react';
import ExportTableButton from '../common/ExportTableButton';
import type { IndicadorEvolucion, PuntoMes, SerieEvolucion } from '../../services/evolucion.service';
import { etiquetaMes, etiquetaMesLarga, indiceComparable, serieTotal, ultimoConDato, valorCompleto, valorCorto, variacion } from './formato';
import '../../styles/evolucion.css';

// Gráfico mensual común de la app (2026-12-15): líneas, barras y barras apiladas con la misma API, hecho a mano en
// SVG (sin librería de gráficos), a partir de LineasGrafico. Selector de 6/12/24 meses, unidad ($, cantidad, kg, %,
// días), comparación contra el mes anterior y el mismo mes del año anterior, tooltip por mes, estado vacío y
// exportar con el botón común. Los meses sin dato son un hueco, no un cero.

const PERIODOS = [6, 12, 24];
const GUIA = '#e2e8f0';
const EJE = '#94a3b8';
const H = 270, PL = 54, PR = 62, PT = 16, PB = 30;

interface Escala { lo: number; hi: number; guias: number[] }

/** Escala «bonita»: los conteos y dinero parten de 0; los porcentajes y días se acercan al rango real para que se note el movimiento. */
function escala(valores: number[], unidad: IndicadorEvolucion['unidad'], tipo: IndicadorEvolucion['tipo']): Escala {
  const max = Math.max(0, ...valores);
  const min = Math.min(...valores);
  let lo = 0;
  if (tipo === 'linea' && (unidad === 'pct' || unidad === 'dias') && valores.length > 0) {
    const holgura = Math.max((max - min) * 0.4, unidad === 'pct' ? 5 : 0.5);
    lo = Math.max(0, min - holgura);
  }
  const rango = Math.max(max - lo, 1e-9);
  const base = 10 ** Math.floor(Math.log10(rango / 3 || 1));
  const paso = [1, 2, 2.5, 5, 10].map((m) => m * base).find((u) => rango / u <= 4) ?? base * 10;
  lo = Math.floor(lo / paso) * paso;
  let hi = Math.max(paso + lo, Math.ceil(max / paso) * paso);
  if (unidad === 'pct' && hi > 100 && max <= 100) hi = 100;
  const guias: number[] = [];
  for (let g = lo; g <= hi + paso * 0.001; g += paso) guias.push(Math.round(g * 1e6) / 1e6);
  return { lo, hi: guias[guias.length - 1], guias };
}

export interface LineaMensualProps {
  datos: IndicadorEvolucion;
  /** Periodo elegido (6, 12 o 24). */
  meses: number;
  onMeses: (n: number) => void;
  /** Se está recargando con otro periodo: se atenúa el gráfico. */
  cargando?: boolean;
}

export default function LineaMensual({ datos, meses, onMeses, cargando }: LineaMensualProps) {
  const id = useId().replace(/:/g, '');
  const caja = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [verAnterior, setVerAnterior] = useState(false);
  // El dibujo mide lo mismo que su tarjeta (así las letras se ven siempre a 11 px, en una tarjeta ancha o angosta).
  const [W, setW] = useState(760);
  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const medir = () => setW(Math.max(300, Math.round(el.getBoundingClientRect().width)));
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [datos]);

  const apilado = datos.tipo === 'barras-apiladas';
  const barras = datos.tipo !== 'linea';
  const series = datos.series;
  const n = series[0]?.puntos.length ?? 0;
  const parcial = datos.valor === 'flujo' && series[0]?.puntos[n - 1]?.mes === datos.mesActual;
  const hayAnterior = !barras;

  const dibujo = useMemo(() => {
    const valores: number[] = [];
    if (apilado) {
      for (let i = 0; i < n; i++) valores.push(series.reduce((s, x) => s + (x.puntos[i].valor ?? 0), 0));
    } else {
      for (const s of series) {
        for (const p of s.puntos) if (p.valor !== null) valores.push(p.valor);
        if (verAnterior && hayAnterior) for (const p of s.anioAnterior) if (p.valor !== null) valores.push(p.valor);
      }
    }
    return escala(valores, datos.unidad, datos.tipo);
  }, [series, n, apilado, verAnterior, hayAnterior, datos.unidad, datos.tipo]);

  const hayDatos = series.some((s) => s.puntos.some((p) => p.valor !== null && p.valor !== 0));
  const paso = (W - PL - PR) / Math.max(n, 1);
  const x = (i: number) => PL + paso * (i + 0.5);
  const { lo, hi, guias } = dibujo;
  const y = (v: number) => PT + (1 - (v - lo) / (hi - lo || 1)) * (H - PT - PB);
  const cadaCuantos = Math.max(1, Math.ceil(54 / paso)); // una etiqueta de mes necesita ~54 px

  // Segmentos de una línea: se corta en los huecos; es punteado si algún extremo es reconstruido o el mes aún está en curso.
  const tramos = (puntos: PuntoMes[]) => {
    const out: { d: string; punteado: boolean }[] = [];
    for (let i = 1; i < puntos.length; i++) {
      const a = puntos[i - 1], b = puntos[i];
      if (a.valor === null || b.valor === null) continue;
      const punteado = a.origen === 'RECONSTRUIDO' || b.origen === 'RECONSTRUIDO' || (datos.valor === 'flujo' && b.mes === datos.mesActual);
      out.push({ d: `M ${x(i - 1).toFixed(1)} ${y(a.valor).toFixed(1)} L ${x(i).toFixed(1)} ${y(b.valor).toFixed(1)}`, punteado });
    }
    return out;
  };

  // Cifras del último punto, separadas 13 px para que no se pisen.
  const etiquetasFin = useMemo(() => {
    if (barras || n === 0) return new Map<string, number>();
    const orden = series.filter((s) => s.puntos[n - 1].valor !== null).map((s) => ({ c: s.clave, y: y(s.puntos[n - 1].valor as number) + 4 })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < orden.length; i++) orden[i].y = Math.max(orden[i].y, orden[i - 1].y + 13);
    return new Map(orden.map((o) => [o.c, o.y]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, n, barras, lo, hi]);

  const alMover = (e: MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.floor((px - PL) / paso);
    setHover(i >= 0 && i < n ? i : null);
  };

  // Resumen de arriba: una fila por serie (o el total si está apilado).
  const filasResumen: SerieEvolucion[] = apilado ? [serieTotal(datos)] : series.slice(0, 3);
  const ia = (s: SerieEvolucion) => ultimoConDato(s.puntos, indiceComparable(datos, s.puntos));

  const tooltipI = hover;
  const izquierda = tooltipI !== null && tooltipI > n / 2;

  const columnas = [{ key: 'mes', label: 'Mes' }, ...series.map((s) => ({ key: s.clave, label: s.nombre })), ...(hayAnterior ? series.map((s) => ({ key: `${s.clave}-ant`, label: `${s.nombre} (año anterior)` })) : [])];
  const filasExportar = Array.from({ length: n }, (_, i) => i);
  const textoAria = `${datos.titulo}: ${series.map((s) => `${s.nombre} ${valorCompleto(datos.unidad, [...s.puntos].reverse().find((p) => p.valor !== null)?.valor ?? null)}`).join(', ')}`;

  return (
    <div className="evo" aria-busy={cargando || undefined}>
      <div className="evo-barra">
        <div className="evo-periodos" role="group" aria-label="Periodo del gráfico">
          {PERIODOS.map((p) => (
            <button key={p} type="button" className={`evo-periodo${p === meses ? ' evo-periodo--activo' : ''}`} aria-pressed={p === meses} onClick={() => onMeses(p)}>{p} meses</button>
          ))}
        </div>
        {hayAnterior && (
          <label className="evo-anterior">
            <input type="checkbox" checked={verAnterior} onChange={(e) => setVerAnterior(e.target.checked)} /> Mostrar el año anterior
          </label>
        )}
        <span className="evo-espacio" />
        <ExportTableButton
          titulo={datos.titulo}
          columns={columnas}
          defaultKeys={columnas.map((c) => c.key)}
          rows={filasExportar}
          disabled={!hayDatos}
          disabledTitle="Todavía no hay datos para exportar"
          getValue={(i, key) => {
            if (key === 'mes') return etiquetaMesLarga(series[0].puntos[i].mes);
            const ant = key.endsWith('-ant');
            const s = series.find((x) => x.clave === (ant ? key.slice(0, -4) : key));
            const v = s ? (ant ? s.anioAnterior[i] : s.puntos[i])?.valor : null;
            return v === null || v === undefined ? '' : v;
          }}
        />
      </div>

      {hayDatos && (
        <div className="evo-resumen">
          {filasResumen.map((s) => {
            const i = ia(s);
            const actual = s.puntos[i]?.valor ?? null;
            const previo = i > 0 ? s.puntos[i - 1]?.valor ?? null : null;
            const vMes = variacion(datos.unidad, actual, previo);
            const vAnio = variacion(datos.unidad, actual, s.anioAnterior[i]?.valor ?? null);
            const cuando = datos.valor === 'stock' && s.puntos[i]?.mes === datos.mesActual ? 'hoy' : etiquetaMes(s.puntos[i]?.mes ?? '');
            return (
              <div key={s.clave} className="evo-resumen-fila">
                <span className="evo-resumen-nombre"><i style={{ background: s.color }} />{s.nombre}</span>
                <strong className="evo-resumen-valor">{valorCompleto(datos.unidad, actual)}</strong>
                <span className="evo-resumen-cuando">{cuando}</span>
                {[{ v: vMes, t: previo === null ? '' : `vs ${etiquetaMes(s.puntos[i - 1].mes)}` }, { v: vAnio, t: s.anioAnterior[i]?.mes ? `vs ${etiquetaMes(s.anioAnterior[i].mes)}` : '' }].map((c, k) =>
                  c.v ? (
                    <span key={k} className={`evo-var${c.v.sube === null ? '' : c.v.sube ? ' evo-var--sube' : ' evo-var--baja'}`} title={`Comparado con ${c.t.slice(3)}`}>
                      {c.v.sube === null ? '' : c.v.sube ? '▲ ' : '▼ '}{c.v.texto} <small>{c.t}</small>
                    </span>
                  ) : null)}
              </div>
            );
          })}
        </div>
      )}

      {!hayDatos ? (
        <div className="evo-vacio">
          {datos.cuentaDesde
            ? `Este gráfico empezó a contar el ${etiquetaMesLarga(datos.cuentaDesde)}: todavía no hay un mes para comparar.`
            : 'Todavía no hay datos de este gráfico en este periodo.'}
        </div>
      ) : (
        <>
          {(apilado || series.length > 3 || (verAnterior && hayAnterior)) && (
            <ul className="dash-lineas-leyenda evo-leyenda">
              {(apilado || series.length > 3) && series.map((s) => <li key={s.clave}><i style={{ background: s.color }} />{s.nombre}</li>)}
              {verAnterior && hayAnterior && <li><i className="evo-leyenda-ant" />Año anterior (punteado fino)</li>}
            </ul>
          )}
          <div className="evo-lienzo" ref={caja} style={{ opacity: cargando ? 0.5 : 1 }}>
            <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={textoAria} style={{ display: 'block' }}
              onMouseMove={alMover} onMouseLeave={() => setHover(null)} onClick={(e) => alMover(e as unknown as MouseEvent<SVGSVGElement>)}>
              <defs>
                {series.map((s) => (
                  <linearGradient key={s.clave} id={`e${id}${s.clave}`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={s.color} stopOpacity="0.2" /><stop offset="100%" stopColor={s.color} stopOpacity="0" />
                  </linearGradient>
                ))}
              </defs>
              {guias.map((g) => (
                <g key={g}>
                  <line x1={PL} x2={W - PR + 10} y1={y(g)} y2={y(g)} stroke={GUIA} strokeWidth="1" strokeDasharray={g === lo ? undefined : '3 4'} />
                  <text x={PL - 8} y={y(g) + 3.5} textAnchor="end" fontSize="11" fill={EJE}>{valorCorto(datos.unidad, g)}</text>
                </g>
              ))}
              {hover !== null && <rect x={PL + paso * hover} y={PT} width={paso} height={H - PT - PB} fill="#12375F" opacity="0.06" />}

              {barras ? (
                apilado ? (
                  Array.from({ length: n }, (_, i) => {
                    let acum = 0;
                    const ancho = Math.min(paso * 0.62, 34);
                    return (
                      <g key={i} opacity={parcial && i === n - 1 ? 0.55 : 1}>
                        {series.map((s) => {
                          const v = s.puntos[i].valor ?? 0;
                          if (v <= 0) return null;
                          const alto = y(acum) - y(acum + v);
                          const yy = y(acum + v);
                          acum += v;
                          return <rect key={s.clave} x={x(i) - ancho / 2} y={yy} width={ancho} height={Math.max(alto, 0)} fill={s.color} />;
                        })}
                      </g>
                    );
                  })
                ) : (
                  Array.from({ length: n }, (_, i) => {
                    const k = series.length;
                    const ancho = Math.min((paso * 0.72) / k, 22);
                    return (
                      <g key={i} opacity={parcial && i === n - 1 ? 0.55 : 1}>
                        {series.map((s, j) => {
                          const v = s.puntos[i].valor;
                          if (v === null || v <= 0) return null;
                          return <rect key={s.clave} x={x(i) - (ancho * k) / 2 + j * ancho} y={y(v)} width={ancho - 1} height={Math.max(y(lo) - y(v), 0)} rx="2" fill={s.color} />;
                        })}
                      </g>
                    );
                  })
                )
              ) : (
                <>
                  {n > 1 && series.map((s, k) => {
                    if (k > 0) return null; // el área solo de la primera serie: dos áreas encimadas ensucian la lectura
                    const t = s.puntos.map((p, i) => (p.valor === null ? null : `${x(i).toFixed(1)} ${y(p.valor).toFixed(1)}`));
                    const primero = t.findIndex((v) => v !== null);
                    const ultimo = t.length - 1 - [...t].reverse().findIndex((v) => v !== null);
                    if (primero < 0) return null;
                    const tramo = t.slice(primero, ultimo + 1);
                    if (tramo.some((v) => v === null)) return null; // con huecos no se rellena el área
                    return <path key={`a${s.clave}`} d={`M ${tramo.join(' L ')} L ${x(ultimo).toFixed(1)} ${y(lo)} L ${x(primero).toFixed(1)} ${y(lo)} Z`} fill={`url(#e${id}${s.clave})`} />;
                  })}
                  {verAnterior && series.map((s) => tramos(s.anioAnterior).map((t, k) => (
                    <path key={`p${s.clave}${k}`} d={t.d} fill="none" stroke={s.color} strokeOpacity="0.45" strokeWidth="1.6" strokeDasharray="2 3" />
                  )))}
                  {series.map((s) => (
                    <g key={s.clave}>
                      {tramos(s.puntos).map((t, k) => (
                        <path key={k} d={t.d} fill="none" stroke={s.color} strokeWidth="2.6" strokeLinecap="round" strokeDasharray={t.punteado ? '5 4' : undefined} />
                      ))}
                      {s.puntos.map((p, i) => p.valor === null ? null : (
                        <circle key={p.mes} cx={x(i)} cy={y(p.valor)} r={hover === i || i === n - 1 ? 4.6 : n > 12 ? 2.6 : 3.2} fill="#fff" stroke={s.color} strokeWidth="2.2" />
                      ))}
                      {etiquetasFin.has(s.clave) && (
                        <text x={x(n - 1) + 10} y={etiquetasFin.get(s.clave)} fontSize="11.5" fontWeight="700" fill={s.color}>{valorCorto(datos.unidad, s.puntos[n - 1].valor as number)}</text>
                      )}
                    </g>
                  ))}
                </>
              )}

              {series[0]?.puntos.map((p, i) => ((n - 1 - i) % cadaCuantos === 0 ? (
                <text key={p.mes} x={x(i)} y={H - 9} textAnchor="middle" fontSize="11" fill={hover === i ? '#12375F' : EJE} fontWeight={hover === i ? 700 : 400}>{etiquetaMes(p.mes)}</text>
              ) : null))}
            </svg>

            {tooltipI !== null && (
              <div className="evo-tip" style={{ left: `${(x(tooltipI) / W) * 100}%`, transform: izquierda ? 'translateX(calc(-100% - 14px))' : 'translateX(14px)' }} role="status">
                <strong>{etiquetaMesLarga(series[0].puntos[tooltipI].mes)}</strong>
                {series[0].puntos[tooltipI].mes === datos.mesActual && <em>{datos.valor === 'flujo' ? ' · mes en curso' : ' · hoy'}</em>}
                {series.map((s) => {
                  const p = s.puntos[tooltipI];
                  const prev = s.anioAnterior[tooltipI]?.valor ?? null;
                  const v = variacion(datos.unidad, p.valor, prev);
                  return (
                    <div key={s.clave} className="evo-tip-fila">
                      <span><i style={{ background: s.color }} />{s.nombre}</span>
                      <b>{valorCompleto(datos.unidad, p.valor)}</b>
                      {p.origen === 'RECONSTRUIDO' && <small className="evo-tip-nota">aproximado</small>}
                      {hayAnterior && v && <small className="evo-tip-nota">{v.texto} vs {etiquetaMes(s.anioAnterior[tooltipI].mes)}</small>}
                    </div>
                  );
                })}
                {apilado && <div className="evo-tip-fila evo-tip-total"><span>Total</span><b>{valorCompleto(datos.unidad, series.reduce((t, s) => t + (s.puntos[tooltipI].valor ?? 0), 0))}</b></div>}
              </div>
            )}
          </div>
          <p className="evo-nota">
            {parcial && `${etiquetaMesLarga(datos.mesActual)} está en curso: no se compara hasta que cierre. `}
            {datos.aproximada && 'Tramo punteado: meses reconstruidos con la información de hoy (aproximados). '}
            {datos.cuentaDesde && `Esta línea cuenta desde ${etiquetaMesLarga(datos.cuentaDesde)}. `}
          </p>
        </>
      )}
    </div>
  );
}
