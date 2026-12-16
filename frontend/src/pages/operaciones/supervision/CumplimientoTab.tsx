import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, MapPin, Settings } from 'lucide-react';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { enlaceMapa } from '../../../utils/ubicacionActual';
import { getConfigSupervision, getCumplimientoSupervision, getVisitas, guardarConfigSupervision } from '../../../services/supervision.service';
import type { ConfigSupervision, CumplimientoSupervision, EstadoUbicacion, PuestoSinVisita, VisitaSupervision } from '../../../types/supervision';
import { UBICACION_ESTILO, fechaCorta, fechaLarga, mensajeErrorSupervision } from './supervisionUi';
import './supervision.css';

const PRESENTE_TEXTO = { SI: 'Sí estaba', NO: 'No estaba', NO_APLICA: 'No aplica' } as const;
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** Estado del cumplimiento: 90 % o más bien, 70-89 % a vigilar, menos de 70 % mal. */
export const colorPct = (p: number | null) => (p === null ? '#a0aec0' : p >= 90 ? '#2f855a' : p >= 70 ? '#b7791f' : '#c53030');
const diaMes = (iso: string) => `${Number(iso.slice(8, 10))} ${MESES[Number(iso.slice(5, 7)) - 1]}`;
const COLOR_UBIC: Record<EstadoUbicacion, string> = { DENTRO: '#2f855a', FUERA: '#c53030', SIN_REFERENCIA: '#2b6cb0', SIN_UBICACION: '#a0aec0' };
const TEXTO_UBIC: Record<EstadoUbicacion, string> = { DENTRO: 'En el puesto', FUERA: 'Fuera del puesto', SIN_REFERENCIA: 'Puesto sin ubicación fijada', SIN_UBICACION: 'No dio su ubicación' };
const esAngosta = () => typeof window !== 'undefined' && window.matchMedia('(max-width: 600px)').matches;

/**
 * Pestaña «Cumplimiento» como tablero: la cifra del periodo con su variación, la evolución por semana o mes (con el valor encima de
 * cada columna), el cumplimiento de cada supervisor, los puestos que más días llevan sin visita, dónde estaba el supervisor al
 * registrar y, plegadas, las tablas completas (con filtros por columna).
 */
