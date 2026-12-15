import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Clock, MinusCircle, User } from 'lucide-react';
import type { MesMovimientos, PerfilPersona } from '../../../services/padron.service';
import { RANGOS_ANTIGUEDAD, RANGOS_EDAD } from '../padron/fechas';
import { AMBAR, AZUL, GRIS, MORADO, ROJO, SIN_DATO, VERDE, pctDe } from './perfil';
import { mesCorto, mesLegibleCapital, num1, plural } from './util';

/**
 * Gráficos de los reportes de RRHH (rediseño 2026-12-15, a pedido de Leidy: «mismos gráficos para todo»). Cada dato tiene
 * el gráfico que le corresponde: proporción con iconos para el sexo, pirámide para la edad, histograma para la antigüedad,
 * semáforo para el entrenamiento, ranking para provincias/cargos/entidades y la evolución del año en línea. SVG y divs a mano,
 * como el resto de los dashboards (sin librerías de gráficos). Todo lo que muestra una cifra es un botón que abre la lista.
 */

const TINTA = '#100F31';

/** Sección del dashboard: título claro y una línea de qué responde. */
export function SeccionRd({ titulo, texto, children }: { titulo: string; texto?: string; children: ReactNode }) {
  return (
    <section className="rd-sec">
      <header className="rd-sec-cab">
        <h2>{titulo}</h2>
        {texto && <p>{texto}</p>}
      </header>
      {children}
    </section>
  );
}

