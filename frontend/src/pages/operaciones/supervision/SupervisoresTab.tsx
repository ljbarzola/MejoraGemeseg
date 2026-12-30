import { conUnidad } from '../../../utils/plural';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { Check, Users } from 'lucide-react';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { fijarSupervisoresDePuesto, getPersonasSupervisor, getPuestosFijos, getSupervisores } from '../../../services/supervision.service';
import type { PersonaSupervisor, PuestoFijo, SupervisorFila } from '../../../types/supervision';
import SelectorSupervisores from '../../../components/operaciones/SelectorSupervisores';
import SupervisorDetalleModal from './SupervisorDetalleModal';
import { mensajeErrorSupervision } from './supervisionUi';
import './supervision.css';

const cero = <span style={{ color: '#cbd5e0' }}>0</span>;

const TIPO_TEXTO = { PUBLICA: 'Pública', PRIVADA: 'Privada' } as const;

const COLUMNAS = [
  { key: 'zona', label: 'Zona' },
  { key: 'usuario', label: 'Usuario de la app' },
  { key: 'puestos', label: 'Puestos' },
  { key: 'publicos', label: 'Públicos' },
  { key: 'privados', label: 'Privados' },
  { key: 'horarios', label: 'En horarios' },
];
const POR_DEFECTO = COLUMNAS.map((c) => c.key);

const zonaDe = (s: SupervisorFila) => [s.provincia, s.ciudad].filter(Boolean).join(' · ');

/**
 * Pestaña «Supervisores»: las personas con cargo «Supervisor» y los guardias elegidos para algún puesto, su zona, si tienen usuario de la app y cuántos puestos
 * fijos atienden; al abrir una se ven y editan sus puestos. Debajo, los puestos que ningún supervisor atiende, con asignación rápida.
 * Los supervisores siguen siendo guardias: pueden estar en horarios y cubrir turnos.
 */