export default function CumplimientoTab({ puedeEditar }: { puedeEditar: boolean }) {
  const [dias, setDias] = useState(30);
  const [c, setC] = useState<CumplimientoSupervision | null>(null);
  const [visitas, setVisitas] = useState<VisitaSupervision[]>([]);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(true);
  const [ajustes, setAjustes] = useState(false);
  const [vista, setVista] = useState<'semanas' | 'meses'>('semanas');
  const [todosSup, setTodosSup] = useState(false);
  const [verPuestos, setVerPuestos] = useState(false);
  const [verVisitas, setVerVisitas] = useState(false);
  const tablaPuestosRef = useRef<HTMLDivElement>(null);

  const cargar = () => {
    setCargando(true);
    setError('');
    Promise.all([getCumplimientoSupervision(dias), getVisitas({})])
      .then(([cu, vi]) => { setC(cu); setVisitas(vi); })
      .catch((err) => setError(mensajeErrorSupervision(err, 'No se pudo cargar el cumplimiento.')))
      .finally(() => setCargando(false));
  };
  useEffect(cargar, [dias]);

  const cfSin = useColumnFilters<PuestoSinVisita>(c?.puestosSinVisita.lista ?? [], [
    { key: 'puesto', etiqueta: 'Puesto', tipo: 'texto', getValue: (p) => p.puesto },
    { key: 'entidad', etiqueta: 'Entidad', tipo: 'valores', getValues: (p) => ({ valor: p.entidad, etiqueta: p.entidad }) },
    { key: 'supervisor', etiqueta: 'Supervisor', tipo: 'valores', vacio: 'Sin supervisor', getValues: (p) => (p.supervisor ? { valor: p.supervisor, etiqueta: p.supervisor } : null) },
    { key: 'diasSin', etiqueta: 'Días sin visita', tipo: 'numero', getValue: (p) => p.diasSin ?? 9999 },
  ]);
  const cfVis = useColumnFilters<VisitaSupervision>(visitas, [
    { key: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', getValue: (v) => v.fecha },
    { key: 'puesto', etiqueta: 'Puesto', tipo: 'valores', getValues: (v) => ({ valor: String(v.puestoId), etiqueta: v.puestoNombre }) },
    { key: 'supervisor', etiqueta: 'Supervisor', tipo: 'valores', getValues: (v) => ({ valor: v.supervisorNombre, etiqueta: v.supervisorNombre }) },
    { key: 'presente', etiqueta: 'Guardia', tipo: 'valores', orden: ['SI', 'NO', 'NO_APLICA'], getValues: (v) => ({ valor: v.guardiaPresente, etiqueta: PRESENTE_TEXTO[v.guardiaPresente] }) },
    { key: 'ubicacion', etiqueta: 'Ubicación', tipo: 'valores', orden: ['DENTRO', 'FUERA', 'SIN_REFERENCIA', 'SIN_UBICACION'], getValues: (v) => ({ valor: v.ubicacion, etiqueta: UBICACION_ESTILO[v.ubicacion].texto }) },
  ]);

  // Supervisores de mayor a menor cumplimiento; los que no tienen días planeados no entran.
  const ranking = useMemo(
    () => (c?.porSupervisor ?? []).filter((s) => s.cumplimiento !== null).sort((a, b) => (b.cumplimiento ?? 0) - (a.cumplimiento ?? 0) || b.planificadas - a.planificadas),
    [c],
  );
  const bajo70 = ranking.filter((s) => (s.cumplimiento ?? 0) < 70).length;

  const verTablaPuestos = () => {
    setVerPuestos(true);
    window.setTimeout(() => tablaPuestosRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const t = c?.total;
  const variacion = c && t?.cumplimiento !== null && c.anterior.cumplimiento !== null ? (t!.cumplimiento as number) - (c.anterior.cumplimiento as number) : null;
  const fuera = c?.visitas.ubicaciones.FUERA ?? 0;
  const pctFuera = c && c.visitas.total ? Math.round((fuera / c.visitas.total) * 100) : null;

  return (
    <div className="sv">
      {error && <div className="form-error">{error}</div>}
      <div className="dash-barra">
        <label className="sv-campo">
          Periodo
          <select className="sv-select" value={dias} onChange={(e) => setDias(Number(e.target.value))}>
            <option value={7}>Últimos 7 días</option>
            <option value={30}>Últimos 30 días</option>
            <option value={60}>Últimos 60 días</option>
            <option value={90}>Últimos 90 días</option>
          </select>
        </label>
        {c && <p className="sv-barra-nota">Del {fechaLarga(c.desde)} al {fechaLarga(c.hasta)} (hoy no cuenta).</p>}
        {puedeEditar && (
          <button type="button" className="btn-secondary" style={{ marginLeft: c ? 0 : 'auto' }} onClick={() => setAjustes(true)}><Settings size={15} /> Ajustes</button>
        )}
      </div>
      {cargando && !c && <div className="loading-state">Cargando...</div>}

      {c && t && (
        <>
          <div className="dash-kpis">
            <div className="dash-kpi" style={{ ['--kpi' as string]: colorPct(t.cumplimiento) }}>
              <span className="dash-kpi-t">Cumplimiento</span>
              <span className="sv-kpi-fila">
                <span className="dash-kpi-v">{t.cumplimiento === null ? '—' : `${t.cumplimiento}%`}</span>
                {variacion !== null && (
                  <span className={`sv-var ${variacion > 0 ? 'sv-var--sube' : variacion < 0 ? 'sv-var--baja' : 'sv-var--igual'}`}>
                    {variacion > 0 ? '▲' : variacion < 0 ? '▼' : '='} {Math.abs(variacion)} pts
                  </span>
                )}
              </span>
              <span className="dash-kpi-d">{c.anterior.cumplimiento === null ? 'Sin datos del periodo anterior' : `Antes: ${c.anterior.cumplimiento}% (${c.dias} días previos)`}</span>
            </div>
            <div className="dash-kpi" style={{ ['--kpi' as string]: '#2b6cb0' }}>
              <span className="dash-kpi-t">Visitas planeadas</span>
              <span className="dash-kpi-v">{t.planificadas.toLocaleString('es-EC')}</span>
              <span className="dash-kpi-d">Días ya pasados del cronograma</span>
            </div>
            <div className="dash-kpi" style={{ ['--kpi' as string]: '#2f855a' }}>
              <span className="dash-kpi-t">Cumplidas</span>
              <span className="dash-kpi-v">{t.cumplidas.toLocaleString('es-EC')}</span>
              <span className="dash-kpi-d">{t.sinVisita.toLocaleString('es-EC')} quedaron sin visita</span>
            </div>
            <button type="button" className="dash-kpi" style={{ ['--kpi' as string]: '#c53030' }} onClick={verTablaPuestos} title="Ver la lista de puestos">
              <span className="dash-kpi-t">Puestos sin visita</span>
              <span className="dash-kpi-v">{c.puestosSinVisita.lista.length}</span>
              <span className="dash-kpi-d">{c.puestosSinVisita.dias} días o más · de {c.puestosSinVisita.total}</span>
            </button>
            <div className="dash-kpi" style={{ ['--kpi' as string]: '#b7791f' }}>
              <span className="dash-kpi-t">Fuera del puesto</span>
              <span className="dash-kpi-v">{pctFuera === null ? '—' : `${pctFuera}%`}</span>
              <span className="dash-kpi-d">{fuera} de {c.visitas.total} visitas registradas</span>
            </div>
          </div>

          <div className="dash-grid dash-grid--3">
            <Evolucion c={c} vista={vista} setVista={setVista} />
            <div className="dash-card">
              <div className="dash-card-cab">
                <div>
                  <h3>Dónde estaba al registrar</h3>
                  <p className="dash-card-hint">Ubicación del celular frente al puesto.</p>
                </div>
              </div>
              <DondeEstaba c={c} />
            </div>
          </div>

          <div className="dash-grid dash-grid--3">
            <div className="dash-card dash-span2">
              <div className="dash-card-cab">
                <div>
                  <h3>Cumplimiento por supervisor</h3>
                  <p className="dash-card-hint">De mayor a menor. {bajo70 > 0 ? `${bajo70} por debajo de 70 %.` : ''}</p>
                </div>
                <ul className="sv-leyenda">
                  <li><i style={{ background: '#2f855a' }} />90 % o más</li>
                  <li><i style={{ background: '#b7791f' }} />70 a 89 %</li>
                  <li><i style={{ background: '#c53030' }} />Menos de 70 %</li>
                </ul>
              </div>
              {ranking.length === 0 ? (
                <p className="dash-card-hint">Todavía no hay días planeados que ya hayan pasado en este periodo.</p>
              ) : (
                <>
                  <ol className="sv-rank" style={{ ['--cols' as string]: 2 }}>
                    {(todosSup ? ranking : ranking.slice(0, esAngosta() ? 8 : 16)).map((s) => (
                      <li key={s.clave} title={`${s.nombre}: ${s.cumplidas} de ${s.planificadas} visitas planeadas`}>
                        <div className="sv-rank-fila">
                          <span className="sv-rank-et">{s.nombre}</span>
                          <span className="sv-rank-d">{s.cumplidas} de {s.planificadas}</span>
                          <span className="sv-rank-v">{s.cumplimiento}%</span>
                        </div>
                        <span className="sv-pista"><span style={{ width: `${s.cumplimiento}%`, background: colorPct(s.cumplimiento) }} /></span>
                      </li>
                    ))}
                  </ol>
                  {ranking.length > (esAngosta() ? 8 : 16) && (
                    <div className="sv-pie">
                      <button type="button" className="sv-link" onClick={() => setTodosSup((v) => !v)}>{todosSup ? 'Ver menos' : `Ver todos (${ranking.length})`}</button>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="dash-card">
              <div className="dash-card-cab">
                <div>
                  <h3>Más días sin visita</h3>
                  <p className="dash-card-hint">Puestos con supervisor fijo.</p>
                </div>
              </div>
              {c.puestosSinVisita.lista.length === 0 ? (
                <p className="dash-card-hint">Ningún puesto lleva {c.puestosSinVisita.dias} días o más sin visita.</p>
              ) : (
                <MasDiasSinVisita lista={c.puestosSinVisita.lista} />
              )}
              <div className="sv-pie">
                {c.puestosSinVisita.lista.length > 0 && <button type="button" className="sv-link" onClick={verTablaPuestos}>Ver todos ({c.puestosSinVisita.lista.length})</button>}
                <span>{c.puestosSinVisita.avisosActivos ? 'Avisa a la campana cada día.' : 'Avisos apagados.'}</span>
              </div>
            </div>
          </div>

          <div className="dash-card" ref={tablaPuestosRef}>
            <button type="button" className="sv-plegable" aria-expanded={verPuestos} onClick={() => setVerPuestos((v) => !v)}>
              <h3>Puestos sin visita en {c.puestosSinVisita.dias} días o más<span className="sv-cuenta">{c.puestosSinVisita.lista.length}</span></h3>
              <ChevronDown size={18} />
            </button>
            {verPuestos && c.puestosSinVisita.lista.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <ChipsFiltros cf={cfSin} />
                <div className="tasks-table-wrapper" style={{ maxHeight: 380, overflow: 'auto' }}>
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
                      {cfSin.filas.length === 0 && <FilaSinResultados columnas={5} mensaje="No hay puestos que coincidan con los filtros." onLimpiar={cfSin.limpiar} />}
                      {cfSin.filas.map((p) => (
                        <tr key={p.puestoId}>
                          <td style={{ fontWeight: 600 }}>{p.puesto}<div style={{ fontSize: '0.75rem', color: '#a0aec0', fontWeight: 400 }}>{p.contrato}</div></td>
                          <td>{p.entidad}</td>
                          <td>{p.supervisor ?? '—'}</td>
                          <td>{p.ultimaVisita ? fechaLarga(p.ultimaVisita) : 'Nunca'}</td>
                          <td style={{ fontWeight: 700, color: '#c53030' }}>{p.diasSin === null ? 'Nunca visitado' : p.diasSin}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          <div className="dash-card">
            <button type="button" className="sv-plegable" aria-expanded={verVisitas} onClick={() => setVerVisitas((v) => !v)}>
              <h3>Últimas visitas (30 días)<span className="sv-cuenta">{visitas.length}</span></h3>
              <ChevronDown size={18} />
            </button>
            {verVisitas && (
              <div style={{ marginTop: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}><ClearFiltersButton onClear={cfVis.limpiar} disabled={!cfVis.hayFiltros} /></div>
                <ChipsFiltros cf={cfVis} />
                {visitas.length === 0 ? (
                  <div className="empty-state" style={{ padding: 12 }}>Todavía no hay visitas registradas.</div>
                ) : (
                  <div className="tasks-table-wrapper" style={{ maxHeight: 420, overflow: 'auto', marginTop: 8 }}>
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
                        {cfVis.filas.length === 0 && <FilaSinResultados columnas={6} mensaje="No hay visitas que coincidan con los filtros." onLimpiar={cfVis.limpiar} />}
                        {cfVis.filas.map((v) => {
                          const u = UBICACION_ESTILO[v.ubicacion];
                          return (
                            <tr key={v.id}>
                              <td>{fechaCorta(v.fecha)}</td>
                              <td>{v.hora}</td>
                              <td style={{ fontWeight: 600 }}>{v.puestoNombre}{v.observacion && <div style={{ fontSize: '0.75rem', color: '#718096', fontWeight: 400 }}>{v.observacion}</div>}</td>
                              <td>{v.supervisorNombre}</td>
                              <td>{PRESENTE_TEXTO[v.guardiaPresente]}</td>
                              <td>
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
                )}
              </div>
            )}
          </div>
        </>
      )}

      {ajustes && <AjustesSupervisionModal onClose={() => setAjustes(false)} onGuardado={() => { setAjustes(false); cargar(); }} />}
    </div>
  );
}

/** Evolución del cumplimiento: una columna por semana (12) o por mes (6), con el % encima y «cumplidas de planeadas» debajo. */
function Evolucion({ c, vista, setVista }: { c: CumplimientoSupervision; vista: 'semanas' | 'meses'; setVista: (v: 'semanas' | 'meses') => void }) {
  const hoy = c.hasta; // ayer: el último día que cuenta
  const puntos = (vista === 'semanas'
    ? c.evolucion.semanas.map((s) => ({
        clave: s.inicio,
        eje: diaMes(s.inicio),
        titulo: `Semana del ${fechaCorta(s.inicio)} al ${fechaCorta(s.fin)}`,
        enCurso: s.fin > hoy,
        ...s,
      }))
    : c.evolucion.meses.map((m) => ({
        clave: m.mes,
        eje: MESES[Number(m.mes.slice(5, 7)) - 1],
        titulo: `${MESES_LARGOS[Number(m.mes.slice(5, 7)) - 1]} ${m.mes.slice(0, 4)}`,
        enCurso: hoy.slice(0, 7) === m.mes,
        ...m,
      })));
  // Los periodos del inicio sin ningún día planeado no aportan: se quitan.
  const desde = puntos.findIndex((p) => p.planificadas > 0);
  // En el celular caben 8 semanas con su valor legible.
  const lista = desde < 0 ? [] : puntos.slice(Math.max(desde, vista === 'semanas' && esAngosta() ? puntos.length - 8 : 0));
  const conDato = lista.filter((p) => p.cumplimiento !== null && !p.enCurso);
  const primero = conDato[0]?.cumplimiento ?? null;
  const ultimo = conDato[conDato.length - 1]?.cumplimiento ?? null;

  return (
    <div className="dash-card dash-span2">
      <div className="dash-card-cab">
        <div>
          <h3>Cumplimiento {vista === 'semanas' ? 'semana a semana' : 'mes a mes'}</h3>
          <p className="dash-card-hint">
            {primero !== null && ultimo !== null && conDato.length > 1
              ? `De ${primero}% a ${ultimo}% en ${conDato.length} ${vista === 'semanas' ? 'semanas' : 'meses'} cerrados.`
              : 'Visitas hechas sobre las planeadas.'}
          </p>
        </div>
        <div className="sv-alternar" role="group" aria-label="Ver por">
          <button type="button" aria-pressed={vista === 'semanas'} onClick={() => setVista('semanas')}>Semanas</button>
          <button type="button" aria-pressed={vista === 'meses'} onClick={() => setVista('meses')}>Meses</button>
        </div>
      </div>
      {lista.length === 0 ? (
        <p className="dash-card-hint">Todavía no hay cronogramas con días ya pasados.</p>
      ) : (
        <div className="sv-evo" style={{ ['--n' as string]: lista.length }}>
          <div className="sv-evo-plot">
            {[100].map((g) => (
              <div key={g} className="sv-evo-guia" style={{ bottom: `calc((100% - 22px) * ${(g / 100) * 0.87})` }}><span>{g}%</span></div>
            ))}
            {lista.map((p) => (
              <div key={p.clave} className="sv-evo-col" tabIndex={0} aria-label={`${p.titulo}: ${p.cumplimiento === null ? 'sin días planeados' : `${p.cumplimiento}%, ${p.cumplidas} de ${p.planificadas} visitas`}`}>
                {p.cumplimiento === null ? (
                  <span className="sv-evo-vacio">sin plan</span>
                ) : (
                  <span className={`sv-evo-b${p.enCurso ? ' sv-evo-b--curso' : ''}`} style={{ height: `${Math.max(2, p.cumplimiento) * 0.87}%` }}>
                    <em>{p.cumplimiento}%</em>
                  </span>
                )}
                <span className="sv-tip">
                  <b>{p.titulo}{p.enCurso ? ' (en curso)' : ''}</b>
                  {p.cumplimiento === null ? 'Sin días planeados' : <>{p.cumplidas} de {p.planificadas} visitas · {p.cumplimiento}%</>}
                </span>
              </div>
            ))}
          </div>
          <div className="sv-evo-eje">
            {lista.map((p) => <span key={p.clave} className={p.enCurso ? 'sv-actual' : undefined}>{p.eje}</span>)}
          </div>
          <div className="sv-evo-n">
            {lista.map((p) => <span key={p.clave}>{p.planificadas ? `${p.cumplidas}/${p.planificadas}` : ''}</span>)}
          </div>
          <ul className="sv-leyenda">
            <li><i style={{ background: '#2b6cb0' }} />{vista === 'semanas' ? 'Semana cerrada' : 'Mes cerrado'}</li>
            <li><i style={{ background: 'repeating-linear-gradient(135deg, #90b4dc 0 3px, #b9d0ea 3px 6px)' }} />En curso (aún suma días)</li>
            <li>Debajo: visitas hechas / planeadas</li>
          </ul>
        </div>
      )}
    </div>
  );
}

/** Dónde estaba el supervisor al registrar: barra partida y una fila por caso. */
function DondeEstaba({ c }: { c: CumplimientoSupervision }) {
  const orden: EstadoUbicacion[] = ['DENTRO', 'FUERA', 'SIN_REFERENCIA', 'SIN_UBICACION'];
  const total = c.visitas.total;
  if (!total) return <p className="dash-card-hint">No hay visitas registradas en este periodo.</p>;
  return (
    <>
      <div className="sv-parte" role="img" aria-label="Reparto de las visitas según la ubicación">
        {orden.map((k) => (c.visitas.ubicaciones[k] ? <span key={k} style={{ flexGrow: c.visitas.ubicaciones[k], background: COLOR_UBIC[k] }} title={`${TEXTO_UBIC[k]}: ${c.visitas.ubicaciones[k]}`} /> : null))}
      </div>
      <ul className="sv-filas">
        {orden.map((k) => (
          <li key={k}>
            <i style={{ background: COLOR_UBIC[k] }} />
            <span>{TEXTO_UBIC[k]}</span>
            <b>{c.visitas.ubicaciones[k]}</b>
            <small>{Math.round((c.visitas.ubicaciones[k] / total) * 100)}%</small>
          </li>
        ))}
      </ul>
      <p className="dash-card-hint" style={{ marginTop: 8 }}>{total.toLocaleString('es-EC')} visitas del periodo. El radio se cambia en Ajustes.</p>
    </>
  );
}

/** Los puestos que más días llevan sin visita (barra proporcional al peor). */
function MasDiasSinVisita({ lista }: { lista: PuestoSinVisita[] }) {
  const top = lista.slice(0, 6);
  const max = Math.max(...top.map((p) => p.diasSin ?? 0), 1);
  return (
    <ol className="sv-rank sv-dias">
      {top.map((p) => (
        <li key={p.puestoId} title={`${p.puesto} · ${p.entidad}${p.supervisor ? ` · ${p.supervisor}` : ''}`}>
          <div className="sv-rank-fila">
            <span className="sv-rank-et">{p.puesto}</span>
            <span className="sv-rank-v">{p.diasSin === null ? 'Nunca' : `${p.diasSin} d`}</span>
          </div>
          <span className="sv-pista"><span style={{ width: `${p.diasSin === null ? 100 : (p.diasSin / max) * 100}%`, background: '#c53030' }} /></span>
          <span className="sv-rank-sub">{p.entidad}{p.supervisor ? ` · ${p.supervisor}` : ''}</span>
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