/** Selector chico de dos o tres vistas dentro de una tarjeta (mismo estilo que el del mapa de Ventas). */
export function Alternar<T extends string>({ opciones, valor, onChange, aria }: { opciones: { value: T; label: string }[]; valor: T; onChange: (v: T) => void; aria: string }) {
  return (
    <div className="admin-tabs dash-mapa-tipos rd-alternar" role="group" aria-label={aria}>
      {opciones.map((o) => (
        <button key={o.value} type="button" className={`admin-tab ${valor === o.value ? 'active' : ''}`} aria-pressed={valor === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

/** «SEGURIDAD» → «Seguridad» (solo para mostrar; el clic usa la etiqueta original). */
export const textoBonito = (t: string): string => (t.length > 2 && t === t.toUpperCase() ? t.charAt(0) + t.slice(1).toLowerCase() : t);

const teclaClic = (fn: () => void) => (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } };

// ───────────────────────────── Sexo: proporción con iconos ─────────────────────────────

/** Reparte `total` iconos en proporción a los valores (resto mayor), para que siempre sumen exactamente `total`. */
function repartir(valores: number[], total: number): number[] {
  const suma = valores.reduce((s, v) => s + v, 0);
  if (suma === 0) return valores.map(() => 0);
  const exactos = valores.map((v) => (v / suma) * total);
  const base = exactos.map(Math.floor);
  let falta = total - base.reduce((s, v) => s + v, 0);
  exactos.map((e, i) => ({ i, r: e - base[i] })).sort((a, b) => b.r - a.r).forEach(({ i }) => { if (falta > 0 && valores[i] > 0) { base[i]++; falta--; } });
  return base;
}

export function ProporcionSexo({ mujeres, hombres, sinDato, onAbrir }: { mujeres: number; hombres: number; sinDato: number; onAbrir: (etiqueta: string) => void }) {
  const conDato = mujeres + hombres;
  const [im, ih] = repartir([mujeres, hombres], 20);
  const iconos = conDato > 0 ? ([...Array(im).fill(MORADO), ...Array(ih).fill(AZUL)] as string[]) : (Array(20).fill('#e2e8f0') as string[]);
  const lado = (etiqueta: string, nombre: string, n: number, color: string) => (
    <button type="button" className="rd-sexo-lado" onClick={() => onAbrir(etiqueta)} disabled={n === 0} title={`Ver las ${n} personas`}>
      <span className="rd-sexo-nombre"><i style={{ background: color }} />{nombre}</span>
      <strong>{conDato > 0 ? pctDe(n, conDato) : '—'}</strong>
      <span className="rd-sexo-n">{plural(n, 'persona', 'personas')}</span>
    </button>
  );
  return (
    <div className="rd-sexo">
      <div className="rd-sexo-cifras">
        {lado('Femenino', 'Mujeres', mujeres, MORADO)}
        {lado('Masculino', 'Hombres', hombres, AZUL)}
      </div>
      <div className="rd-sexo-iconos" role="img" aria-label={`De cada 20 personas, ${im} son mujeres y ${ih} hombres`}>
        {iconos.map((c, i) => <User key={i} size={30} strokeWidth={2.2} color={c} fill={c} fillOpacity={0.35} />)}
      </div>
      <p className="rd-pie">
        Cada figura es el 5% de quienes tienen el dato ({conDato}).
        {sinDato > 0 && <> <button type="button" className="rd-link" onClick={() => onAbrir(SIN_DATO)}>{sinDato} sin dato de sexo</button></>}
      </p>
    </div>
  );
}

// ───────────────────────────── Edad: pirámide por sexo ─────────────────────────────

const ATENCION_EDAD = new Set(['Menos de 18', '18 a 25', '56 o más']);

export function PiramideEdad({ personas, onAbrir }: { personas: PerfilPersona[]; onAbrir: (titulo: string, filas: PerfilPersona[]) => void }) {
  const edadDe = (p: PerfilPersona) => p.g.edad?.[0] ?? SIN_DATO;
  const rangos = [...RANGOS_EDAD].reverse().filter((r) => r !== 'Menos de 18' || personas.some((p) => edadDe(p) === r));
  const filas = rangos.map((r) => {
    const del = personas.filter((p) => edadDe(p) === r);
    return { r, del, m: del.filter((p) => p.sexo === 'Femenino'), h: del.filter((p) => p.sexo === 'Masculino') };
  });
  const max = Math.max(1, ...filas.flatMap((f) => [f.m.length, f.h.length]));
  const sinEdad = personas.filter((p) => edadDe(p) === SIN_DATO);
  const barra = (lista: PerfilPersona[], color: string, lado: 'izq' | 'der', titulo: string) => (
    <button type="button" className={`rd-pir-barra rd-pir-barra--${lado}`} disabled={lista.length === 0} onClick={() => onAbrir(titulo, lista)} title={`${titulo}: ${lista.length}`}>
      <span style={{ width: `${(lista.length / max) * 100}%`, background: color }} />
      <em>{lista.length > 0 ? lista.length : ''}</em>
    </button>
  );
  return (
    <div className="rd-pir">
      <div className="rd-pir-fila rd-pir-cab" aria-hidden>
        <span className="rd-pir-lado-t" style={{ textAlign: 'right' }}><i style={{ background: MORADO }} />Mujeres</span>
        <span />
        <span className="rd-pir-lado-t"><i style={{ background: AZUL }} />Hombres</span>
        <span className="rd-pir-tot">Total</span>
      </div>
      {filas.map((f) => (
        <div key={f.r} className="rd-pir-fila">
          {barra(f.m, MORADO, 'izq', `Mujeres de ${f.r} años`)}
          <span className={`rd-pir-rango${ATENCION_EDAD.has(f.r) ? ' rd-pir-rango--ojo' : ''}`} title={ATENCION_EDAD.has(f.r) ? 'Rango a vigilar' : undefined}>{f.r}</span>
          {barra(f.h, AZUL, 'der', `Hombres de ${f.r} años`)}
          <button type="button" className="rd-pir-tot rd-link" disabled={f.del.length === 0} onClick={() => onAbrir(`Rango de edad: ${f.r}`, f.del)}>{f.del.length}</button>
        </div>
      ))}
      <p className="rd-pie">
        <span className="rd-pie-linea"><i className="rd-punto" style={{ background: AMBAR }} />Rangos a vigilar: menores de 26 y de 56 o más.</span>
        {sinEdad.length > 0 && <> <button type="button" className="rd-link" onClick={() => onAbrir('Edad: Sin dato', sinEdad)}>{sinEdad.length} sin fecha de nacimiento</button></>}
      </p>
    </div>
  );
}

// ───────────────────────────── Antigüedad: histograma por año ─────────────────────────────

const TRAMOS = [
  { et: 'Menos de 1', min: 0, max: 12, grupo: 0 },
  { et: '1', min: 12, max: 24, grupo: 1 },
  { et: '2', min: 24, max: 36, grupo: 1 },
  { et: '3', min: 36, max: 48, grupo: 2 },
  { et: '4', min: 48, max: 60, grupo: 2 },
  { et: '5 a 9', min: 60, max: 120, grupo: 3 },
  { et: '10 o más', min: 120, max: Infinity, grupo: 3 },
];
/** Azules de claro a oscuro: más antigüedad, más tinta. */
const TONOS_ANTIG = ['#90cdf4', '#4299e1', '#2b6cb0', '#1a365d'];

export function HistogramaAntiguedad({ personas, conteoRangos, onAbrir }: {
  personas: PerfilPersona[];
  conteoRangos: { etiqueta: string; cantidad: number }[];
  onAbrir: (titulo: string, filas: PerfilPersona[]) => void;
}) {
  const cols = TRAMOS.map((t) => ({ ...t, del: personas.filter((p) => p.antiguedadMeses !== null && p.antiguedadMeses >= t.min && p.antiguedadMeses < t.max) }));
  const max = Math.max(1, ...cols.map((c) => c.del.length));
  const sin = personas.filter((p) => p.antiguedadMeses === null);
  const total = personas.length - sin.length;
  return (
    <div className="rd-hist">
      <div className="rd-hist-plot">
        {cols.map((c) => (
          <div key={c.et} className="rd-hist-col">
            <button type="button" className="rd-hist-b" disabled={c.del.length === 0}
              style={{ height: `${Math.max(c.del.length > 0 ? 3 : 0, (c.del.length / max) * 100)}%`, background: TONOS_ANTIG[c.grupo] }}
              onClick={() => onAbrir(`Antigüedad: ${c.et === 'Menos de 1' ? 'menos de 1 año' : c.et === '1' ? '1 año' : `${c.et} años`}`, c.del)}
              aria-label={`${c.et} años: ${c.del.length} personas`}>
              {c.del.length > 0 && <em>{c.del.length}</em>}
              <span className="rd-tip" role="presentation">
                <b>{c.et === 'Menos de 1' ? 'Menos de 1 año' : c.et === '1' ? '1 año' : `${c.et} años`}</b>
                <span>{plural(c.del.length, 'persona', 'personas')} · {pctDe(c.del.length, total)}</span>
              </span>
            </button>
          </div>
        ))}
      </div>
      <div className="rd-hist-eje" aria-hidden>{cols.map((c) => <span key={c.et}>{c.et}</span>)}</div>
      <p className="rd-hist-titulo-eje">Años en la empresa (desde el ingreso vigente)</p>
      <ul className="rd-chips">
        {RANGOS_ANTIGUEDAD.map((r, i) => {
          const n = conteoRangos.find((x) => x.etiqueta === r)?.cantidad ?? 0;
          return (
            <li key={r}>
              <button type="button" disabled={n === 0} onClick={() => onAbrir(`Antigüedad: ${r}`, personas.filter((p) => p.g.antiguedad?.[0] === r))}>
                <i style={{ background: TONOS_ANTIG[i] }} />{r}<b>{n}</b>
              </button>
            </li>
          );
        })}
      </ul>
      {sin.length > 0 && <p className="rd-pie"><button type="button" className="rd-link" onClick={() => onAbrir('Antigüedad: Sin dato', sin)}>{sin.length} sin fecha de ingreso</button></p>}
    </div>
  );
}

// ───────────────────────────── Ranking (provincias, cargos, entidades, puestos, motivos) ─────────────────────────────

export interface FilaRanking { etiqueta: string; cantidad: number; color?: string; nota?: string }

export function Ranking({ filas, total, limite = 6, color = AZUL, multiple, onAbrir, vacio = 'Sin personas con este filtro.', unidad = ['persona', 'personas'] }: {
  filas: FilaRanking[];
  total: number;
  limite?: number;
  color?: string;
  /** Una persona puede contar en varias filas: no se muestra el porcentaje. */
  multiple?: boolean;
  onAbrir: (etiqueta: string) => void;
  vacio?: string;
  unidad?: [string, string];
}) {
  const [todos, setTodos] = useState(false);
  const con = filas.filter((f) => f.etiqueta !== SIN_DATO && f.cantidad > 0);
  const sin = filas.find((f) => f.etiqueta === SIN_DATO && f.cantidad > 0);
  const visibles = todos ? con : con.slice(0, limite);
  const max = Math.max(1, ...con.map((f) => f.cantidad));
  if (con.length === 0 && !sin) return <p className="rd-vacio-txt">{vacio}</p>;
  return (
    <div className="rd-rank">
      <ol>
        {visibles.map((f, i) => (
          <li key={f.etiqueta}>
            <button type="button" onClick={() => onAbrir(f.etiqueta)} title={`Ver ${plural(f.cantidad, unidad[0], unidad[1])}: ${f.etiqueta}`}>
              <span className="rd-rank-n">{i + 1}</span>
              <span className="rd-rank-cuerpo">
                <span className="rd-rank-fila">
                  <span className="rd-rank-et">{textoBonito(f.etiqueta)}{f.nota && <small>{f.nota}</small>}</span>
                  <b>{f.cantidad}</b>
                  {!multiple && <span className="rd-rank-p">{pctDe(f.cantidad, total)}</span>}
                </span>
                <span className="rd-rank-pista"><span style={{ width: `${Math.max(1.5, (f.cantidad / max) * 100)}%`, background: f.color ?? color }} /></span>
              </span>
            </button>
          </li>
        ))}
      </ol>
      <div className="rd-rank-pie">
        {con.length > limite && (
          <button type="button" className="rd-link" onClick={() => setTodos((v) => !v)}>{todos ? `Ver solo los ${limite} primeros` : `Ver todos (${con.length})`}</button>
        )}
        {sin && <button type="button" className="rd-link rd-link--gris" onClick={() => onAbrir(SIN_DATO)}>{sin.cantidad} sin dato</button>}
      </div>
    </div>
  );
}

// ───────────────────────────── Reparto en dos (área, público o privado) ─────────────────────────────

export function RepartoDos({ titulo, partes, total, onAbrir }: {
  titulo: string;
  partes: { etiqueta: string; cantidad: number; color: string }[];
  total: number;
  onAbrir: (etiqueta: string) => void;
}) {
  const con = partes.filter((p) => p.cantidad > 0);
  const suma = con.reduce((s, p) => s + p.cantidad, 0);
  return (
    <div className="rd-dos">
      <span className="rd-dos-t">{titulo}</span>
      <div className="rd-dos-barra">
        {suma === 0 ? <span style={{ flex: 1, background: '#eef1f5' }} /> : con.map((p) => (
          <button key={p.etiqueta} type="button" style={{ flexGrow: p.cantidad, background: p.color }} onClick={() => onAbrir(p.etiqueta)} title={`${textoBonito(p.etiqueta)}: ${p.cantidad} (${pctDe(p.cantidad, total)})`} aria-label={`${textoBonito(p.etiqueta)}: ${p.cantidad}. Ver la lista`} />
        ))}
      </div>
      <div className="rd-dos-ley">
        {con.map((p) => (
          <button key={p.etiqueta} type="button" className="rd-dos-item" onClick={() => onAbrir(p.etiqueta)}>
            <i style={{ background: p.color }} />{textoBonito(p.etiqueta)} <b>{pctDe(p.cantidad, total)}</b><span>{p.cantidad}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ───────────────────────────── Entrenamiento: semáforo ─────────────────────────────

const ESTADOS_ENTR = [
  { et: 'Vigente', color: VERDE, fondo: '#f0fff4', borde: '#c6f6d5', Icono: CheckCircle2, texto: 'Al día' },
  { et: 'Por vencer', color: AMBAR, fondo: '#fffaf0', borde: '#fbd38d', Icono: Clock, texto: 'Vence en 30 días o menos' },
  { et: 'Vencido', color: ROJO, fondo: '#fff5f5', borde: '#fed7d7', Icono: AlertTriangle, texto: 'Hay que renovarlo' },
] as const;

export function SemaforoEntrenamiento({ filas, onAbrir }: { filas: { etiqueta: string; cantidad: number }[]; onAbrir: (etiqueta: string) => void }) {
  const n = (et: string) => filas.find((f) => f.etiqueta === et)?.cantidad ?? 0;
  const otras = filas.filter((f) => !ESTADOS_ENTR.some((e) => e.et === f.etiqueta) && f.cantidad > 0);
  const base = ESTADOS_ENTR.reduce((s, e) => s + n(e.et), 0);
  return (
    <div className="rd-sem">
      {ESTADOS_ENTR.map(({ et, color, fondo, borde, Icono, texto }) => {
        const v = n(et);
        return (
          <button key={et} type="button" className="rd-sem-t" disabled={v === 0} onClick={() => onAbrir(et)}
            style={{ ['--sem' as string]: color, background: v > 0 ? fondo : '#f8fafc', borderColor: v > 0 ? borde : 'var(--v-linea)' }}>
            <Icono size={18} color={v > 0 ? color : GRIS} />
            <span className="rd-sem-cuerpo">
              <span className="rd-sem-et">{et}</span>
              <span className="rd-sem-d">{texto}</span>
            </span>
            <strong style={{ color: v > 0 ? color : GRIS }}>{v}</strong>
            <span className="rd-sem-p">{base > 0 ? pctDe(v, base) : '—'}</span>
          </button>
        );
      })}
      {otras.map((f) => (
        <button key={f.etiqueta} type="button" className="rd-link rd-link--gris rd-sem-otro" onClick={() => onAbrir(f.etiqueta)}>
          <MinusCircle size={13} /> {f.cantidad} {f.etiqueta === SIN_DATO ? 'sin dato de entrenamiento' : f.etiqueta.toLowerCase()}
        </button>
      ))}
    </div>
  );
}

// ───────────────────────────── Altas y salidas: evolución del año ─────────────────────────────

/** Escala «bonita» para el eje de la plantilla (no empieza en cero: es una línea, interesa la variación). */
function escalaPlantilla(vals: number[]) {
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const rango = Math.max(4, hi - lo);
  const paso0 = rango / 3;
  const base = 10 ** Math.floor(Math.log10(paso0));
  const paso = [1, 2, 5, 10].map((m) => m * base).find((u) => u >= paso0) ?? base * 10;
  const min = Math.max(0, Math.floor((lo - paso * 0.5) / paso) * paso);
  const max = Math.ceil((hi + paso * 0.5) / paso) * paso;
  const guias: number[] = [];
  for (let g = min; g <= max + 1e-9; g += paso) guias.push(Math.round(g));
  return { min, max, guias };
}

export function EvolucionPlantilla({ meses, mesActual, onAltas, onSalidas }: {
  meses: MesMovimientos[];
  /** Mes que se resalta en el eje (el de hoy si es el año en curso). */
  mesActual?: string;
  onAltas: (m: MesMovimientos) => void;
  onSalidas: (m: MesMovimientos) => void;
}) {
  const [foco, setFoco] = useState<number | null>(null);
  const n = meses.length;
  const W = 1000, H = 336, pl = 54, pr = 20;
  const banda = (W - pl - pr) / Math.max(1, n);
  const cx = (i: number) => pl + banda * (i + 0.5);
  // Panel de arriba: plantilla activa al cierre de cada mes.
  const t0 = 26, t1 = 150;
  const vals = meses.map((m) => m.activosCierre);
  const esc = escalaPlantilla(vals.length ? vals : [0]);
  const yP = (v: number) => t1 - ((v - esc.min) / Math.max(1, esc.max - esc.min)) * (t1 - t0);
  const linea = meses.map((m, i) => `${i === 0 ? 'M' : 'L'} ${cx(i).toFixed(1)} ${yP(m.activosCierre).toFixed(1)}`).join(' ');
  const area = n > 1 ? `${linea} L ${cx(n - 1).toFixed(1)} ${t1} L ${cx(0).toFixed(1)} ${t1} Z` : '';
  // Panel de abajo: altas hacia arriba y salidas hacia abajo, desde una misma línea base.
  const base = 246, alto = 52;
  const maxMov = Math.max(1, ...meses.flatMap((m) => [m.altas, m.salidas]));
  const h = (v: number) => (v / maxMov) * alto;
  const bw = Math.min(30, banda * 0.46);
  const f = foco !== null ? meses[foco] : null;

  return (
    <div className="rd-evo">
      <ul className="dash-lineas-leyenda">
        <li><i style={{ background: TINTA }} />Personal activo al cierre del mes</li>
        <li><i style={{ background: 'var(--rd-entra)', height: 10, width: 10, borderRadius: 3 }} />Altas</li>
        <li><i style={{ background: 'var(--rd-sale)', height: 10, width: 10, borderRadius: 3 }} />Salidas</li>
      </ul>
      <div className="rd-evo-lienzo" onMouseLeave={() => setFoco(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Personal activo, altas y salidas por mes" style={{ display: 'block' }}>
          <defs>
            <linearGradient id="rd-evo-area" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={TINTA} stopOpacity="0.14" />
              <stop offset="100%" stopColor={TINTA} stopOpacity="0" />
            </linearGradient>
          </defs>
          {/* Bandas de cada mes: resaltan al pasar el ratón */}
          {meses.map((m, i) => (
            <rect key={`b${m.mes}`} x={pl + banda * i + 2} y={8} width={banda - 4} height={H - 30} rx={8}
              fill={foco === i ? 'rgba(16,15,49,0.045)' : 'transparent'} onMouseEnter={() => setFoco(i)} />
          ))}
          {esc.guias.map((g) => (
            <g key={g} pointerEvents="none">
              <line x1={pl} x2={W - pr} y1={yP(g)} y2={yP(g)} stroke="#e2e8f0" strokeDasharray="3 4" />
              <text x={pl - 10} y={yP(g) + 4} textAnchor="end" fontSize="12" fill="#94a3b8">{g}</text>
            </g>
          ))}
          {area && <path d={area} fill="url(#rd-evo-area)" pointerEvents="none" />}
          {n > 1 && <path d={linea} fill="none" stroke={TINTA} strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" pointerEvents="none" />}
          {meses.map((m, i) => (
            <g key={`p${m.mes}`} pointerEvents="none">
              <circle cx={cx(i)} cy={yP(m.activosCierre)} r={foco === i || i === n - 1 ? 5 : 3.6} fill="#fff" stroke={TINTA} strokeWidth="2.2" />
              <text x={cx(i)} y={yP(m.activosCierre) - 11} textAnchor="middle" fontSize="12.5" fontWeight="700" fill={TINTA}>{m.activosCierre}</text>
            </g>
          ))}
          {/* Altas y salidas */}
          <line x1={pl} x2={W - pr} y1={base} y2={base} stroke="#cbd5e0" />
          <text x={pl - 10} y={base - alto / 2 + 4} textAnchor="end" fontSize="11.5" fill="#64748b">Altas</text>
          <text x={pl - 10} y={base + alto / 2 + 4} textAnchor="end" fontSize="11.5" fill="#64748b">Salidas</text>
          {meses.map((m, i) => (
            <g key={`m${m.mes}`} onMouseEnter={() => setFoco(i)}>
              {m.altas > 0 && (
                <g role="button" tabIndex={0} className="rd-evo-barra" aria-label={`Altas de ${mesLegibleCapital(m.mes)}: ${m.altas}. Ver la lista`}
                  onClick={() => onAltas(m)} onKeyDown={teclaClic(() => onAltas(m))} onFocus={() => setFoco(i)}>
                  <rect x={cx(i) - bw / 2} y={base - h(m.altas)} width={bw} height={h(m.altas)} rx={4} fill="var(--rd-entra)" />
                  <text x={cx(i)} y={base - h(m.altas) - 5} textAnchor="middle" fontSize="11.5" fontWeight="700" fill={TINTA}>{m.altas}</text>
                </g>
              )}
              {m.salidas > 0 && (
                <g role="button" tabIndex={0} className="rd-evo-barra" aria-label={`Salidas de ${mesLegibleCapital(m.mes)}: ${m.salidas}. Ver la lista`}
                  onClick={() => onSalidas(m)} onKeyDown={teclaClic(() => onSalidas(m))} onFocus={() => setFoco(i)}>
                  <rect x={cx(i) - bw / 2} y={base} width={bw} height={h(m.salidas)} rx={4} fill="var(--rd-sale)" />
                  <text x={cx(i)} y={base + h(m.salidas) + 14} textAnchor="middle" fontSize="11.5" fontWeight="700" fill={TINTA}>{m.salidas}</text>
                </g>
              )}
              {m.altas === 0 && m.salidas === 0 && <text x={cx(i)} y={base + 4} textAnchor="middle" fontSize="11" fill="#cbd5e0" pointerEvents="none">·</text>}
            </g>
          ))}
          {meses.map((m, i) => (
            <text key={`e${m.mes}`} x={cx(i)} y={H - 4} textAnchor="middle" fontSize="12.5" fontWeight={m.mes === mesActual ? 800 : 500}
              fill={m.mes === mesActual ? TINTA : '#64748b'} pointerEvents="none" style={{ textTransform: 'capitalize' }}>{mesCorto(m.mes)}</text>
          ))}
        </svg>
        {f && foco !== null && (
          <div className={`rd-evo-tip${foco >= n - 3 ? ' rd-evo-tip--izq' : ''}`} style={{ left: `${(cx(foco) / W) * 100}%` }} role="status">
            <b>{mesLegibleCapital(f.mes)}</b>
            <span>Activos al cierre: <strong>{f.activosCierre}</strong> (empezó con {f.activosInicio})</span>
            <span><i style={{ background: 'var(--rd-entra)' }} />{plural(f.altas, 'alta', 'altas')}{f.reingresos > 0 ? `, ${plural(f.reingresos, 'reingreso', 'reingresos')}` : ''}</span>
            <span><i style={{ background: 'var(--rd-sale)' }} />{plural(f.salidas, 'salida', 'salidas')} ({f.salidasQueCuentan} cuentan)</span>
            <span>Rotación neta: <strong>{f.rotacionNeta === null ? '—' : `${num1(f.rotacionNeta)}%`}</strong></span>
            {(f.altas > 0 || f.salidas > 0) && <small>Pulsa una barra para ver las personas.</small>}
          </div>
        )}
      </div>
    </div>
  );
}

// ───────────────────────────── Rotación: indicador del mes ─────────────────────────────

/** Rotación del último mes con su variación frente al anterior (en puntos). Subir es malo (rojo); bajar, bueno (verde). */
export function variacionRotacion(meses: MesMovimientos[]): { mes: MesMovimientos | null; previo: MesMovimientos | null; delta: number | null } {
  const mes = meses[meses.length - 1] ?? null;
  const previo = meses[meses.length - 2] ?? null;
  const delta = mes?.rotacionNeta !== null && mes?.rotacionNeta !== undefined && previo?.rotacionNeta !== null && previo?.rotacionNeta !== undefined
    ? Math.round((mes.rotacionNeta - previo.rotacionNeta) * 10) / 10 : null;
  return { mes, previo, delta };
}

export function TextoVariacion({ delta, previo, corto }: { delta: number | null; previo: MesMovimientos | null; corto?: boolean }) {
  if (delta === null || !previo) return <span className="rd-var rd-var--igual">Sin mes anterior para comparar</span>;
  const nombre = corto ? `${mesCorto(previo.mes)}.` : mesLegibleCapital(previo.mes).split(' de ')[0].toLowerCase();
  if (delta === 0) return <span className="rd-var rd-var--igual">Igual que en {nombre}</span>;
  return (
    <span className={`rd-var ${delta > 0 ? 'rd-var--sube' : 'rd-var--baja'}`}>
      {delta > 0 ? '▲' : '▼'} {num1(Math.abs(delta))} pts vs {nombre}
    </span>
  );
}

// ───────────────────────────── Rotación por sexo ─────────────────────────────

export function RotacionSexo({ filas, onAbrir }: {
  filas: { sexo: string; salidas: number; activosInicio: number; activosCierre: number; rotacionBruta: number | null }[];
  onAbrir: (sexo: string) => void;
}) {
  const visibles = filas.filter((s) => s.sexo !== SIN_DATO || s.salidas > 0 || s.activosCierre > 0);
  const max = Math.max(1, ...visibles.map((s) => s.rotacionBruta ?? 0));
  const nombre = (s: string) => (s === 'Femenino' ? 'Mujeres' : s === 'Masculino' ? 'Hombres' : 'Sin dato de sexo');
  const color = (s: string) => (s === 'Femenino' ? MORADO : s === 'Masculino' ? AZUL : GRIS);
  return (
    <div className="rd-rotsex">
      {visibles.map((s) => (
        <div key={s.sexo} className={`rd-rotsex-f${s.sexo === SIN_DATO ? ' rd-rotsex-f--sin' : ''}`}>
          <div className="rd-rotsex-cab">
            <span className="rd-rotsex-n"><i style={{ background: color(s.sexo) }} />{nombre(s.sexo)}</span>
            <strong>{s.rotacionBruta === null ? '—' : `${num1(s.rotacionBruta)}%`}</strong>
          </div>
          <span className="rd-rank-pista"><span style={{ width: `${s.rotacionBruta ? Math.max(2, (s.rotacionBruta / max) * 100) : 0}%`, background: color(s.sexo) }} /></span>
          <span className="rd-rotsex-d">
            {s.salidas === 0 ? 'Sin salidas' : <button type="button" className="rd-link" onClick={() => onAbrir(s.sexo)}>{plural(s.salidas, 'salida', 'salidas')}</button>}
            {` · empezó el año con ${s.activosInicio}, cierra con ${s.activosCierre}`}
          </span>
        </div>
      ))}
      <p className="rd-pie">Rotación bruta: todas las salidas del año ÷ promedio de personas de ese sexo en servicio.</p>
    </div>
  );
}
