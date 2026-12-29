import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

/**
 * Gráficos del Dashboard de Contratación Pública (v3, 2026-12-15), con la regla de la dueña: toda barra y todo punto llevan su
 * cifra a la vista, y el tipo de gráfico va según el dato (columnas para totales de cada mes, columnas apiladas para el reparto por
 * región, columnas arriba/abajo para altas y bajas, barras ordenadas para rankings). SVG y divs a mano, como el resto de los
 * tableros (sin librería de gráficos). El mes en curso es una proyección: se pinta rayado y se rotula «proyección». Un mes cerrado
 * sin cifra cargada (`sinDato` / valor null) no se dibuja: se rotula «sin dato» (2026-12-16).
 */

const TINTA = '#100F31';

/** Ancho real del contenedor: el SVG se dibuja a escala 1:1 para que las cifras se lean siempre al mismo tamaño. */
function useAncho(minimo: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => setW(Math.round(el.clientWidth));
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, W: Math.max(minimo, w || minimo) };
}
const SUAVE = '#64748b';
const GUIA = '#e2e8f0';

export const compactoUsd = (n: number) => {
  const a = Math.abs(n);
  const s = a >= 1_000_000 ? `$${(a / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M` : a >= 10_000 ? `$${Math.round(a / 1000)}k` : a >= 1000 ? `$${(a / 1000).toFixed(1).replace('.0', '')}k` : `$${Math.round(a)}`;
  return n < 0 ? `−${s}` : s;
};
const exactoUsd = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const fmtValor = (n: number, unidad: 'usd' | 'num', compacto = true) => (unidad === 'num' ? Math.round(n).toLocaleString('en-US') : compacto ? compactoUsd(n) : exactoUsd(n));

/** Tope «redondo» del eje para que las guías caigan en cifras limpias. */
function escala(max: number, partes = 4) {
  const bruto = Math.max(1, max);
  const base = 10 ** Math.floor(Math.log10(bruto / partes));
  const paso = [1, 2, 2.5, 5, 10].map((m) => m * base).find((u) => bruto / u <= partes) ?? base * 10;
  const tope = Math.ceil(bruto / paso) * paso;
  return { tope, guias: Array.from({ length: Math.round(tope / paso) + 1 }, (_, i) => i * paso) };
}

/** Sección del tablero: título y una línea corta (mismo formato que el Dashboard de Personal). */
export function SeccionCP({ titulo, texto, accion, children }: { titulo: string; texto?: ReactNode; accion?: ReactNode; children: ReactNode }) {
  return (
    <section className="cp3-sec">
      <header className="cp3-sec-cab">
        <h2>{titulo}</h2>
        {texto && <p>{texto}</p>}
        {accion && <span className="cp3-sec-accion">{accion}</span>}
      </header>
      {children}
    </section>
  );
}

// ───────────────────────────── Columnas por mes, con el valor encima ─────────────────────────────

export interface ColumnaMes { clave: string; etiqueta: string; valor: number; estimado?: boolean; nota?: string; detalle?: string; sinDato?: boolean }