export default function SupervisoresTab({ puedeEditar, onAviso }: { puedeEditar: boolean; onAviso: (texto: string) => void }) {
  const columnPrefs = useColumnPreferences('op-supervision-supervisores', POR_DEFECTO);
  const [supervisores, setSupervisores] = useState<SupervisorFila[]>([]);
  const [puestos, setPuestos] = useState<PuestoFijo[]>([]);
  const [personas, setPersonas] = useState<PersonaSupervisor[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const [abierto, setAbierto] = useState<number | null>(null);

  const cargar = () => {
    setError('');
    return Promise.all([getSupervisores(), getPuestosFijos(), getPersonasSupervisor()])
      .then(([l, p, x]) => { setSupervisores(l.supervisores); setPuestos(p); setPersonas(x); })
      .catch((err) => setError(mensajeErrorSupervision(err, 'No se pudo cargar la lista de supervisores.')))
      .finally(() => setCargando(false));
  };
  useEffect(() => { void cargar(); }, []);

  const cf = useColumnFilters<SupervisorFila>(supervisores, [
    { key: 'nombre', etiqueta: 'Supervisor', tipo: 'texto', getValue: (s) => s.nombre },
    { key: 'zona', etiqueta: 'Zona', tipo: 'valores', vacio: 'Sin zona', getValues: (s) => (s.provincia ? { valor: s.provincia, etiqueta: s.provincia } : null) },
    { key: 'usuario', etiqueta: 'Usuario de la app', tipo: 'valores', orden: ['SI', 'NO'], getValues: (s) => ({ valor: s.tieneUsuario ? 'SI' : 'NO', etiqueta: s.tieneUsuario ? 'Enlazado' : 'Sin enlazar' }) },
    { key: 'puestos', etiqueta: 'Puestos', tipo: 'numero', getValue: (s) => s.puestos },
    { key: 'publicos', etiqueta: 'Públicos', tipo: 'numero', getValue: (s) => s.publicos },
    { key: 'privados', etiqueta: 'Privados', tipo: 'numero', getValue: (s) => s.privados },
    { key: 'horarios', etiqueta: 'En horarios', tipo: 'numero', getValue: (s) => s.turnosEnHorarios },
  ]);
  const filas = cf.filas.filter((s) => {
    const q = busqueda.trim().toLowerCase();
    return !q || s.nombre.toLowerCase().includes(q) || zonaDe(s).toLowerCase().includes(q);
  });
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiar = () => { setBusqueda(''); cf.limpiar(); };

  const columnasVisibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const etiqueta = (k: string) => COLUMNAS.find((c) => c.key === k)?.label ?? k;
  const celda = (k: string, s: SupervisorFila) => {
    switch (k) {
      case 'zona': return zonaDe(s) || <span style={{ color: '#a0aec0' }}>Sin zona</span>;
      case 'usuario':
        return s.tieneUsuario
          ? <span className="status-badge" style={{ background: '#c6f6d5', color: '#276749' }} title={s.usuarioNombre ?? undefined}><Check size={12} /> Enlazado</span>
          : <span className="status-badge" style={{ background: '#edf2f7', color: '#4a5568' }}>Sin enlazar</span>;
      case 'puestos': return s.puestos ? <b>{s.puestos}</b> : cero;
      case 'publicos': return s.publicos || cero;
      case 'privados': return s.privados || cero;
      case 'horarios':
        return s.turnosEnHorarios
          ? <span title="Turnos de guardia en Horarios (15 días atrás a 31 adelante)">{s.turnosEnHorarios} {s.turnosEnHorarios === 1 ? 'turno' : 'turnos'}</span>
          : <span style={{ color: '#cbd5e0' }}>No</span>;
      default: return '';
    }
  };

  const sinSupervisor = useMemo(() => puestos.filter((p) => p.asignados.length === 0), [puestos]);
  const sinRef = useRef<HTMLDivElement>(null);
  const conPuestos = supervisores.filter((s) => s.puestos > 0).length;
  const enlazados = supervisores.filter((s) => s.tieneUsuario).length;
  const cubiertos = puestos.length - sinSupervisor.length;

  return (
    <>
      {error && <div className="form-error" style={{ marginBottom: 14 }}>{error}</div>}
      {!cargando && supervisores.length > 0 && (
        <div className='dash-kpis' style={{ marginBottom: 14, borderRadius: 14 }}>
          <div className='dash-kpi' style={{ ['--kpi' as string]: '#1e4fa3' }}>
            <span className='dash-kpi-t'>Supervisores</span>
            <span className='dash-kpi-v'>{supervisores.length}</span>
            <span className='dash-kpi-d'>{conPuestos} con puestos fijos</span>
          </div>
          <div className='dash-kpi' style={{ ['--kpi' as string]: '#1f7a4d' }}>
            <span className='dash-kpi-t'>Puestos con supervisor</span>
            <span className='dash-kpi-v'>{cubiertos}</span>
            <span className='dash-kpi-d'>de {conUnidad(puestos.length, 'puesto vigente', 'puestos vigentes')} hoy</span>
          </div>
          <button type='button' className='dash-kpi' style={{ ['--kpi' as string]: '#c0392b' }} onClick={() => sinRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
            <span className='dash-kpi-t'>Puestos sin supervisor</span>
            <span className='dash-kpi-v'>{sinSupervisor.length}</span>
            <span className='dash-kpi-d'>Asígnalos abajo</span>
          </button>
          <div className='dash-kpi' style={{ ['--kpi' as string]: '#a86b12' }}>
            <span className='dash-kpi-t'>Con usuario de la app</span>
            <span className='dash-kpi-v'>{enlazados}</span>
            <span className='dash-kpi-d'>
              {puedeEditar && enlazados < supervisores.length
                ? `${supervisores.length - enlazados} sin usuario (abre su ficha)`
                : 'Pueden registrar visitas'}
            </span>
          </div>
        </div>
      )}

      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por nombre o zona..."
            style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: '10px', fontSize: '0.9rem' }}
          />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Supervisor"
            onApply={async (keys, fijas) => {
              const guardado = await columnPrefs.set(keys, fijas);
              if (!guardado) setError('Se aplicó en este navegador, pero no se pudo guardar en tu cuenta.');
            }}
          />
          <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
        </div>
      </div>
      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {cargando ? (
          <div className="loading-state">Cargando supervisores...</div>
        ) : supervisores.length === 0 ? (
          <div className="empty-state">
            Todavía no hay personas con cargo «Supervisor» en el padrón. Márcalo en la ficha de la persona (Operaciones → Guardias → Editar → cargo).
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table" data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ minWidth: 220 }}>Supervisor <ColumnFilter cf={cf} col="nombre" orden={cf.ordenDe('nombre')} /></th>
                  {columnasVisibles.map((k) => <th key={k}>{etiqueta(k)} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} /></th>)}
                  <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && <FilaSinResultados columnas={columnasVisibles.length + 2} mensaje="No hay supervisores que coincidan con los filtros." onLimpiar={hayFiltros ? limpiar : undefined} />}
                {filas.map((s) => (
                  <tr key={s.id} onClick={() => setAbierto(s.id)} style={{ cursor: 'pointer' }}>
                    <td style={{ fontWeight: 600 }}>{s.nombre}{!s.esSupervisor && <span style={{ fontWeight: 400, color: '#718096' }}> (guardia)</span>}</td>
                    {columnasVisibles.map((k) => <td key={k}>{celda(k, s)}</td>)}
                    <td className="col-acciones" onClick={(e) => e.stopPropagation()}>
                      <button type="button" className="btn-secondary" onClick={() => setAbierto(s.id)}>Abrir</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {!cargando && (
        <div ref={sinRef} style={{ scrollMarginTop: 80 }}><SinSupervisorPanel
          puestos={sinSupervisor}
          personas={personas}
          puedeEditar={puedeEditar}
          onAsignado={(texto) => { onAviso(texto); void cargar(); }}
          onError={setError}
        /></div>
      )}

      {abierto !== null && (
        <SupervisorDetalleModal
          supervisorId={abierto}
          puedeEditar={puedeEditar}
          onClose={() => { setAbierto(null); void cargar(); }}
        />
      )}
    </>
  );
}

/** «Puestos sin supervisor»: los puestos de contratos activos que ningún supervisor atiende, con asignación rápida. */
function SinSupervisorPanel({
  puestos,
  personas,
  puedeEditar,
  onAsignado,
  onError,
}: {
  puestos: PuestoFijo[];
  personas: PersonaSupervisor[];
  puedeEditar: boolean;
  onAsignado: (texto: string) => void;
  onError: (texto: string) => void;
}) {
  const [elegidos, setElegidos] = useState<Record<number, number[]>>({});
  const [ocupado, setOcupado] = useState<number | null>(null);
  // Lo del Excel que se conserva en cada puesto mientras se elige (si no se tocó, todo).
  const [textos, setTextos] = useState<Record<number, string[]>>({});

  const cf = useColumnFilters<PuestoFijo>(puestos, [
    { key: 'entidad', etiqueta: 'Entidad', tipo: 'valores', getValues: (p) => ({ valor: String(p.entidadId), etiqueta: p.entidad }) },
    { key: 'contrato', etiqueta: 'Contrato', tipo: 'texto', getValue: (p) => p.contrato },
    { key: 'puesto', etiqueta: 'Puesto', tipo: 'texto', getValue: (p) => p.puesto },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', orden: ['PUBLICA', 'PRIVADA'], getValues: (p) => ({ valor: p.tipo, etiqueta: TIPO_TEXTO[p.tipo] }) },
    { key: 'provincia', etiqueta: 'Provincia', tipo: 'valores', getValues: (p) => ({ valor: p.provincia, etiqueta: p.provincia }) },
  ]);

  const asignar = async (p: PuestoFijo) => {
    const ids = elegidos[p.puestoId] ?? [];
    const quedan = textos[p.puestoId] ?? p.sinEnlazar;
    if (!ids.length && quedan.length === p.sinEnlazar.length) return;
    setOcupado(p.puestoId);
    try {
      await fijarSupervisoresDePuesto(p.puestoId, ids, quedan);
      setElegidos((e) => { const n = { ...e }; delete n[p.puestoId]; return n; });
      const nombres = ids.map((i) => personas.find((x) => x.id === i)?.nombre).filter(Boolean).join(' y ');
      onAsignado(nombres ? `«${p.puesto}» ahora lo atiende ${nombres}.` : `Se guardó «${p.puesto}».`);
      setTextos((x) => { const n = { ...x }; delete n[p.puestoId]; return n; });
    } catch (err) {
      onError(mensajeErrorSupervision(err, 'No se pudo asignar el puesto.'));
    } finally {
      setOcupado(null);
    }
  };

  return (
    <div className="admin-section" style={{ marginTop: 16, borderLeft: puestos.length ? '4px solid #ed8936' : undefined }}>
      <h3 style={{ marginTop: 0, fontSize: '0.95rem' }}><Users size={16} style={{ verticalAlign: -3 }} /> Puestos sin supervisor ({puestos.length})</h3>
      {puestos.length === 0 ? (
        <div className="empty-state" style={{ padding: 12 }}>Todos los puestos de contratos activos tienen supervisor.</div>
      ) : (
        <>
          <p style={{ fontSize: '0.82rem', color: '#718096', margin: '0 0 8px' }}>
            {puedeEditar ? 'Elige uno o dos; salen primero los supervisores y después los guardias.' : 'Ningún supervisor los atiende.'}
          </p>
          <ChipsFiltros cf={cf} />
          <div className="tasks-table-wrapper" style={{ maxHeight: 420, overflow: 'auto' }}>
            <table className="tasks-table">
              <thead>
                <tr>
                  <th>Entidad <ColumnFilter cf={cf} col="entidad" orden={cf.ordenDe('entidad')} /></th>
                  <th>Contrato <ColumnFilter cf={cf} col="contrato" orden={cf.ordenDe('contrato')} /></th>
                  <th>Puesto <ColumnFilter cf={cf} col="puesto" orden={cf.ordenDe('puesto')} /></th>
                  <th>Tipo <ColumnFilter cf={cf} col="tipo" orden={cf.ordenDe('tipo')} /></th>
                  <th>Provincia <ColumnFilter cf={cf} col="provincia" orden={cf.ordenDe('provincia')} /></th>
                  {puedeEditar && <th style={{ minWidth: 330 }}>Asignar a</th>}
                </tr>
              </thead>
              <tbody>
                {cf.filas.length === 0 && <FilaSinResultados columnas={puedeEditar ? 6 : 5} mensaje="No hay puestos que coincidan con los filtros." onLimpiar={cf.limpiar} />}
                {cf.filas.map((p) => {
                  return (
                    <tr key={p.puestoId}>
                      <td>{p.entidad}</td>
                      <td>{p.contrato}</td>
                      <td style={{ fontWeight: 600 }}>
                        {p.puesto}
                        {!puedeEditar && p.sinEnlazar.length > 0 && <span style={{ display: 'block', fontWeight: 400, color: '#4a5568', fontSize: '0.78rem' }}>Supervisor según el Excel: {p.sinEnlazar.join(', ')}</span>}
                      </td>
                      <td>{TIPO_TEXTO[p.tipo]}</td>
                      <td>{p.provincia}</td>
                      {puedeEditar && (
                        <td>
                          <div className="sup-asignar">
                            <div className="sup-asignar-lista">
                              <SelectorSupervisores
                                id={`sup-${p.puestoId}`}
                                value={elegidos[p.puestoId] ?? []}
                                onChange={(v) => setElegidos((x) => ({ ...x, [p.puestoId]: v }))}
                                personas={personas}
                                provincia={p.provincia}
                                sinEnlazar={textos[p.puestoId] ?? p.sinEnlazar}
                                onSinEnlazar={(v) => setTextos((x) => ({ ...x, [p.puestoId]: v }))}
                              />
                            </div>
                            <button type="button" className="auth-btn" disabled={(!elegidos[p.puestoId]?.length && (textos[p.puestoId] ?? p.sinEnlazar).length === p.sinEnlazar.length) || ocupado === p.puestoId} onClick={() => void asignar(p)}>
                              {ocupado === p.puestoId ? '...' : elegidos[p.puestoId]?.length ? 'Asignar' : 'Guardar'}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
