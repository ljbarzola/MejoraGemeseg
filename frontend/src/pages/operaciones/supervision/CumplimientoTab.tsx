import { conUnidad } from '../../../utils/plural';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { MapPin, Settings } from 'lucide-react';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import SelectorPropio from '../../../components/common/SelectorPropio';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import FiltroTipoEntidad from '../../../components/common/FiltroTipoEntidad';
import { useFiltroEntidad } from '../../../hooks/useTipoEntidad';
import { filtroDeValores, VACIO, type FiltrosColumna } from '../../../utils/columnFilters';
import { enlaceMapa } from '../../../utils/ubicacionActual';
import { getConfigSupervision, getCumplimientoSupervision, getVisitas, guardarConfigSupervision } from '../../../services/supervision.service';
import type { ConfigSupervision, CumplimientoSupervision, DiaSinVisita, EstadoUbicacion, PuestoSinVisita, VisitaSupervision } from '../../../types/supervision';
import { UBICACION_ESTILO, fechaCorta, fechaLarga, mensajeErrorSupervision } from './supervisionUi';
import './supervision.css';

const PRESENTE_TEXTO = { SI: 'Sí estaba', NO: 'No estaba', NO_APLICA: 'No aplica' } as const;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS_SEMANA = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
/** Estado del cumplimiento: 90 % o más bien, 70-89 % a vigilar, menos de 70 % mal. */
export const colorPct = (p: number | null) => (p === null ? '#a0aec0' : p >= 90 ? '#2f855a' : p >= 70 ? '#b7791f' : '#c53030');
const diaMes = (iso: string) => `${Number(iso.slice(8, 10))} ${MESES[Number(iso.slice(5, 7)) - 1]}`;
const ORDEN_UBIC: EstadoUbicacion[] = ['DENTRO', 'FUERA', 'SIN_REFERENCIA', 'SIN_UBICACION'];
const COLOR_UBIC: Record<EstadoUbicacion, string> = { DENTRO: '#2f855a', FUERA: '#c53030', SIN_REFERENCIA: '#2b6cb0', SIN_UBICACION: '#a0aec0' };
const TEXTO_UBIC: Record<EstadoUbicacion, string> = { DENTRO: 'En el puesto', FUERA: 'Fuera del puesto', SIN_REFERENCIA: 'Puesto sin ubicación fijada', SIN_UBICACION: 'No dio su ubicación' };
const PERIODOS = [
  { dias: 7, texto: 'Últimos 7 días' },
  { dias: 30, texto: 'Últimos 30 días' },
  { dias: 90, texto: 'Últimos 90 días' },
  { dias: 180, texto: 'Últimos 6 meses' },
];
const num = (n: number) => n.toLocaleString('es-EC');
const plural = (n: number, uno: string, varios: string) => `${num(n)} ${n === 1 ? uno : varios}`;

type Vista = 'faltas' | 'visitas' | 'puestos';
type Supervisor = CumplimientoSupervision['porSupervisor'][number];

/** Cajita oscura que aparece al pasar el mouse o con el foco: dice CUÁLES están detrás de una cifra. */
function Tip({ titulo, filas, vacio }: { titulo: string; filas: string[]; vacio?: string }) {
  return (
    <span className="sv-tip2" role="tooltip">
      <b>{titulo}</b>
      {filas.length === 0 ? <span>{vacio ?? 'Ninguno.'}</span> : filas.map((f) => <span key={f}>{f}</span>)}
    </span>
  );
}

/**
 * Pestaña «Cumplimiento» como tablero: todo responde al periodo elegido. Cifras arriba, cómo va en el tiempo y dónde estaba el
 * supervisor al registrar, quién cumple y qué puestos esperan visita, y abajo el detalle en tablas con filtros por columna. Cada cifra,
 * barra o fila abre su detalle con el filtro puesto.
 */