export function ColumnasMes({ columnas, unidad = 'usd', promedio, color = '#2b6cb0', alto = 230, aria, onClick, resaltar }: {
  columnas: ColumnaMes[];
  unidad?: 'usd' | 'num';
  /** Línea fina del promedio (solo de los meses reales). */
  promedio?: { valor: number; texto: string } | null;
  color?: string;
  alto?: number;
  aria: string;
  onClick?: (c: ColumnaMes) => void;
  /** Mes que se rotula en negrita en el eje. */
  resaltar?: string;
}) {
  const id = useId().replace(/:/g, '');
  const n = columnas.length;
  const { ref, W } = useAncho(260);
  const pl = unidad === 'usd' ? 46 : 30, pr = promedio ? 92 : 10, pt = 22, conNota = columnas.some((c) => c.nota);
  const pb = conNota ? 36 : 22;
  const { tope, guias } = escala(Math.max(...columnas.map((c) => c.valor), promedio?.valor ?? 0));
  const banda = (W - pl - pr) / Math.max(1, n);
  const bw = Math.min(46, banda * 0.62);
  const cx = (i: number) => pl + banda * (i + 0.5);
  const y = (v: number) => pt + (1 - v / tope) * (alto - pt - pb);
  const base = y(0);
  return (
    <div ref={ref} className="cp3-lienzo">
    <svg viewBox={`0 0 ${W} ${alto}`} width={W} height={alto} role="img" aria-label={aria} className="cp3-svg">
      <defs>
        <pattern id={`r${id}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="6" height="6" fill={color} opacity="0.22" />
          <line x1="0" y1="0" x2="0" y2="6" stroke={color} strokeWidth="2.2" opacity="0.55" />
        </pattern>
      </defs>
      {guias.map((g) => (
        <g key={g}>
          <line x1={pl} x2={W - pr + (promedio ? 6 : 0)} y1={y(g)} y2={y(g)} stroke={GUIA} strokeDasharray={g === 0 ? undefined : '3 4'} />
          <text x={pl - 6} y={y(g) + 3.5} textAnchor="end" fontSize="10.5" fill="#94a3b8">{fmtValor(g, unidad)}</text>
        </g>
      ))}
      {columnas.map((c, i) => {
        const h = Math.max(c.valor > 0 ? 2 : 0, base - y(c.valor));
        const clic = onClick ? () => onClick(c) : undefined;
        return (
          <g key={c.clave} className={clic ? 'cp3-clic' : undefined} onClick={clic} role={clic ? 'button' : undefined} tabIndex={clic ? 0 : undefined}
            onKeyDown={clic ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); clic(); } } : undefined}>
            <title>{`${c.etiqueta}: ${c.sinDato ? 'sin dato' : fmtValor(c.valor, unidad, false)}${c.estimado ? ' (proyección)' : ''}${c.detalle ? ` · ${c.detalle}` : ''}`}</title>
            <rect x={cx(i) - banda / 2} y={pt - 16} width={banda} height={alto - pt} fill="transparent" />
            <rect x={cx(i) - bw / 2} y={base - h} width={bw} height={h} rx={4} fill={c.estimado ? `url(#r${id})` : color} stroke={c.estimado ? color : 'none'} strokeDasharray={c.estimado ? '4 3' : undefined} strokeWidth={c.estimado ? 1.2 : 0} />
            {c.sinDato
              ? <text x={cx(i)} y={base - 6} textAnchor="middle" fontSize="10.5" fontStyle="italic" fill={SUAVE}>sin dato</text>
              : <text x={cx(i)} y={base - h - 6} textAnchor="middle" fontSize="12" fontWeight="700" fill={TINTA}>{fmtValor(c.valor, unidad)}</text>}
            <text x={cx(i)} y={alto - (conNota ? 20 : 6)} textAnchor="middle" fontSize="11.5" fontWeight={c.clave === resaltar ? 800 : 500} fill={c.clave === resaltar ? TINTA : SUAVE}>{c.etiqueta}</text>
            {c.nota && <text x={cx(i)} y={alto - 5} textAnchor="middle" fontSize="10.5" fontWeight={c.estimado ? 700 : 500} fill={c.estimado ? '#975a16' : SUAVE}>{c.nota}</text>}
          </g>
        );
      })}
      {promedio && promedio.valor > 0 && (
        <g pointerEvents="none">
          <line x1={pl} x2={W - pr + 6} y1={y(promedio.valor)} y2={y(promedio.valor)} stroke={TINTA} strokeWidth="1.2" strokeDasharray="6 4" opacity="0.55" />
          <text x={W - pr + 10} y={y(promedio.valor) - 2} fontSize="10.5" fill={TINTA} fontWeight="700">{promedio.texto}</text>
          <text x={W - pr + 10} y={y(promedio.valor) + 11} fontSize="10.5" fill={SUAVE}>{fmtValor(promedio.valor, unidad)}</text>
        </g>
      )}
    </svg>
    </div>
  );
}

