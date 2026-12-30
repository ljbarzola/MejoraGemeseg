import { useId } from 'react';

// Líneas con varias series (Contabilidad: facturado, cobrado y pagado por mes). Ocupa todo el ancho de su tarjeta:
// una sola gráfica grande en vez de varias chiquitas, con la leyenda arriba, los ejes en dólares y el valor del último mes.
// SVG a mano, igual que el resto de los gráficos del tablero (DashboardGraficos.tsx).

const LINEA = '#e2e8f0';

export interface SerieLinea { nombre: string; color: string; valores: number[] }

export const compacto = (n: number) => (n >= 1000 ? `$${(n / 1000).toFixed(n >= 10000 ? 0 : 1).replace('.0', '')}k` : `$${Math.round(n)}`);
const dolares = (n: number) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;

export default function LineasGrafico({
  etiquetas, series, aria, formato = compacto, formatoLargo = dolares,
}: {
  etiquetas: string[]; series: SerieLinea[]; aria: string;
  /** Cómo se escriben el eje y la cifra del último punto (por defecto, dólares abreviados). RRHH lo usa con porcentajes. */
  formato?: (n: number) => string;
  /** Cómo se escribe el valor de cada punto en su tooltip (por defecto, dólares enteros). */
  formatoLargo?: (n: number) => string;
}) {
  const id = useId().replace(/:/g, '');
  const W = 760, H = 250, pl = 46, pr = 56, pt = 16, pb = 28;
  const max = Math.max(1, ...series.flatMap((s) => s.valores));
  const base = 10 ** Math.floor(Math.log10(max / 3 || 1));
  const unidad = [1, 2, 2.5, 5, 10].map((m) => m * base).find((u) => max / u <= 4) ?? base * 10;
  const tope = Math.max(unidad, Math.ceil(max / unidad) * unidad);
  const guias = Array.from({ length: Math.round(tope / unidad) + 1 }, (_, i) => i * unidad);
  const n = etiquetas.length;
  const x = (i: number) => (n <= 1 ? (W + pl - pr) / 2 : pl + (i * (W - pl - pr)) / (n - 1));
  const y = (v: number) => pt + (1 - v / tope) * (H - pt - pb);
  const trazo = (v: number[]) => v.map((p, i) => `${i === 0 ? 'M' : 'L'} ${x(i).toFixed(1)} ${y(p).toFixed(1)}`).join(' ');
  // Las cifras del último mes se separan al menos 13 px en vertical para que no se pisen («$477» sobre «$420»).
  const yEtiqueta = new Map<string, number>();
  if (n > 0) {
    const orden = series.map((s) => ({ nombre: s.nombre, y: y(s.valores[n - 1]) + 4 })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < orden.length; i++) orden[i].y = Math.max(orden[i].y, orden[i - 1].y + 13);
    // Si las de abajo se salen, suben solo las amontonadas: la del valor más alto no se mueve (se cortaba arriba).
    for (let i = orden.length - 1; i >= 0; i--) orden[i].y = Math.min(orden[i].y, H - pb + 4 - (orden.length - 1 - i) * 13);
    for (const o of orden) yEtiqueta.set(o.nombre, o.y);
  }
  return (
    <div className="dash-lineas">
      <ul className="dash-lineas-leyenda">
        {series.map((s) => (
          <li key={s.nombre}><i style={{ background: s.color }} />{s.nombre}</li>
        ))}
      </ul>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={aria} style={{ display: 'block' }}>
        <defs>
          {series.map((s, k) => (
            <linearGradient key={s.nombre} id={`l${id}${k}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity="0.22" />
              <stop offset="100%" stopColor={s.color} stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>
        {guias.map((g) => (
          <g key={g}>
            <line x1={pl} x2={W - pr + 10} y1={y(g)} y2={y(g)} stroke={LINEA} strokeWidth="1" strokeDasharray={g === 0 ? undefined : '3 4'} />
            <text x={pl - 8} y={y(g) + 3.5} textAnchor="end" fontSize="11" fill="#94a3b8">{formato(g)}</text>
          </g>
        ))}
        {n > 1 && series.map((s, k) => (
          <path key={`a${s.nombre}`} d={`${trazo(s.valores)} L ${x(n - 1).toFixed(1)} ${y(0)} L ${x(0).toFixed(1)} ${y(0)} Z`} fill={`url(#l${id}${k})`} />
        ))}
        {series.map((s) => (
          <g key={s.nombre}>
            {n > 1 && <path d={trazo(s.valores)} fill="none" stroke={s.color} strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" />}
            {s.valores.map((v, i) => (
              <circle key={i} cx={x(i)} cy={y(v)} r={i === n - 1 ? 4.6 : 3.2} fill="#fff" stroke={s.color} strokeWidth="2.2">
                <title>{`${s.nombre}, ${etiquetas[i]}: ${formatoLargo(v)}`}</title>
              </circle>
            ))}
            {n > 0 && <text x={x(n - 1) + 9} y={yEtiqueta.get(s.nombre) ?? y(s.valores[n - 1]) + 4} fontSize="11.5" fontWeight="700" fill={s.color}>{formato(s.valores[n - 1])}</text>}
          </g>
        ))}
        {etiquetas.map((e, i) => (
          <text key={e + i} x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="#94a3b8">{e}</text>
        ))}
      </svg>
    </div>
  );
}