export default function CumplimientoTab({ puedeEditar }: { puedeEditar: boolean }) {
  const [dias, setDias] = useState(30);
  const [c, setC] = useState<CumplimientoSupervision | null>(null);
  const [visitas, setVisitas] = useState<VisitaSupervision[]>([]);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(true);
  const [ajustes, setAjustes] = useState(false);
  const [todosSup, setTodosSup] = useState(false);
  const [vista, setVista] = useEstadoRecordado<Vista>('vista', 'faltas');
  const detalleRef = useRef<HTMLDivElement>(null);

  const cargar = () => {
    setCargando(true);
    setError('');
    getCumplimientoSupervision(dias)
      .then(async (cu) => {
        const vi = await getVisitas({ desde: cu.desde, hasta: cu.hasta });
        setC(cu);
        setVisitas(vi);
      })
      .catch((err) => setError(mensajeErrorSupervision(err, 'No se pudo cargar el cumplimiento.')))
      .finally(() => setCargando(false));
  };
  useEffect(cargar, [dias]);

  const porTipo = useFiltroEntidad();
  const cfFal = useColumnFilters<DiaSinVisita>((c?.faltantes ?? []).filter((f) => porTipo.coincide({ nombre: f.entidad })), [
    { key: 'fecha', etiqueta: 'Día', tipo: 'fecha', getValue: (f) => f.fecha },
    { key: 'puesto', etiqueta: 'Puesto', tipo: 'texto', getValue: (f) => f.puesto },
    { key: 'entidad', etiqueta: 'Entidad', tipo: 'valores', vacio: 'Sin entidad', getValues: (f) => (f.entidad ? { valor: f.entidad, etiqueta: f.entidad } : null) },
    { key: 'supervisor', etiqueta: 'Supervisor', tipo: 'valores', vacio: 'Sin supervisor', getValues: (f) => (f.supervisor ? { valor: f.supervisor, etiqueta: f.supervisor } : null) },
  ]);
  const cfVis = useColumnFilters<VisitaSupervision>(visitas, [
    { key: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', getValue: (v) => v.fecha },
    { key: 'puesto', etiqueta: 'Puesto', tipo: 'valores', getValues: (v) => ({ valor: String(v.puestoId), etiqueta: v.puestoNombre }) },
    { key: 'supervisor', etiqueta: 'Supervisor', tipo: 'valores', getValues: (v) => ({ valor: v.supervisorNombre, etiqueta: v.supervisorNombre }) },
    { key: 'presente', etiqueta: 'Guardia', tipo: 'valores', orden: ['SI', 'NO', 'NO_APLICA'], getValues: (v) => ({ valor: v.guardiaPresente, etiqueta: PRESENTE_TEXTO[v.guardiaPresente] }) },
    { key: 'ubicacion', etiqueta: 'Ubicación', tipo: 'valores', orden: ORDEN_UBIC, etiquetasConocidas: Object.fromEntries(Object.entries(UBICACION_ESTILO).map(([k, v]) => [k, v.texto])), getValues: (v) => ({ valor: v.ubicacion, etiqueta: UBICACION_ESTILO[v.ubicacion].texto }) },
  ]);
  const cfSin = useColumnFilters<PuestoSinVisita>((c?.puestosSinVisita.lista ?? []).filter((p) => porTipo.coincide({ nombre: p.entidad })), [
    { key: 'puesto', etiqueta: 'Puesto', tipo: 'texto', getValue: (p) => p.puesto },
    { key: 'entidad', etiqueta: 'Entidad', tipo: 'valores', getValues: (p) => ({ valor: p.entidad, etiqueta: p.entidad }) },
    { key: 'supervisor', etiqueta: 'Supervisor', tipo: 'valores', vacio: 'Sin supervisor', getValues: (p) => (p.supervisor ? { valor: p.supervisor, etiqueta: p.supervisor } : null) },
    { key: 'diasSin', etiqueta: 'Días sin visita', tipo: 'numero', getValue: (p) => p.diasSin ?? 9999 },
  ]);
  const cfs = { faltas: cfFal, visitas: cfVis, puestos: cfSin };

  /** Abre el detalle en la vista pedida, con solo esos filtros, y baja hasta él. */
  const abrir = (v: Vista, filtros: FiltrosColumna = {}) => {
    setVista(v);
    cfs[v].limpiar();
    cfs[v].fijarVarios(filtros);
    window.setTimeout(() => detalleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  // Supervisores de mayor a menor cumplimiento; los días sin supervisor asignado van aparte.
  const ranking = useMemo(
    () =>
      (c?.porSupervisor ?? [])
        .filter((s) => s.clave !== 'sin' && s.cumplimiento !== null)
        .sort((a, b) => (b.cumplimiento ?? 0) - (a.cumplimiento ?? 0) || b.planificadas - a.planificadas),
    [c],
  );
  const sinAsignar = c?.porSupervisor.find((s) => s.clave === 'sin') ?? null;

  const t = c?.total;
  const variacion = c && t?.cumplimiento !== null && c.anterior.cumplimiento !== null ? (t!.cumplimiento as number) - (c.anterior.cumplimiento as number) : null;
  const fuera = c?.visitas.ubicaciones.FUERA ?? 0;
  const pctFuera = c && c.visitas.total ? Math.round((fuera / c.visitas.total) * 100) : null;
  // Puestos que más días quedaron sin visita en el periodo (para el tooltip de la cifra).
  const peoresPuestos = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of c?.faltantes ?? []) m.set(f.puesto, (m.get(f.puesto) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([p, n]) => `${p}: ${plural(n, 'día', 'días')}`);
  }, [c]);
  const puestosConFalta = useMemo(() => new Set((c?.faltantes ?? []).map((f) => f.puestoId)).size, [c]);
  const MAX_SUP = 6;

  return (
    <div className="sv">
      {error && <div className="form-error">{error}</div>}
      <div className="dash-barra">
        <label className="sv-campo">
          Periodo
          <div style={{ minWidth: 190 }}>
            <SelectorPropio value={String(dias)} onChange={(v) => setDias(Number(v))} options={PERIODOS.map((p) => ({ value: String(p.dias), label: p.texto }))} />
          </div>
        </label>
        {c && <p className="sv-barra-nota">Del {fechaLarga(c.desde)} al {fechaLarga(c.hasta)} (incluye hoy{c.pendientesHoy ? `; ${plural(c.pendientesHoy, 'visita de hoy aún por hacer no cuenta', 'visitas de hoy aún por hacer no cuentan')} hasta que termine el día` : ''}). Pulsa una cifra para ver el detalle.</p>}
        {puedeEditar && (
          <button type="button" className="btn-secondary" style={{ marginLeft: c ? 0 : 'auto' }} onClick={() => setAjustes(true)}><Settings size={15} /> Ajustes</button>
        )}
      </div>
      {cargando && !c && <div className="loading-state">Cargando...</div>}

      {c && t && (
        <>
          <div className="dash-kpis sv-kpis">
            <button type="button" className="dash-kpi sv-con-tip" style={{ ['--kpi' as string]: colorPct(t.cumplimiento) }} onClick={() => abrir('faltas')}>
              <span className="dash-kpi-t">Cumplimiento</span>
              <span className="sv-kpi-fila">
                <span className="dash-kpi-v">{t.cumplimiento === null ? '—' : `${t.cumplimiento}%`}</span>
                {variacion !== null && (
                  <span className={`sv-var ${variacion > 0 ? 'sv-var--sube' : variacion < 0 ? 'sv-var--baja' : 'sv-var--igual'}`}>
                    {variacion > 0 ? '▲' : variacion < 0 ? '▼' : '='} {Math.abs(variacion)} pts
                  </span>
                )}
              </span>
              <span className="dash-kpi-d">{num(t.cumplidas)} de {num(t.planificadas)} días planeados</span>
              <Tip
                titulo={c.anterior.cumplimiento === null ? 'Sin datos del periodo anterior' : `Periodo anterior: ${c.anterior.cumplimiento}%`}
                filas={c.anterior.cumplimiento === null ? [] : [`${num(c.anterior.cumplidas)} de ${num(c.anterior.planificadas)} días planeados`]}
                vacio="No hay con qué comparar."
              />
            </button>
            <button type="button" className="dash-kpi sv-con-tip" style={{ ['--kpi' as string]: '#100F31' }} onClick={() => abrir('faltas')}>
              <span className="dash-kpi-t">Días sin visita</span>
              <span className="dash-kpi-v">{num(t.sinVisita)}</span>
              <span className="dash-kpi-d">En {plural(puestosConFalta, 'puesto', 'puestos')}</span>
              <Tip titulo="Los que más faltaron" filas={peoresPuestos} vacio="Todos los días planeados tuvieron visita." />
            </button>
            <button type="button" className="dash-kpi sv-con-tip" style={{ ['--kpi' as string]: '#1e4fa3' }} onClick={() => abrir('visitas')}>
              <span className="dash-kpi-t">Visitas registradas</span>
              <span className="dash-kpi-v">{num(c.visitas.total)}</span>
              <span className="dash-kpi-d">Incluye visitas no planeadas</span>
              <Tip titulo="Quiénes registraron más" filas={topVisitantes(visitas)} vacio="Sin visitas en el periodo." />
            </button>
            <button type="button" className="dash-kpi sv-con-tip" style={{ ['--kpi' as string]: '#c0392b' }} onClick={() => abrir('visitas', { ubicacion: filtroDeValores(['FUERA']) })}>
              <span className="dash-kpi-t">Fuera del puesto</span>
              <span className="dash-kpi-v">{pctFuera === null ? '—' : `${pctFuera}%`}</span>
              <span className="dash-kpi-d">{num(fuera)} de {num(c.visitas.total)} visitas</span>
              <Tip titulo="Quiénes registraron fuera" filas={c.visitas.quienes.FUERA.map((q) => `${q.nombre}: ${plural(q.n, 'visita', 'visitas')}`)} vacio="Ninguna visita fuera del puesto." />
            </button>
            <button type="button" className="dash-kpi sv-con-tip" style={{ ['--kpi' as string]: '#c0392b' }} onClick={() => abrir('puestos')}>
              <span className="dash-kpi-t">Puestos esperando visita</span>
              <span className="dash-kpi-v">{c.puestosSinVisita.lista.length}</span>
              <span className="dash-kpi-d">Hoy, {c.puestosSinVisita.dias} días o más sin visita</span>
              <Tip
                titulo={`De ${c.puestosSinVisita.total} puestos con supervisor fijo`}
                filas={c.puestosSinVisita.lista.slice(0, 5).map((p) => `${p.puesto}: ${p.diasSin === null ? 'nunca visitado' : conUnidad(p.diasSin, 'día', 'días')}`)}
                vacio="Todos tuvieron visita reciente."
              />
            </button>
          </div>

          <div className="dash-grid dash-grid--3">
            <Evolucion c={c} onAbrir={(ini, fin) => abrir('faltas', { fecha: { tipo: 'fecha', fecha: { atajo: 'personalizado', desde: ini, hasta: fin } } })} />
            <div className="dash-card">
              <div className="dash-card-cab">
                <div>
                  <h3>Dónde estaba al registrar</h3>
                  <p className="dash-card-hint">Ubicación del celular frente al puesto.</p>
                </div>
              </div>
              <DondeEstaba c={c} onAbrir={(k) => abrir('visitas', { ubicacion: filtroDeValores([k]) })} />
            </div>
          </div>

          <div className="dash-grid dash-grid--3">
            <div className="dash-card dash-span2">
              <div className="dash-card-cab">
                <div>
                  <h3>Cumplimiento por supervisor</h3>
                  <p className="dash-card-hint">De mayor a menor. Pulsa uno para ver sus días sin visita.</p>
                </div>
                <ul className="sv-leyenda">
                  <li><i style={{ background: '#2f855a' }} />90 % o más</li>
                  <li><i style={{ background: '#b7791f' }} />70 a 89 %</li>
                  <li><i style={{ background: '#c53030' }} />Menos de 70 %</li>
                </ul>
              </div>
              {ranking.length === 0 ? (
                <p className="dash-card-hint">No hay días planeados en este periodo.</p>
              ) : (
                <>
                  <div className="sv-sup-cab" aria-hidden="true">
                    <span>Supervisor</span><span>Cumplimiento</span><span>Sin visita</span><span>Fuera del puesto</span>
                  </div>
                  <ol className="sv-sup">
                    {(todosSup ? ranking : ranking.slice(0, MAX_SUP)).map((s) => (
                      <FilaSupervisor
                        key={s.clave}
                        s={s}
                        detallado={ranking.length <= 4}
                        onFaltas={() => abrir('faltas', { supervisor: filtroDeValores([s.nombre]) })}
                        onFuera={() => abrir('visitas', { supervisor: filtroDeValores([s.nombre]), ubicacion: filtroDeValores(['FUERA']) })}
                      />
                    ))}
                  </ol>
                </>
              )}
              {(ranking.length > MAX_SUP || (sinAsignar && sinAsignar.planificadas > 0)) && (
                <div className="sv-pie">
                  {ranking.length > MAX_SUP && (
                    <button type="button" className="sv-link" onClick={() => setTodosSup((v) => !v)}>{todosSup ? 'Ver menos' : `Ver todos (${ranking.length})`}</button>
                  )}
                  {sinAsignar && sinAsignar.planificadas > 0 && (
                    <button type="button" className="sv-link sv-link--alerta" onClick={() => abrir('faltas', { supervisor: filtroDeValores([VACIO]) })}>
                      {plural(sinAsignar.puestos, 'puesto', 'puestos')} sin supervisor: {sinAsignar.cumplimiento}% cumplido
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="dash-card">
              <div className="dash-card-cab">
                <div>
                  <h3>Puestos esperando visita</h3>
                  <p className="dash-card-hint">Días desde la última visita, a hoy.</p>
                </div>
              </div>
              {c.puestosSinVisita.lista.length === 0 ? (
                <p className="dash-card-hint">Ningún puesto lleva {c.puestosSinVisita.dias} días o más sin visita.</p>
              ) : (
                <MasDiasSinVisita lista={c.puestosSinVisita.lista} max={ranking.length <= 4 ? 4 : 6} onAbrir={(p) => abrir('puestos', { puesto: { tipo: 'texto', texto: p.puesto } })} />
              )}
              <div className="sv-pie">
                {c.puestosSinVisita.lista.length > 0 && <button type="button" className="sv-link" onClick={() => abrir('puestos')}>Ver todos ({c.puestosSinVisita.lista.length})</button>}
                <span>{c.puestosSinVisita.avisosActivos ? 'Avisa a la campana cada día.' : 'Avisos apagados.'}</span>
              </div>
            </div>
          </div>

          <div className="dash-card sv-detalle" ref={detalleRef}>
            <div className="dash-card-cab">
              <div className="sv-alternar" role="tablist" aria-label="Detalle">
                <button type="button" role="tab" aria-selected={vista === 'faltas'} aria-pressed={vista === 'faltas'} onClick={() => setVista('faltas')}>Días sin visita <span className="sv-cuenta">{num(c.faltantes.length)}</span></button>
                <button type="button" role="tab" aria-selected={vista === 'visitas'} aria-pressed={vista === 'visitas'} onClick={() => setVista('visitas')}>Visitas <span className="sv-cuenta">{num(visitas.length)}</span></button>
                <button type="button" role="tab" aria-selected={vista === 'puestos'} aria-pressed={vista === 'puestos'} onClick={() => setVista('puestos')}>Puestos esperando visita <span className="sv-cuenta">{c.puestosSinVisita.lista.length}</span></button>
              </div>
              {vista !== 'visitas' && <FiltroTipoEntidad value={porTipo.tipo} onChange={porTipo.setTipo} />}
              <ClearFiltersButton onClear={cfs[vista].limpiar} disabled={!cfs[vista].hayFiltros} />
            </div>

            {vista === 'faltas' && (
              <>
                <ChipsFiltros cf={cfFal} />
                <div className="tasks-table-wrapper">
                  <table className="tasks-table">
                    <thead>
                      <tr>
                        <th>Día <ColumnFilter cf={cfFal} col="fecha" orden={cfFal.ordenDe('fecha')} /></th>
                        <th>Puesto <ColumnFilter cf={cfFal} col="puesto" orden={cfFal.ordenDe('puesto')} /></th>
                        <th>Entidad <ColumnFilter cf={cfFal} col="entidad" orden={cfFal.ordenDe('entidad')} /></th>
                        <th>Supervisor <ColumnFilter cf={cfFal} col="supervisor" orden={cfFal.ordenDe('supervisor')} /></th>
                      </tr>
                    </thead>
                    <tbody>
                      {cfFal.filas.length === 0 && <FilaSinResultados columnas={4} mensaje={c.faltantes.length ? 'No hay días que coincidan con los filtros.' : 'Todos los días planeados tuvieron visita.'} onLimpiar={cfFal.limpiar} />}
                      {cfFal.filas.map((f) => (
                        <tr key={`${f.puestoId}-${f.fecha}`}>
                          <td style={{ whiteSpace: 'nowrap' }}>{DIAS_SEMANA[new Date(`${f.fecha}T12:00:00`).getDay()]} {fechaLarga(f.fecha)}</td>
                          <td style={{ fontWeight: 600 }}>{f.puesto}{f.contrato && <div className="sv-sub">{f.contrato}</div>}</td>
                          <td>{f.entidad ?? '—'}</td>
                          <td>{f.supervisor ?? <span style={{ color: '#c53030' }}>Sin supervisor</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {vista === 'visitas' && (
              <>
                <ChipsFiltros cf={cfVis} />
                <div className="tasks-table-wrapper">
                  <table className="tasks-table">
                    <thead>
                      <tr>
                        <th>Fecha <ColumnFilter cf={cfVis} col="fecha" orden={cfVis.ordenDe('fecha')} /></th>
                        <th>Hora</th>
                        <th>Puesto <ColumnFilter cf={cfVis} col="puesto" orden={cfVis.ordenDe('puesto')} /></th>
                        <th>Supervisor <ColumnFilter cf={cfVis} col="supervisor" orden={cfVis.ordenDe('supervisor')} /></th>
                        <th>Guardia <ColumnFilter cf={cfVis} col="presente" orden={cfVis.ordenDe('presente')} /></th>
                        <th>Ubicación <ColumnFilter cf={cfVis} col="ubicacion" orden={cfVis.ordenDe('ubicacion')} /></th>
                      </tr>
                    </thead>
                    <tbody>
                      {cfVis.filas.length === 0 && <FilaSinResultados columnas={6} mensaje={visitas.length ? 'No hay visitas que coincidan con los filtros.' : 'No hay visitas registradas en este periodo.'} onLimpiar={cfVis.limpiar} />}
                      {cfVis.filas.map((v) => {
                        const u = UBICACION_ESTILO[v.ubicacion];
                        return (
                          <tr key={v.id}>
                            <td style={{ whiteSpace: 'nowrap' }}>{fechaLarga(v.fecha)}</td>
                            <td>{v.hora}</td>
                            <td style={{ fontWeight: 600 }}>{v.puestoNombre}{v.observacion && <div className="sv-sub">{v.observacion}</div>}</td>
                            <td>{v.supervisorNombre}</td>
                            <td>{PRESENTE_TEXTO[v.guardiaPresente]}</td>
                            <td style={{ whiteSpace: 'nowrap' }}>
                              <span className="status-badge" style={{ background: u.fondo, color: u.color }}>{u.texto}{v.distanciaM !== null ? ` · ${v.distanciaM} m` : ''}</span>
                              {v.lat !== null && v.lng !== null && (
                                <a href={enlaceMapa(v.lat, v.lng)} target="_blank" rel="noreferrer" style={{ marginLeft: 8, fontSize: '0.78rem' }} title="Ver dónde se registró la visita"><MapPin size={12} style={{ verticalAlign: -2 }} /> Mapa</a>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {vista === 'puestos' && (
              <>
                <ChipsFiltros cf={cfSin} />
                <div className="tasks-table-wrapper">
                  <table className="tasks-table">
                    <thead>
                      <tr>
                        <th>Puesto <ColumnFilter cf={cfSin} col="puesto" orden={cfSin.ordenDe('puesto')} /></th>
                        <th>Entidad <ColumnFilter cf={cfSin} col="entidad" orden={cfSin.ordenDe('entidad')} /></th>
                        <th>Supervisor <ColumnFilter cf={cfSin} col="supervisor" orden={cfSin.ordenDe('supervisor')} /></th>
                        <th>Última visita</th>
                        <th>Días sin visita <ColumnFilter cf={cfSin} col="diasSin" orden={cfSin.ordenDe('diasSin')} /></th>
                      </tr>
                    </thead>
                    <tbody>
                      {cfSin.filas.length === 0 && <FilaSinResultados columnas={5} mensaje={c.puestosSinVisita.lista.length ? 'No hay puestos que coincidan con los filtros.' : 'Todos los puestos tuvieron visita reciente.'} onLimpiar={cfSin.limpiar} />}
                      {cfSin.filas.map((p) => (
                        <tr key={p.puestoId}>
                          <td style={{ fontWeight: 600 }}>{p.puesto}<div className="sv-sub">{p.contrato}</div></td>
                          <td>{p.entidad}</td>
                          <td>{p.supervisor ?? '—'}</td>
                          <td>{p.ultimaVisita ? fechaLarga(p.ultimaVisita) : 'Nunca'}</td>
                          <td style={{ fontWeight: 700, color: '#c53030' }}>{p.diasSin === null ? 'Nunca visitado' : p.diasSin}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </>
      )}

      {ajustes && <AjustesSupervisionModal onClose={() => setAjustes(false)} onGuardado={() => { setAjustes(false); cargar(); }} />}
    </div>
  );
}

function topVisitantes(visitas: VisitaSupervision[]): string[] {
  const m = new Map<string, number>();
  for (const v of visitas) m.set(v.supervisorNombre, (m.get(v.supervisorNombre) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n, k]) => `${n}: ${plural(k, 'visita', 'visitas')}`);
}

/** Una fila por supervisor: su barra de cumplimiento con el valor, los días sin visita (con cuáles puestos) y las visitas fuera del puesto. */
function FilaSupervisor({ s, detallado, onFaltas, onFuera }: { s: Supervisor; detallado: boolean; onFaltas: () => void; onFuera: () => void }) {
  const pct = s.cumplimiento ?? 0;
  const pctFuera = s.cumplidas ? Math.round((s.fuera / s.cumplidas) * 100) : 0;
  return (
    <li className="sv-sup-fila">
      <button type="button" className="sv-sup-nombre" onClick={onFaltas} title={`Ver los días sin visita de ${s.nombre}`}>
        <b>{s.nombre}</b>
        <small>{plural(s.puestos, 'puesto', 'puestos')} · {num(s.cumplidas)} de {num(s.planificadas)} días</small>
        {detallado && s.faltas.length > 0 && <small className="sv-sup-faltas">Faltó en {s.faltas.slice(0, 2).map((f) => `${f.puesto} (${f.dias})`).join(', ')}{s.faltas.length > 2 ? ` y ${s.faltas.length - 2} más` : ''}</small>}
      </button>
      <div className="sv-sup-barra">
        <span className="sv-pista sv-pista--alta"><span style={{ width: `${pct}%`, background: colorPct(s.cumplimiento) }} /></span>
        <b>{pct}%</b>
      </div>
      <button type="button" className={`sv-sup-cifra sv-con-tip${s.sinVisita && pct < 70 ? ' sv-sup-cifra--mal' : ''}`} onClick={onFaltas} disabled={!s.sinVisita}>
        <b>{num(s.sinVisita)}</b> <small>{s.sinVisita === 1 ? 'día' : 'días'}<span className="sv-m"> sin visita</span></small>
        {s.sinVisita > 0 && <Tip titulo={`Dónde faltó ${s.nombre.replace(/^EJEMPLO\s+(SV\s+)?/, '')}`} filas={s.faltas.map((f) => `${f.puesto}: ${plural(f.dias, 'día', 'días')}`)} />}
      </button>
      <button type="button" className="sv-sup-cifra" onClick={onFuera} disabled={!s.fuera} title={s.fuera ? `Ver las ${s.fuera} visitas fuera del puesto` : undefined}>
        <b>{num(s.fuera)}</b> <small><span className="sv-m">fuera </span>{s.fuera ? `· ${pctFuera}%` : ''}</small>
      </button>
    </li>
  );
}

/** Cumplimiento dentro del periodo, un tramo por columna (día, semana o mes) con el valor encima. */
function Evolucion({ c, onAbrir }: { c: CumplimientoSupervision; onAbrir: (desde: string, hasta: string) => void }) {
  const { unidad, puntos } = c.serie;
  // Los tramos del inicio sin ningún día planeado no aportan: se quitan.
  const desde = puntos.findIndex((p) => p.planificadas > 0);
  const lista = desde < 0 ? [] : puntos.slice(desde);
  const parcial = (p: (typeof lista)[number]) => {
    if (unidad === 'dia') return false;
    const largo = (Date.parse(p.fin) - Date.parse(p.inicio)) / 86_400_000 + 1;
    if (unidad === 'semana') return largo < 7;
    const finMes = new Date(Date.UTC(Number(p.inicio.slice(0, 4)), Number(p.inicio.slice(5, 7)), 0)).getUTCDate();
    return p.inicio.slice(8) !== '01' || Number(p.fin.slice(8)) !== finMes;
  };
  // La frase «pasó de X a Y» compara solo tramos completos.
  const conDato = lista.filter((p) => p.cumplimiento !== null && !parcial(p));
  const hayParcial = lista.some(parcial);
  const primero = conDato[0]?.cumplimiento ?? null;
  const ultimo = conDato[conDato.length - 1]?.cumplimiento ?? null;
  const nombre = { dia: ['día a día', 'días'], semana: ['semana a semana', 'semanas'], mes: ['mes a mes', 'meses'] }[unidad];
  const eje = (p: (typeof lista)[number]) =>
    unidad === 'dia'
      ? `${DIAS_SEMANA[new Date(`${p.inicio}T12:00:00`).getDay()]} ${Number(p.inicio.slice(8, 10))}`
      : unidad === 'mes'
        ? MESES[Number(p.inicio.slice(5, 7)) - 1]
        : (Date.parse(p.fin) - Date.parse(p.inicio)) / 86_400_000 >= 6
          ? diaMes(p.inicio)
          : p.inicio.slice(5, 7) === p.fin.slice(5, 7)
          ? `${Number(p.inicio.slice(8, 10))}-${diaMes(p.fin)}`
          : `${diaMes(p.inicio)} - ${diaMes(p.fin)}`;
  const titulo = (p: (typeof lista)[number]) =>
    unidad === 'dia'
      ? fechaLarga(p.inicio)
      : unidad === 'mes'
        ? `${MESES_LARGOS[Number(p.inicio.slice(5, 7)) - 1]} ${p.inicio.slice(0, 4)}${p.inicio.slice(8) !== '01' ? ` (desde el ${Number(p.inicio.slice(8))})` : ''}`
        : `Del ${fechaCorta(p.inicio)} al ${fechaCorta(p.fin)}`;

  return (
    <div className="dash-card dash-span2">
      <div className="dash-card-cab">
        <div>
          <h3>Cumplimiento {nombre[0]}</h3>
          <p className="dash-card-hint">
            {primero !== null && ultimo !== null && conDato.length > 1
              ? `Pasó de ${primero}% a ${ultimo}% en ${conDato.length} ${nombre[1]}. Pulsa una columna para ver qué faltó.`
              : 'Visitas hechas sobre las planeadas.'}
          </p>
        </div>
        <ul className="sv-leyenda">
          <li><i style={{ background: '#2f855a' }} />90 % o más</li>
          <li><i style={{ background: '#b7791f' }} />70 a 89 %</li>
          <li><i style={{ background: '#c53030' }} />Menos de 70 %</li>
          {hayParcial && <li><i className="sv-leyenda-parcial" />Tramo incompleto</li>}
          <li><i className="sv-leyenda-meta" />Meta 90 %</li>
        </ul>
      </div>
      {lista.length === 0 ? (
        <p className="dash-card-hint">No hay días planeados en este periodo.</p>
      ) : (
        <div className="sv-evo" style={{ ['--n' as string]: lista.length }}>
          <div className="sv-evo-plot">
            <div className="sv-evo-meta" style={{ bottom: `${90 * 0.84}%` }}><span>90 %</span></div>
            {lista.map((p) => (
              <button
                type="button"
                key={p.inicio}
                className="sv-evo-col"
                disabled={p.cumplimiento === null}
                onClick={() => onAbrir(p.inicio, p.fin)}
                aria-label={`${titulo(p)}: ${p.cumplimiento === null ? 'sin días planeados' : `${p.cumplimiento}%, ${p.cumplidas} de ${p.planificadas} días`}`}
              >
                {p.cumplimiento === null ? (
                  <span className="sv-evo-vacio">sin plan</span>
                ) : (
                  <span className={`sv-evo-b${parcial(p) ? ' sv-evo-b--parcial' : ''}`} style={{ height: `${Math.max(2, p.cumplimiento) * 0.84}%`, ['--b' as string]: colorPct(p.cumplimiento) }}>
                    <em>{p.cumplimiento}%</em>
                  </span>
                )}
                <span className="sv-tip">
                  <b>{titulo(p)}{parcial(p) ? ' (incompleto)' : ''}</b>
                  {p.cumplimiento === null ? 'Sin días planeados' : <>{p.cumplidas} de {p.planificadas} días visitados · {p.planificadas - p.cumplidas} sin visita</>}
                </span>
              </button>
            ))}
          </div>
          <div className="sv-evo-eje">
            {lista.map((p) => <span key={p.inicio}>{eje(p)}</span>)}
          </div>
          <div className="sv-evo-n">
            {lista.map((p) => <span key={p.inicio}>{p.planificadas ? `${p.cumplidas} de ${p.planificadas}` : ''}</span>)}
          </div>
        </div>
      )}
    </div>
  );
}

/** Dónde estaba el supervisor al registrar: barra partida y una fila por caso (cada fila abre esas visitas). */
function DondeEstaba({ c, onAbrir }: { c: CumplimientoSupervision; onAbrir: (k: EstadoUbicacion) => void }) {
  const total = c.visitas.total;
  if (!total) return <p className="dash-card-hint">No hay visitas registradas en este periodo.</p>;
  return (
    <>
      <div className="sv-parte" role="img" aria-label="Reparto de las visitas según la ubicación">
        {ORDEN_UBIC.map((k) => (c.visitas.ubicaciones[k] ? <span key={k} style={{ flexGrow: c.visitas.ubicaciones[k], background: COLOR_UBIC[k] }} /> : null))}
      </div>
      <ul className="sv-filas">
        {ORDEN_UBIC.map((k) => (
          <li key={k}>
            <button type="button" className="sv-con-tip" onClick={() => onAbrir(k)} disabled={!c.visitas.ubicaciones[k]}>
              <i style={{ background: COLOR_UBIC[k] }} />
              <span>{TEXTO_UBIC[k]}</span>
              <b>{num(c.visitas.ubicaciones[k])}</b>
              <small>{Math.round((c.visitas.ubicaciones[k] / total) * 100)}%</small>
              {c.visitas.ubicaciones[k] > 0 && <Tip titulo={TEXTO_UBIC[k]} filas={c.visitas.quienes[k].map((q) => `${q.nombre}: ${plural(q.n, 'visita', 'visitas')}`)} />}
            </button>
          </li>
        ))}
      </ul>
      <p className="dash-card-hint" style={{ marginTop: 8 }}>{num(total)} visitas. El radio se cambia en Ajustes.</p>
    </>
  );
}

/** Los puestos que más días llevan sin visita (barra proporcional al peor; «nunca» va llena). */
function MasDiasSinVisita({ lista, max: filas, onAbrir }: { lista: PuestoSinVisita[]; max: number; onAbrir: (p: PuestoSinVisita) => void }) {
  const top = lista.slice(0, filas);
  const max = Math.max(...top.map((p) => p.diasSin ?? 0), 1);
  return (
    <ol className="sv-rank sv-dias">
      {top.map((p) => (
        <li key={p.puestoId}>
          <button type="button" onClick={() => onAbrir(p)} title={`${p.puesto} · ${p.entidad}${p.supervisor ? ` · ${p.supervisor}` : ''}`}>
            <div className="sv-rank-fila">
              <span className="sv-rank-et">{p.puesto}</span>
              <span className="sv-rank-v">{p.diasSin === null ? 'Nunca' : `${p.diasSin} d`}</span>
            </div>
            <span className="sv-pista"><span style={{ width: `${p.diasSin === null ? 100 : (p.diasSin / max) * 100}%`, background: '#c53030' }} /></span>
            <span className="sv-rank-sub">{p.supervisor ?? 'Sin supervisor'}</span>
          </button>
        </li>
      ))}
    </ol>
  );
}

/** Ajustes: radio para decir «dentro del puesto», días sin visita que avisan y si se avisa a la campana. */
function AjustesSupervisionModal({ onClose, onGuardado }: { onClose: () => void; onGuardado: () => void }) {
  const errorRef = useRef<HTMLDivElement>(null);
  const [cfg, setCfg] = useState<ConfigSupervision | null>(null);
  const [radio, setRadio] = useState('');
  const [dias, setDias] = useState('');
  const [avisos, setAvisos] = useState(true);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    getConfigSupervision()
      .then((c) => { setCfg(c); setRadio(String(c.radioM)); setDias(String(c.diasSinVisita)); setAvisos(c.avisosActivos); })
      .catch((err) => setError(mensajeErrorSupervision(err, 'No se pudieron cargar los ajustes.')));
  }, []);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setGuardando(true);
    setError('');
    try {
      await guardarConfigSupervision({ radioM: Number(radio), diasSinVisita: Number(dias), avisosActivos: avisos });
      onGuardado();
    } catch (err) {
      setError(mensajeErrorSupervision(err, 'No se pudieron guardar los ajustes.'));
      setGuardando(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-sm" role="dialog" aria-modal="true" aria-label="Ajustes de supervisión" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Ajustes de supervisión</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar">×</button>
        </div>
        <form onSubmit={guardar}>
          <div className="modal-body">
            {error && <div ref={errorRef} className="form-error">{error}</div>}
            <div className="form-group">
              <label>Radio «dentro del puesto» (metros)</label>
              <input type="number" min={cfg?.radioMin ?? 20} max={cfg?.radioMax ?? 2000} value={radio} onChange={(e) => setRadio(e.target.value)} required />
              <small style={{ color: '#718096' }}>Si la visita se registra a más metros que esto de la ubicación del puesto, queda «fuera del puesto». Por defecto {cfg?.radioPorDefecto ?? 150} m.</small>
            </div>
            <div className="form-group">
              <label>Avisar cuando un puesto lleve ... días sin visita</label>
              <input type="number" min={cfg?.diasMin ?? 1} max={cfg?.diasMax ?? 30} value={dias} onChange={(e) => setDias(e.target.value)} required />
            </div>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.88rem' }}>
              <input type="checkbox" checked={avisos} onChange={(e) => setAvisos(e.target.checked)} /> Avisar a la campana de quienes escriben en Operaciones
            </label>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
            <button type="submit" className="auth-btn" disabled={guardando || !cfg}>{guardando ? 'Guardando...' : 'Guardar'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
