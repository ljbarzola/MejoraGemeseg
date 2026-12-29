import { useEffect, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { Navigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import {
  aprobarDocumento,
  getPorRevisar,
  getRevisionesIA,
  rechazarDocumento,
} from '../../services/contratacion-publica.service';
import type { CPDocumentoBandeja } from '../../types/contratacion-publica';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import CPPageHeader from '../../components/contratacion-publica/CPPageHeader';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import RevisionPanel, { type DocumentoRevisable } from '../../components/contratacion-publica/RevisionPanel';
import { REVISION_IA_COLOR, REVISION_IA_ETIQUETA } from '../../components/contratacion-publica/RevisionIA';
import type { CPEstadoRevisionIA } from '../../types/contratacion-publica';
import { usePerm } from '../../contexts/PermissionsContext';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useSortableTable } from '../../hooks/useSortableTable';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import TipoPedidoTag from '../../components/contratacion-publica/TipoPedidoTag';
import { formatFechaHoraSync } from '../../utils/formatFechaHora';
import { formatoFecha, mensajeError, tituloMes } from '../../utils/entregasCp';

const aRevisable = (f: CPDocumentoBandeja): DocumentoRevisable => ({
  id: f.id,
  nombre: f.nombre,
  descripcion: f.descripcion,
  entidadNombre: f.entidadNombre,
  periodo: tituloMes(f.anio, f.mes, f.periodoCiclo),
  estado: f.estado,
  fechaLimite: f.fechaLimite,
  vencida: f.vencida,
  origen: f.origen ?? null,
  url: f.url ?? null,
  nota: f.notaEntrega ?? null,
  renovacion: !!f.renovacion,
  motivoRechazo: f.motivoRechazo,
  entregadoPorNombre: f.entregadoPorNombre ?? null,
  entregadoAt: f.entregadoAt ?? null,
  revisadoPorNombre: f.revisadoPorNombre ?? null,
  revisadoAt: f.revisadoAt ?? null,
});

/**
 * "Por aprobar" (ruta /por-revisar): todo lo que otras áreas entregaron y todavía no se revisó, de
 * todas las entidades juntas (lo más antiguo primero). Desde aquí se revisa uno
 * tras otro con el panel dividido, sin entrar entidad por entidad.
 */
export default function PorRevisarPage() {
  const { canWrite } = usePerm();
  const canEdit = canWrite('CONTRATACION_PUBLICA');
  const tablaRef = useResizableColumns('cp-por-revisar');

  const [filas, setFilas] = useState<CPDocumentoBandeja[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useEstadoRecordado('search', '');
  const [panel, setPanel] = useState<{ items: DocumentoRevisable[]; inicioId: number } | null>(null);
  // Lo que dijo el agente revisor de cada documento (etiqueta junto al nombre; es solo una sugerencia).
  const [notasIA, setNotasIA] = useState<Record<number, CPEstadoRevisionIA>>({});

  const load = (silencioso = false) => {
    if (!silencioso) setLoading(true);
    setError('');
    getPorRevisar()
      .then((r) => {
        setFilas(r);
        getRevisionesIA(r.map((f) => f.id))
          .then((n) => setNotasIA(Object.fromEntries(n.map((x) => [x.entregaId, x.estado as CPEstadoRevisionIA]))))
          .catch(() => undefined);
      })
      .catch((err) => setError(mensajeError(err, 'No se pudo cargar lo que falta aprobar.')))
      .finally(() => setLoading(false));
  };
  useEffect(() => { if (canEdit) load(); }, [canEdit]);

  // Filtros en la cabecera de cada columna.
  const cf = useColumnFilters<CPDocumentoBandeja>(filas, [
    { key: 'nombre', etiqueta: 'Documento', tipo: 'texto', getValue: (f) => f.nombre },
    { key: 'entidad', etiqueta: 'Entidad', tipo: 'valores', getValues: (f) => ({ valor: f.entidadId === null ? `sin-registrar:${f.entidadNombre}` : String(f.entidadId), etiqueta: f.entidadNombre }) },
    { key: 'mes', etiqueta: 'Mes', tipo: 'fecha', soloDia: true, getValue: (f) => `${f.anio}-${String(f.mes).padStart(2, '0')}-01` },
    { key: 'entregadoPor', etiqueta: 'Entregó', tipo: 'valores', vacio: 'Sin dato', getValues: (f) => f.entregadoPorNombre },
    { key: 'entregadoAt', etiqueta: 'Entregado', tipo: 'fecha', getValue: (f) => f.entregadoAt },
    { key: 'fechaLimite', etiqueta: 'Fecha límite', tipo: 'fecha', soloDia: true, getValue: (f) => f.fechaLimite },
  ]);

  const filtradas = cf.filas.filter((f) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      f.nombre.toLowerCase().includes(q) ||
      f.entidadNombre.toLowerCase().includes(q) ||
      (f.entregadoPorNombre ?? '').toLowerCase().includes(q)
    );
  });

  const { filas: ordenadas, thProps, ordenDe } = useSortableTable(
    filtradas,
    {
      nombre: (f) => f.nombre,
      entidad: (f) => f.entidadNombre,
      mes: (f) => f.anio * 100 + f.mes,
      entregadoPor: (f) => f.entregadoPorNombre,
      entregadoAt: (f) => (f.entregadoAt ? Date.parse(f.entregadoAt) : null),
      fechaLimite: (f) => f.fechaLimite,
    },
    'entregadoAt',
  );

  const hayFiltros = !!search || cf.hayFiltros;
  const limpiarTodo = () => { setSearch(''); cf.limpiar(); };

  // Solo el personal de Contratación Pública revisa; el resto tiene su propia bandeja.
  if (!canEdit) return <Navigate to="/contratacion-publica/mis-documentos" replace />;

  const abrirPanel = (inicioId: number) => {
    // Foto de la lista tal como se ve ahora (con la búsqueda y el orden elegidos).
    setPanel({ items: ordenadas.map(aRevisable), inicioId });
  };

  const cerrarPanel = () => {
    setPanel(null);
    load(true);
  };

  return (
    <div className="page-container">
      <CPPageHeader
        pantalla="por-aprobar"
        title="Por aprobar"
        description={
          <>
            Los documentos que otras áreas entregaron y esperan tu decisión: míralos, apruébalos o recházalos con un motivo.
            {!loading && filas.length > 0 && (
              <>
                {' '}<strong>{filas.length} esperando tu aprobación</strong>
                {filas.some((f) => f.vencida) && <> · <strong style={{ color: '#c53030' }}>{filas.filter((f) => f.vencida).length} vencido(s)</strong></>}
              </>
            )}
          </>
        }
        actions={
          <button className="auth-btn" disabled={ordenadas.length === 0} onClick={() => ordenadas[0] && abrirPanel(ordenadas[0].id)}>
            <Search size={16} /> Revisar uno tras otro
          </button>
        }
      />

      {error && (
        <div style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{error}</div>
      )}

      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por documento, entidad o quién lo entregó..."
            style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: '10px', fontSize: '0.9rem' }}
          />
        </div>
        <div className="filter-bar-actions">
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
        </div>
      </div>

      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando lo que falta aprobar...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state">No hay documentos por aprobar. Todo lo entregado ya fue revisado.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table" ref={tablaRef}>
              <thead>
                <tr>
                  <th {...thProps('nombre')} style={{ width: '24%' }}>Documento <ColumnFilter cf={cf} col="nombre" orden={ordenDe('nombre')} /></th>
                  <th {...thProps('entidad')} style={{ width: '20%' }}>Entidad <ColumnFilter cf={cf} col="entidad" orden={ordenDe('entidad')} /></th>
                  <th {...thProps('mes')} style={{ width: '12%' }}>Mes <ColumnFilter cf={cf} col="mes" orden={ordenDe('mes')} /></th>
                  <th {...thProps('entregadoAt')} style={{ width: '20%' }}>Entregado <ColumnFilter cf={cf} col="entregadoAt" orden={ordenDe('entregadoAt')} /><ColumnFilter cf={cf} col="entregadoPor" segundo /></th>
                  <th {...thProps('fechaLimite')} style={{ width: '12%' }}>Fecha límite <ColumnFilter cf={cf} col="fechaLimite" orden={ordenDe('fechaLimite')} /></th>
                  <th style={{ textAlign: 'right', width: '12%' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {ordenadas.length === 0 && (
                  <FilaSinResultados
                    columnas={6}
                    mensaje="No hay documentos que coincidan con los filtros."
                    onLimpiar={hayFiltros ? limpiarTodo : undefined}
                  />
                )}
                {ordenadas.map((f) => (
                  <tr key={f.id} onClick={() => abrirPanel(f.id)} style={{ cursor: 'pointer' }}>
                    <td>
                      <span className="truncate" title={f.nombre} style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{f.nombre}</span>
                      {f.departmentName && <div style={{ fontSize: '0.75rem', color: '#718096' }}>{f.departmentName}</div>}
                      {notasIA[f.id] && notasIA[f.id] !== 'NO_LEIDO' && (
                        <span
                          className="status-badge"
                          title="Sugerencia del agente revisor sobre firma, sello, vigencia y si se lee. Tú decides."
                          style={{ marginTop: 4, background: REVISION_IA_COLOR[notasIA[f.id]].bg, color: REVISION_IA_COLOR[notasIA[f.id]].fg }}
                        >
                          {REVISION_IA_ETIQUETA[notasIA[f.id]]}
                        </span>
                      )}
                    </td>
                    <td><span className="truncate" title={f.entidadNombre}>{f.entidadNombre}</span><TipoPedidoTag tipo={f.tipoPedido} /></td>
                    <td><span className="truncate">{tituloMes(f.anio, f.mes, f.periodoCiclo)}</span></td>
                    <td>
                      <span className="truncate">{f.entregadoPorNombre ?? '—'}</span>
                      <div style={{ fontSize: '0.72rem', color: '#718096' }}>
                        {f.entregadoAt ? formatFechaHoraSync(f.entregadoAt) : ''}{f.origen === 'ENLACE' ? ' · enlace' : ''}
                      </div>
                    </td>
                    <td>
                      {formatoFecha(f.fechaLimite)}
                      {f.vencida && <div style={{ color: '#c53030', fontWeight: 700, fontSize: '0.72rem' }}>Vencido</div>}
                    </td>
                    <td style={{ textAlign: 'right' }} onClick={(ev) => ev.stopPropagation()}>
                      <button className="auth-btn" style={{ padding: '6px 12px', fontSize: '0.8rem', whiteSpace: 'nowrap' }} onClick={() => abrirPanel(f.id)}>
                        <Search size={13} /> Revisar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {panel && (
        <RevisionPanel
          items={panel.items}
          inicioId={panel.inicioId}
          puedeRevisar
          onClose={cerrarPanel}
          onAprobar={async (id, datos) => { await aprobarDocumento(id, datos); }}
          onRechazar={async (id, motivo) => { await rechazarDocumento(id, motivo); }}
        />
      )}
    </div>
  );
}