// ───────────────────────────── Columnas apiladas (región por mes) con el total encima ─────────────────────────────

export interface SerieApilada { clave: string; nombre: string; color: string; valores: number[] }

export function ColumnasApiladas({ etiquetas, series, estimado, alto = 250, aria, onClick }: { etiquetas: string[]; series: SerieApilada[]; estimado?: number; alto?: number; aria: string; onClick?: (i: number) => void }) {
  const n = etiquetas.length;
  const { ref, W } = useAncho(420);
  const pl = 46, pr = 10, pt = 22, pb = estimado != null ? 36 : 22;
  const totales = etiquetas.map((_, i) => series.reduce((s, x) => s + (x.valores[i] ?? 0), 0));
  const { tope, guias } = escala(Math.max(...totales));
  const banda = (W - pl - pr) / Math.max(1, n);
  const bw = Math.min(46, banda * 0.62);
  const cx = (i: number) => pl + banda * (i + 0.5);
  const y = (v: number) => pt + (1 - v / tope) * (alto - pt - pb);
  const base = y(0);
  return (
    <div className="cp3-graf" ref={ref}>
      <ul className="dash-lineas-leyenda">{series.map((s) => <li key={s.clave}><i style={{ background: s.color, height: 10, width: 10, borderRadius: 3 }} />{s.nombre}</li>)}</ul>
      <svg viewBox={`0 0 ${W} ${alto}`} width={W} height={alto} role="img" aria-label={aria} className="cp3-svg">
        {guias.map((g) => (
          <g key={g}>
            <line x1={pl} x2={W - pr} y1={y(g)} y2={y(g)} stroke={GUIA} strokeDasharray={g === 0 ? undefined : '3 4'} />
            <text x={pl - 6} y={y(g) + 3.5} textAnchor="end" fontSize="10.5" fill="#94a3b8">{compactoUsd(g)}</text>
          </g>
        ))}
        {etiquetas.map((e, i) => {
          let acum = 0;
          const est = estimado === i;
          return (
            <g key={e + i} className={onClick ? 'cp3-clic' : undefined} onClick={onClick ? () => onClick(i) : undefined} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined}
              onKeyDown={onClick ? (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onClick(i); } } : undefined}>
              <title>{`${e}${est ? ' (proyección)' : ''}: ${series.map((s) => `${s.nombre} ${exactoUsd(s.valores[i] ?? 0)}`).join(' · ')} · Total ${exactoUsd(totales[i])}`}</title>
              <rect x={cx(i) - banda / 2} y={pt - 16} width={banda} height={alto - pt} fill="transparent" />
              {series.map((s) => {
                const v = s.valores[i] ?? 0;
                if (v <= 0) return null;
                const y1 = y(acum + v), y0 = y(acum);
                acum += v;
                const h = Math.max(1, y0 - y1 - 1.5); // 1,5 px de separación entre tramos
                return (
                  <g key={s.clave}>
                    <rect x={cx(i) - bw / 2} y={y1} width={bw} height={h} rx={2} fill={s.color} opacity={est ? 0.45 : 1} />
                    {h >= 11 && <text x={cx(i)} y={y1 + h / 2 + 3.4} textAnchor="middle" fontSize={h >= 15 ? 10 : 9} fontWeight="700" fill="#fff">{compactoUsd(v)}</text>}
                  </g>
                );
              })}
              <text x={cx(i)} y={y(totales[i]) - 6} textAnchor="middle" fontSize="12" fontWeight="700" fill={TINTA}>{compactoUsd(totales[i])}</text>
              <text x={cx(i)} y={alto - (estimado != null ? 20 : 6)} textAnchor="middle" fontSize="11.5" fill={SUAVE}>{e}</text>
              {est && <text x={cx(i)} y={alto - 5} textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#975a16">proyección</text>}
            </g>
          );
        })}
        <line x1={pl} x2={W - pr} y1={base} y2={base} stroke="#cbd5e0" />
      </svg>
    </div>
  );
}

