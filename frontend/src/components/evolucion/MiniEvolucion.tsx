import { useNavigate } from 'react-router-dom';
import EnlaceModulo from '../common/EnlaceModulo';
import type { ResumenEvolucion, SerieEvolucion } from '../../services/evolucion.service';
import { etiquetaMes, indiceComparable, ultimoConDato, serieTotal, valorCompleto, valorCorto, variacion } from './formato';
import { MODULOS_EVOLUCION } from './modulos';
import '../../styles/evolucion.css';

const W = 260, H = 64, PAD = 4;

/** Tarjeta del Dashboard de Gerencia: cifra del último mes, cuánto cambió y una mini-línea de los últimos 12 meses. */
export default function MiniEvolucion({ datos }: { datos: ResumenEvolucion }) {
  const navigate = useNavigate();
  const modulo = MODULOS_EVOLUCION[datos.modulo];
  const serie: SerieEvolucion = datos.serieResumen === '*' ? serieTotal(datos) : datos.series.find((s) => s.clave === datos.serieResumen) ?? datos.series[0];
  const i = ultimoConDato(serie.puntos, indiceComparable(datos, serie.puntos));
  // La mini-línea llega hasta el último mes completo (un mes a medias haría caer la línea sin que haya caído nada).
  const puntos = serie.puntos.slice(0, i + 1);
  const actual = puntos[i]?.valor ?? null;
  const vMes = variacion(datos.unidad, actual, i > 0 ? puntos[i - 1].valor : null);
  const vAnio = variacion(datos.unidad, actual, serie.anioAnterior[i]?.valor ?? null);
  const validos = puntos.filter((p) => p.valor !== null).map((p) => p.valor as number);
  const max = Math.max(...validos, 1e-9), min = datos.unidad === 'pct' || datos.unidad === 'dias' ? Math.min(...validos) : 0;
  const x = (k: number) => PAD + (k * (W - 2 * PAD)) / Math.max(puntos.length - 1, 1);
  const y = (v: number) => PAD + (1 - (v - min) / (max - min || 1)) * (H - 2 * PAD);
  const trazo = puntos.flatMap((p, k) => (p.valor === null ? [] : [`${k === 0 || puntos[k - 1].valor === null ? 'M' : 'L'} ${x(k).toFixed(1)} ${y(p.valor).toFixed(1)}`])).join(' ');
  const hayDatos = validos.some((v) => v !== 0);
  const ir = () => navigate(`/gerencia/${datos.modulo}`);
  const cuando = datos.valor === 'stock' && puntos[i]?.mes === datos.mesActual ? 'hoy' : etiquetaMes(puntos[i]?.mes ?? '');
  const dentro = (v: ReturnType<typeof variacion>, t: string) => v && (
    <span className={`evo-var${v.sube === null ? '' : v.sube ? ' evo-var--sube' : ' evo-var--baja'}`}>{v.sube === null ? '' : v.sube ? '▲ ' : '▼ '}{v.texto} <small>{t}</small></span>
  );
  return (
    <div className="evo-mini" role="link" tabIndex={0} onClick={ir} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ir(); } }}
      aria-label={`${modulo?.label ?? datos.modulo}: ${datos.titulo}. Ver el detalle`}>
      <p className="evo-mini-modulo">{modulo?.label ?? datos.modulo}</p>
      <h3 className="evo-mini-titulo">{datos.titulo}</h3>
      <div className="evo-mini-cifra">
        <strong>{valorCompleto(datos.unidad, actual)}</strong><span>{serie.clave === '*' || datos.series.length === 1 ? cuando : `${serie.nombre} · ${cuando}`}</span>
      </div>
      <div className="evo-mini-cifra">
        {dentro(vMes, i > 0 ? `vs ${etiquetaMes(puntos[i - 1].mes)}` : '')}
        {dentro(vAnio, serie.anioAnterior[i]?.mes ? `vs ${etiquetaMes(serie.anioAnterior[i].mes)}` : '')}
      </div>
      {hayDatos ? (
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Últimos ${puntos.length} meses de ${datos.titulo}`}>
          {trazo && <path d={`${trazo} L ${x(puntos.length - 1)} ${H - PAD} L ${x(0)} ${H - PAD} Z`} fill={serie.color} opacity="0.12" stroke="none" />}
          <path d={trazo} fill="none" stroke={serie.color} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          {puntos[puntos.length - 1].valor !== null && <circle cx={x(puntos.length - 1)} cy={y(puntos[puntos.length - 1].valor as number)} r="3.4" fill="#fff" stroke={serie.color} strokeWidth="2" />}
        </svg>
      ) : (
        <p className="evo-vacio" style={{ padding: '14px 8px', fontSize: '0.78rem' }}>Todavía no hay datos</p>
      )}
      <div className="evo-mini-pie">
        <span>Máximo {valorCorto(datos.unidad, max)}</span>
        <EnlaceModulo to={modulo?.ruta ?? datos.ruta} onClick={(e) => e.stopPropagation()}>Abrir {modulo?.label ?? 'módulo'} →</EnlaceModulo>
      </div>
    </div>
  );
}
