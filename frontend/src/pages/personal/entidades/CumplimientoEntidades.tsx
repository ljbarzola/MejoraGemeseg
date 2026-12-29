import { useState, useEffect, useMemo } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { useNavigate, useLocation } from 'react-router-dom';
import { RefreshCw, AlertTriangle, Hourglass, ClipboardCheck } from 'lucide-react';
import {
  getComplianceOverview,
  type ComplianceOverviewItem,
} from '../../../services/entidades.service';
import GuardiaComplianceModal from '../../../components/personal/GuardiaComplianceModal';
import RrhhPageHeader from '../../../components/personal/RrhhPageHeader';
import { cedulaVisible } from '../../../utils/postulacionValidacion';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import FiltrarOrdenarMovil from '../../../components/common/FiltrarOrdenarMovil';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import AvisoCorto from '../../../components/personal/AvisoCorto';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { filtroDeValores } from '../../../utils/columnFilters';
import { useEsCelular } from '../../../hooks/useEsCelular';
import '../../../styles/lista-tarjetas.css';

const TIPO_COLOR: Record<string, { bg: string; fg: string }> = {
  PUBLICA: { bg: '#bfdbfe', fg: '#1d4ed8' },
  PRIVADA: { bg: '#e9d8fd', fg: '#6b46c1' },
};

// Las alertas de un guardia (columna «Alertas»): un guardia puede tener varias a la vez; sin ninguna está «Al día».
const ALERTAS_ORDEN = ['VENCIDO', 'POR_VENCER', 'FALTANTE', 'AL_DIA'];
const ALERTAS_ETIQUETA: Record<string, string> = {
  VENCIDO: 'Con algo vencido',
  POR_VENCER: 'Con algo por vencer',
  FALTANTE: 'Con algo faltante',
  AL_DIA: 'Al día',
};
const alertasDe = (item: ComplianceOverviewItem): { valor: string; etiqueta: string }[] => {
  const claves: string[] = [];
  if (item.requisitosVencidos.length > 0) claves.push('VENCIDO');
  if (item.requisitosPorVencer.length > 0) claves.push('POR_VENCER');
  if (item.requisitosFaltantes.length > 0) claves.push('FALTANTE');
  if (claves.length === 0) claves.push('AL_DIA');
  return claves.map((k) => ({ valor: k, etiqueta: ALERTAS_ETIQUETA[k] }));
};
const porcentajeCumplido = (item: ComplianceOverviewItem) =>
  item.totalRequisitos > 0 ? Math.round((item.cumplidos / item.totalRequisitos) * 100) : 0;

const CLAVE_TABLA = 'rrhh-cumplimiento';
const COLUMNAS = [
  { key: 'entidad', label: 'Entidad' },
  { key: 'cumplimiento', label: 'Cumplimiento' },
  { key: 'alertas', label: 'Alertas' },
];
const COLUMNAS_POR_DEFECTO = ['entidad', 'cumplimiento', 'alertas'];
const ANCHO_COLUMNA: Record<string, number> = { entidad: 280, cumplimiento: 190, alertas: 220 };