// ───────────────────────────── Vigentes (línea rotulada) + inician / terminan (arriba / abajo) ─────────────────────────────

export function EvolucionCartera({ meses }: { meses: { clave: string; etiqueta: string; vigentes: number; inician: number; terminan: number; estimado?: boolean }[] }) {
  const [foco, setFoco] = useState<number | null>(null);
  const n = meses.length;
  const { ref, W } = useAncho(280);
  // En celular no caben los rótulos de la izquierda (la leyenda ya los dice) ni todos los meses.
  const chico = W < 600;
  const H = 262, pl = chico ? 6 : 64, pr = chico ? 6 : 20;
  const banda = (W - pl - pr) / Math.max(1, n);
  const cx = (i: number) => pl + banda * (i + 0.5);
  const t0 = 26, t1 = 104;
  const vals = meses.map((m) => m.vigentes);
  const lo = Math.max(0, Math.min(...vals) - 4), hi = Math.max(...vals) + 2;
  const yP = (v: number) => t1 - ((v - lo) / Math.max(1, hi - lo)) * (t1 - t0);
  const linea = meses.map((m, i) => `${i === 0 ? 'M' : 'L'} ${cx(i).toFixed(1)} ${yP(m.vigentes).toFixed(1)}`).join(' ');
  const base = 180, alto = 46;
  const maxMov = Math.max(1, ...meses.flatMap((m) => [m.inician, m.terminan]));
  const h = (v: number) => (v / maxMov) * alto;
  const bw = Math.min(30, banda * 0.46);
  return (
    <div className="cp3-graf" ref={ref}>
      <ul className="dash-lineas-leyenda">
        <li><i style={{ background: TINTA }} />Órdenes vigentes al cierre</li>
        <li><i style={{ background: '#2f855a', height: 10, width: 10, borderRadius: 3 }} />Órdenes que inician</li>
        <li><i style={{ background: '#c53030', height: 10, width: 10, borderRadius: 3 }} />Órdenes que terminan</li>
      </ul>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" aria-label="Órdenes vigentes, que inician y que terminan por mes" className="cp3-svg" onMouseLeave={() => setFoco(null)}>
        {meses.map((m, i) => (
          <rect key={`b${m.clave}`} x={pl + banda * i + 2} y={6} width={banda - 4} height={H - 26} rx={8} fill={foco === i ? 'rgba(16,15,49,0.045)' : 'transparent'} onMouseEnter={() => setFoco(i)}>
            <title>{`${m.etiqueta}\nÓrdenes vigentes al cierre${m.estimado ? ' (al día de hoy)' : ''}: ${m.vigentes}\nÓrdenes que inician: ${m.inician}\nÓrdenes que terminan: ${m.terminan}`}</title>
          </rect>
        ))}
        {!chico && <text x={pl - 10} y={(t0 + t1) / 2 + 4} textAnchor="end" fontSize="11.5" fill={SUAVE}>Vigentes</text>}
        {n > 1 && <path d={linea} fill="none" stroke={TINTA} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" pointerEvents="none" />}
        {meses.map((m, i) => (
          <g key={`p${m.clave}`} pointerEvents="none">
            <circle cx={cx(i)} cy={yP(m.vigentes)} r={foco === i || i === n - 1 ? 4.8 : 3.4} fill="#fff" stroke={TINTA} strokeWidth="2.2" />
            <text x={cx(i)} y={yP(m.vigentes) - 10} textAnchor="middle" fontSize="12.5" fontWeight="700" fill={TINTA}>{m.vigentes}</text>
          </g>
        ))}
        <line x1={pl} x2={W - pr} y1={base} y2={base} stroke="#cbd5e0" />
        {!chico && <>
          <text x={pl - 10} y={base - alto / 2 + 4} textAnchor="end" fontSize="11.5" fill={SUAVE}>Inician</text>
          <text x={pl - 10} y={base + alto / 2 + 4} textAnchor="end" fontSize="11.5" fill={SUAVE}>Terminan</text>
        </>}
        {meses.map((m, i) => (
          <g key={`m${m.clave}`} pointerEvents="none">
            {m.inician > 0 && <>
              <rect x={cx(i) - bw / 2} y={base - h(m.inician)} width={bw} height={h(m.inician)} rx={3} fill="#2f855a" />
              <text x={cx(i)} y={base - h(m.inician) - 5} textAnchor="middle" fontSize="11.5" fontWeight="700" fill={TINTA}>{m.inician}</text>
            </>}
            {m.terminan > 0 && <>
              <rect x={cx(i) - bw / 2} y={base + 1} width={bw} height={h(m.terminan)} rx={3} fill="#c53030" />
              <text x={cx(i)} y={base + h(m.terminan) + 14} textAnchor="middle" fontSize="11.5" fontWeight="700" fill={TINTA}>{m.terminan}</text>
            </>}
            {m.inician === 0 && m.terminan === 0 && <text x={cx(i)} y={base + 4} textAnchor="middle" fontSize="11" fill="#cbd5e0">0</text>}
            {(banda >= 34 || (n - 1 - i) % 2 === 0) && <text x={cx(i)} y={H - 4} textAnchor="middle" fontSize={chico ? 11 : 12} fontWeight={i === n - 1 ? 800 : 500} fill={i === n - 1 ? TINTA : SUAVE}>{m.etiqueta}</text>}
          </g>
        ))}
      </svg>
    </div>
  );
}

// ───────────────────────────── Ranking: barras ordenadas con cifra y % ─────────────────────────────

export interface FilaRankingCP { clave: string | number; etiqueta: string; valor: number; texto?: string; pct?: number | null; nota?: string; color?: string }

export function RankingCP({ filas, limite = 6, color = '#2b6cb0', onClick, vacio = 'Sin datos con estos filtros.', pie }: {
  filas: FilaRankingCP[]; limite?: number; color?: string; onClick?: (f: FilaRankingCP) => void; vacio?: string; pie?: ReactNode;
}) {
  const [todos, setTodos] = useState(false);
  const vis = todos ? filas : filas.slice(0, limite);
  const max = Math.max(1, ...filas.map((f) => f.valor));
  if (filas.length === 0) return <p className="cp3-vacio">{vacio}</p>;
  return (
    <div className="cp3-rank">
      <ol>
        {vis.map((f, i) => {
          const cuerpo = (
            <>
              <span className="cp3-rank-n">{i + 1}</span>
              <span className="cp3-rank-cuerpo">
                <span className="cp3-rank-fila">
                  <span className="cp3-rank-et" title={f.etiqueta}>{f.etiqueta}{f.nota && <small>{f.nota}</small>}</span>
                  <b>{f.texto ?? f.valor}</b>
                  {f.pct != null && <span className="cp3-rank-p">{Number(f.pct).toFixed(1)}%</span>}
                </span>
                <span className="cp3-rank-pista"><span style={{ width: `${Math.max(1.5, (f.valor / max) * 100)}%`, background: f.color ?? color }} /></span>
              </span>
            </>
          );
          return <li key={f.clave}>{onClick ? <button type="button" onClick={() => onClick(f)}>{cuerpo}</button> : <div className="cp3-rank-item">{cuerpo}</div>}</li>;
        })}
      </ol>
      {(filas.length > limite || pie) && (
        <div className="cp3-rank-pie">
          {filas.length > limite && <button type="button" className="cp3-link" onClick={() => setTodos((v) => !v)}>{todos ? `Ver solo ${limite}` : `Ver todas (${filas.length})`}</button>}
          {pie && <span className="cp3-rank-pie-txt">{pie}</span>}
        </div>
      )}
    </div>
  );
}

/** Barra 100 % partida en dos o tres, con las cifras debajo (públicas / privadas). */
export function Reparto({ partes, formato }: { partes: { clave: string; etiqueta: string; valor: number; color: string; extra?: string }[]; formato: (n: number) => string }) {
  const total = partes.reduce((s, p) => s + p.valor, 0);
  return (
    <div className="cp3-reparto">
      <div className="cp3-reparto-barra">{partes.filter((p) => p.valor > 0).map((p) => <span key={p.clave} style={{ width: `${(p.valor / Math.max(1, total)) * 100}%`, background: p.color }} title={`${p.etiqueta}: ${formato(p.valor)}`} />)}</div>
      <div className="cp3-reparto-ley">
        {partes.map((p) => (
          <span key={p.clave}><i style={{ background: p.color }} />{p.etiqueta} <b>{total ? Math.round((p.valor / total) * 1000) / 10 : 0}%</b> <small>{formato(p.valor)}{p.extra ? ` · ${p.extra}` : ''}</small></span>
        ))}
      </div>
    </div>
  );
}

// ───────────────────────────── Línea de valor mes a mes con TODOS los puntos rotulados ─────────────────────────────

/** `valor` null = mes cerrado sin cifra cargada: no se dibuja el punto y se rotula «sin dato». */
export interface PuntoLinea { clave: string; etiqueta: string; valor: number | null; estimado?: boolean; detalle?: string }

/**
 * Cómo crece el valor mes a mes (pedido de Leidy, 2026-12-16). Cada punto lleva su cifra; el mes en curso es un punto vacío con el
 * tramo punteado y la palabra «proy.» (proyección) bajo el mes; un mes sin cifra cargada dice «sin dato». Al pasar el ratón: guía vertical y cuadro con la cifra exacta y el cambio.
 */
export function LineaValor({ puntos, alto = 260, aria, onClick, color = '#2b6cb0', resaltar }: {
  puntos: PuntoLinea[]; alto?: number; aria: string; onClick?: (p: PuntoLinea) => void; color?: string; resaltar?: string;
}) {
  const id = useId().replace(/:/g, '');
  const [foco, setFoco] = useState<number | null>(null);
  const { ref, W } = useAncho(420);
  const n = puntos.length;
  const pl = 50, pr = 18, pt = 26, pb = puntos.some((p) => p.estimado) ? 38 : 24;
  const { tope, guias } = escala(Math.max(1, ...puntos.map((p) => p.valor ?? 0)));
  const banda = (W - pl - pr) / Math.max(1, n);
  const cx = (i: number) => pl + banda * (i + 0.5);
  const y = (v: number) => pt + (1 - v / tope) * (alto - pt - pb);
  const reales = puntos.map((p, i) => ({ p, i })).filter((x) => !x.p.estimado && x.p.valor != null);
  const tramo = (xs: { p: PuntoLinea; i: number }[]) => xs.map((x, k) => `${k === 0 ? 'M' : 'L'} ${cx(x.i).toFixed(1)} ${y(x.p.valor ?? 0).toFixed(1)}`).join(' ');
  const ultimoReal = reales[reales.length - 1];
  const estimados = puntos.map((p, i) => ({ p, i })).filter((x) => x.p.estimado && x.p.valor != null);
  const area = reales.length > 1 ? `${tramo(reales)} L ${cx(ultimoReal.i).toFixed(1)} ${y(0)} L ${cx(reales[0].i).toFixed(1)} ${y(0)} Z` : '';
  // Rótulo arriba del punto; si el siguiente sube mucho y chocaría con la línea, va debajo.
  const debajo = (i: number) => {
    const a = puntos[i - 1]?.valor, b = puntos[i + 1]?.valor, v = puntos[i].valor;
    return v != null && a != null && b != null && a > v && b > v && y(v) + 22 < y(0);
  };
  const f = foco != null ? puntos[foco] : null;
  const previo = foco != null && foco > 0 ? puntos[foco - 1].valor : null;
  const cambio = f && f.valor != null && previo ? ((f.valor - previo) / previo) * 100 : null;
  return (
    <div ref={ref} className="cp3-lienzo cp3-linea" onMouseLeave={() => setFoco(null)}>
      <svg viewBox={`0 0 ${W} ${alto}`} width={W} height={alto} role="img" aria-label={aria} className="cp3-svg">
        <defs>
          <linearGradient id={`g${id}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity="0.14" />
            <stop offset="1" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {guias.map((g) => (
          <g key={g}>
            <line x1={pl} x2={W - pr} y1={y(g)} y2={y(g)} stroke={GUIA} strokeDasharray={g === 0 ? undefined : '3 4'} />
            <text x={pl - 6} y={y(g) + 3.5} textAnchor="end" fontSize="10.5" fill="#94a3b8">{compactoUsd(g)}</text>
          </g>
        ))}
        {foco != null && <line x1={cx(foco)} x2={cx(foco)} y1={pt - 8} y2={y(0)} stroke="#94a3b8" strokeDasharray="3 3" />}
        {area && <path d={area} fill={`url(#g${id})`} pointerEvents="none" />}
        {reales.length > 1 && <path d={tramo(reales)} fill="none" stroke={color} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" pointerEvents="none" />}
        {ultimoReal && estimados.length > 0 && (
          <path d={tramo([ultimoReal, ...estimados])} fill="none" stroke={color} strokeWidth="2" strokeDasharray="5 4" pointerEvents="none" />
        )}
        {puntos.map((p, i) => {
          const abajo = debajo(i);
          const clic = onClick ? () => onClick(p) : undefined;
          return (
            <g key={p.clave} className={clic ? 'cp3-clic' : undefined} onMouseEnter={() => setFoco(i)} onClick={clic}
              role={clic ? 'button' : undefined} tabIndex={clic ? 0 : undefined} aria-label={`${p.etiqueta}: ${p.valor == null ? 'sin dato' : exactoUsd(p.valor)}${p.estimado ? ' proyección' : ''}`}
              onFocus={() => setFoco(i)} onKeyDown={clic ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); clic(); } } : undefined}>
              <rect x={cx(i) - banda / 2} y={pt - 16} width={banda} height={alto - pt} fill="transparent" />
              {p.valor == null ? (
                <text x={cx(i)} y={y(0) - 6} textAnchor="middle" fontSize="10.5" fontStyle="italic" fill={SUAVE} pointerEvents="none">sin dato</text>
              ) : (
                <>
                  <circle cx={cx(i)} cy={y(p.valor)} r={foco === i ? 5.5 : 4.2} fill={p.estimado ? '#fff' : color} stroke={p.estimado ? color : '#fff'} strokeWidth={p.estimado ? 2 : 1.6} />
                  <text x={cx(i)} y={abajo ? y(p.valor) + 17 : y(p.valor) - 9} textAnchor="middle" fontSize="11" fontWeight="700" fill={TINTA} pointerEvents="none">{compactoUsd(p.valor)}</text>
                </>
              )}
              <text x={cx(i)} y={alto - (pb > 30 ? 20 : 6)} textAnchor="middle" fontSize="11" fontWeight={p.clave === resaltar ? 800 : 500} fill={p.clave === resaltar ? TINTA : SUAVE} pointerEvents="none">{p.etiqueta}</text>
              {p.estimado && <text x={cx(i)} y={alto - 5} textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#975a16" pointerEvents="none">proy.</text>}
            </g>
          );
        })}
      </svg>
      {f && foco != null && (
        <div className="cp3-tip" style={{ left: Math.min(Math.max(cx(foco), 90), W - 90), top: Math.max(0, y(f.valor ?? 0) - 78) }} role="status">
          <strong>{f.etiqueta}{f.estimado ? ' · proyección' : ''}</strong>
          <span>{f.valor == null ? 'Sin dato' : exactoUsd(f.valor)}</span>
          {cambio != null && <span className={cambio >= 0 ? 'cp3-sube' : 'cp3-baja'}>{cambio >= 0 ? '▲' : '▼'} {Math.abs(cambio).toFixed(1)}% vs. mes anterior</span>}
          {f.detalle && <small>{f.detalle}</small>}
        </div>
      )}
    </div>
  );
}