export default function CumplimientoEntidades() {
  const navigate = useNavigate();
  const location = useLocation();
  const esCelular = useEsCelular();

  const [overview, setOverview] = useState<ComplianceOverviewItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedCedula, setSelectedCedula] = useState<string | null>(null);

  // Desde «Documentación digital» del Dashboard se llega con las alertas (y el documento) ya filtrados.
  const pedido = location.state as { filtroAlertas?: string[]; buscar?: string } | null;
  const [search, setSearch] = useEstadoRecordado('search', pedido?.buscar ?? '');

  const load = () => {
    setLoading(true);
    setError('');
    getComplianceOverview()
      .then((o) => setOverview(o || []))
      .catch((err: any) => setError(err.response?.data?.message || 'No se pudo cargar el cumplimiento.'))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const openDetail = (cedula: string) => setSelectedCedula(cedula);
  const closeDetail = () => setSelectedCedula(null);

  // Los filtros viven en la cabecera de cada columna (useColumnFilters); aquí solo falta el buscador general.
  const cf = useColumnFilters<ComplianceOverviewItem>(overview, [
    { key: 'guardia', etiqueta: 'Guardia', tipo: 'texto', getValue: (i) => `${i.asignacion.nombreGuardia} ${cedulaVisible(i.asignacion.cedulaReal ?? i.asignacion.cedula)}` },
    {
      key: 'entidad', etiqueta: 'Entidad', tipo: 'valores',
      getValues: (i) => ({ valor: String(i.entidad.id), etiqueta: i.entidad.nombre }),
    },
    { key: 'cumplimiento', etiqueta: 'Cumplimiento (%)', tipo: 'numero', getValue: porcentajeCumplido, formato: (n) => `${n}%` },
    { key: 'alertas', etiqueta: 'Alertas', tipo: 'valores', orden: ALERTAS_ORDEN, etiquetasConocidas: ALERTAS_ETIQUETA, getValues: alertasDe },
  ], { inicial: pedido?.filtroAlertas ? { alertas: filtroDeValores(pedido.filtroAlertas) } : {} });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return cf.filas;
    return cf.filas.filter((item) =>
      item.asignacion.nombreGuardia.toLowerCase().includes(search.toLowerCase()) ||
      item.asignacion.cedula.includes(search) ||
      (item.asignacion.cedulaReal ?? '').includes(search) ||
      item.requisitosFaltantes.some((r) => r.requisito.nombre.toLowerCase().includes(search.toLowerCase())) ||
      item.requisitosVencidos.some((r) => r.requisito.nombre.toLowerCase().includes(search.toLowerCase())) ||
      item.requisitosPorVencer.some((r) => r.requisito.nombre.toLowerCase().includes(search.toLowerCase())));
  }, [cf.filas, search]);

  // Columnas a gusto de cada persona: «Guardia» va primero y «Acciones» al final.
  const columnPrefs = useColumnPreferences(CLAVE_TABLA, COLUMNAS_POR_DEFECTO);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns(CLAVE_TABLA, ['guardia', ...visibles, 'acciones']);

  const hayFiltrosActivos = search.trim() !== '' || cf.hayFiltros;
  const limpiarTodo = () => { setSearch(''); cf.limpiar(); };

  return (
    <div className="page-container">
      <RrhhPageHeader
        title="Cumplimiento"
        description="Cada guardia con sus documentos al día, por vencer, vencidos o faltantes. Abre un guardia para aprobar documentos o enviarle un recordatorio."
        actions={
          <button className="btn-secondary" onClick={load} disabled={loading}>
            <RefreshCw size={16} className={loading ? 'spin' : undefined} /> {loading ? 'Cargando...' : 'Actualizar'}
          </button>
        }
      />

      {error && (
        <div style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{error}</div>
      )}

      <AvisoCorto detalle="Aquí solo aparecen los guardias con una asignación vigente a una entidad registrada en RRHH. El «Con asignación» del Listado de Guardias cuenta también a quienes están en un puesto de Operaciones, por eso esa cifra puede ser mayor.">
        Los datos vienen de la carpeta de Drive. Si algo está desactualizado, sincroniza desde{' '}
        <button
          type="button"
          onClick={() => navigate('/rrhh/guardias', { state: { from: location.pathname } })}
          style={{ background: 'none', border: 'none', padding: 0, color: '#1d4ed8', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline', fontSize: 'inherit' }}
        >
          Listado de Guardias
        </button>
        .
      </AvisoCorto>

      <div className="admin-section">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
          <h2 style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '1rem', fontWeight: 700, color: 'var(--azul-oscuro)', margin: 0 }}>
            <ClipboardCheck size={16} /> Asignaciones vigentes ({filtered.length}{filtered.length !== overview.length ? ` de ${overview.length}` : ''})
          </h2>
        </div>

        <p style={{ margin: '-6px 0 12px', fontSize: '0.8rem', color: '#718096' }}>
          Solo cuenta a quienes siguen en servicio con una entidad de RRHH; en Guardias, «Con asignación» suma también los puestos de Operaciones.
        </p>

        <div className="filter-bar barra-lista-movil" style={{ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap' }}>
          <input
            type="text"
            placeholder="Buscar por guardia, cédula o documento..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: '1 1 240px', minWidth: '200px', padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: '10px', fontSize: '0.9rem' }}
          />
          {!esCelular && <ColumnPickerMenu
            columns={COLUMNAS}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Guardia"
            onApply={(keys, fijas) => columnPrefs.set(keys, fijas)}
          />}
          <FiltrarOrdenarMovil cf={cf} resultados={filtered.length} />
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltrosActivos} />
        </div>

        <ChipsFiltros cf={cf} />

        {loading ? (
          <div className="loading-state">Cargando cumplimiento...</div>
        ) : overview.length === 0 ? (
          <div className="empty-state">No hay guardias con una asignación activa a una entidad todavía.</div>
        ) : esCelular ? (
          <div className="lista-tarjetas">
            {filtered.length === 0 && (
              <div className="empty-state">
                Ningún guardia coincide con estos filtros.
                <button type="button" className="btn-secondary" onClick={limpiarTodo} style={{ marginTop: 8 }}>Limpiar</button>
              </div>
            )}
            {filtered.map((item) => {
              const faltantes = item.requisitosFaltantes.length;
              const vencidos = item.requisitosVencidos.length;
              const porVencer = item.requisitosPorVencer.length;
              return (
                <article key={item.asignacion.id} className="lista-tarjeta">
                  <div className="lista-tarjeta-cab">
                    <div className="lista-tarjeta-titulo">
                      <div className="lista-tarjeta-nombre">{item.asignacion.nombreGuardia}</div>
                      <div className="lista-tarjeta-sub"><span style={{ fontFamily: 'monospace' }}>{cedulaVisible(item.asignacion.cedulaReal ?? item.asignacion.cedula)}</span> · {item.entidad.nombre}</div>
                    </div>
                  </div>
                  <dl className="lista-tarjeta-datos">
                    <div className="lista-tarjeta-par"><dt>Cumplimiento</dt><dd>{item.cumplidos} de {item.totalRequisitos} ({porcentajeCumplido(item)}%)</dd></div>
                    <div className="lista-tarjeta-par">
                      <dt>Alertas</dt>
                      <dd style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        {faltantes > 0 && <span className="status-badge" style={{ background: '#fed7d7', color: '#c53030' }}>{faltantes} faltante{faltantes > 1 ? 's' : ''}</span>}
                        {vencidos > 0 && <span className="status-badge" style={{ background: '#fed7d7', color: '#c53030' }}>{vencidos} vencido{vencidos > 1 ? 's' : ''}</span>}
                        {porVencer > 0 && <span className="status-badge" style={{ background: '#fefcbf', color: '#975a16' }}>{porVencer} por vencer</span>}
                        {faltantes === 0 && vencidos === 0 && porVencer === 0 && <span className="status-badge" style={{ background: '#c6f6d5', color: '#276749' }}>Al día</span>}
                      </dd>
                    </div>
                  </dl>
                  <div className="lista-tarjeta-acciones">
                    <button type="button" className="auth-btn" onClick={() => openDetail(item.asignacion.cedula)} style={{ padding: '8px 16px' }}>Ver detalle</button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table
              className="tasks-table resizable-table"
              ref={tablaRef}
              data-fijas={columnPrefs.fijas}
              style={{ minWidth: `${260 + visibles.reduce((t, k) => t + (ANCHO_COLUMNA[k] ?? 140), 0) + 130}px` }}
            >
              <thead>
                <tr>
                  <th style={{ width: '260px' }}>Guardia<ColumnFilter cf={cf} col="guardia" orden={cf.ordenDe('guardia')} /></th>
                  {visibles.map((k) => (
                    <th key={k} style={{ width: `${ANCHO_COLUMNA[k] ?? 140}px` }}>
                      {COLUMNAS.find((c) => c.key === k)!.label}<ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                    </th>
                  ))}
                  <th className="col-acc-fija" style={{ textAlign: 'right', width: '130px' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 && (
                  <FilaSinResultados columnas={visibles.length + 2} mensaje="Ningún guardia coincide con estos filtros." onLimpiar={limpiarTodo} />
                )}
                {filtered.map((item) => {
                  const faltantes = item.requisitosFaltantes.length;
                  const vencidos = item.requisitosVencidos.length;
                  const porVencer = item.requisitosPorVencer.length;
                  return (
                    <tr key={item.asignacion.id}>
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{item.asignacion.nombreGuardia}</div>
                        <div style={{ fontSize: '0.72rem', color: '#718096', fontFamily: 'monospace' }}>{cedulaVisible(item.asignacion.cedulaReal ?? item.asignacion.cedula)}</div>
                      </td>
                      {visibles.map((k) => {
                        switch (k) {
                          case 'entidad': return (
                          <td key={k}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                              {item.entidad.nombre}
                              <span className="status-badge" style={{ background: TIPO_COLOR[item.entidad.tipo]?.bg, color: TIPO_COLOR[item.entidad.tipo]?.fg }}>
                                {item.entidad.tipo === 'PUBLICA' ? 'Pública' : 'Privada'}
                              </span>
                            </div>
                          </td>
                          );
                          case 'cumplimiento': return (
                          <td key={k}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <div style={{ flex: 1, background: '#e2e8f0', height: '8px', borderRadius: '4px', overflow: 'hidden', minWidth: '60px' }}>
                                <div
                                  style={{
                                    width: item.totalRequisitos > 0 ? `${Math.round((item.cumplidos / item.totalRequisitos) * 100)}%` : '0%',
                                    background: vencidos > 0 || faltantes > 0 ? '#c53030' : porVencer > 0 ? '#d97706' : '#22c55e',
                                    height: '100%',
                                  }}
                                />
                              </div>
                              <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--azul-oscuro)', whiteSpace: 'nowrap' }}>
                                {item.cumplidos}/{item.totalRequisitos}
                              </span>
                            </div>
                          </td>
                          );
                          case 'alertas': return (
                          <td key={k}>
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                              {faltantes > 0 && (
                                <span className="status-badge" style={{ background: '#fed7d7', color: '#c53030', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                  <AlertTriangle size={12} /> {faltantes} faltante{faltantes > 1 ? 's' : ''}
                                </span>
                              )}
                              {vencidos > 0 && (
                                <span className="status-badge" style={{ background: '#fed7d7', color: '#c53030', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                  <AlertTriangle size={12} /> {vencidos} vencido{vencidos > 1 ? 's' : ''}
                                </span>
                              )}
                              {porVencer > 0 && (
                                <span className="status-badge" style={{ background: '#fefcbf', color: '#975a16', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                  <Hourglass size={12} /> {porVencer} por vencer
                                </span>
                              )}
                              {faltantes === 0 && vencidos === 0 && porVencer === 0 && (
                                <span className="status-badge" style={{ background: '#c6f6d5', color: '#276749' }}>Al día</span>
                              )}
                            </div>
                          </td>
                          );
                          default: return <td key={k} />;
                        }
                      })}
                      <td style={{ textAlign: 'right' }}>
                        <button
                          onClick={() => openDetail(item.asignacion.cedula)}
                          style={{ padding: '6px 14px', whiteSpace: 'nowrap', background: 'var(--azul-oscuro)', color: '#fff', border: 'none', borderRadius: '8px', fontWeight: 600, cursor: 'pointer', fontSize: '0.8rem' }}
                        >
                          Ver detalle
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL DETALLE DE CUMPLIMIENTO (pieza compartida con GuardiasList.tsx) */}
      <GuardiaComplianceModal cedula={selectedCedula} onClose={closeDetail} onChanged={load} />
    </div>
  );
}
