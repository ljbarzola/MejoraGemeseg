import { useState } from 'react';
import { Search, Upload } from 'lucide-react';
import type { CPDocumentoBandeja } from '../../types/contratacion-publica';
import ClearFiltersButton from '../common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import EntregarModal from '../contratacion-publica/EntregarModal';
import RevisionPanel from '../contratacion-publica/RevisionPanel';
import ParaCelda from './ParaCelda';
import './biblioteca/documentos.css';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useSortableTable } from '../../hooks/useSortableTable';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { ESTADO_COLOR, ESTADO_LABEL, formatoFecha } from '../../utils/entregasCp';
import { aRevisable, paraDe, pidioDe, prioridad } from './documentosComun';

/**
 * Pestaña «Por entregar» de Documentos: todo lo que le pidieron a la persona (de cualquier área), con su fecha límite.
 * Se entrega con un archivo o un enlace; lo rechazado se vuelve a entregar desde aquí.
 */
export default function PorEntregarTabla({
  filas,
  loading,
  onRecargar,
}: {
  filas: CPDocumentoBandeja[];
  loading: boolean;
  onRecargar: () => void;
}) {
  const tablaRef = useResizableColumns('doc-por-entregar');
  const [search, setSearch] = useState('');
  const [entregando, setEntregando] = useState<CPDocumentoBandeja | null>(null);
  const [viendoId, setViendoId] = useState<number | null>(null);

  const cf = useColumnFilters<CPDocumentoBandeja>(filas, [
    { key: 'nombre', etiqueta: 'Documento', tipo: 'texto', getValue: (f) => f.nombre },
    { key: 'para', etiqueta: 'Para', tipo: 'valores', getValues: (f) => ({ valor: paraDe(f), etiqueta: paraDe(f) }) },
    { key: 'pidio', etiqueta: 'Lo pidió', tipo: 'valores', getValues: (f) => ({ valor: pidioDe(f), etiqueta: pidioDe(f) }) },
    { key: 'fechaLimite', etiqueta: 'Fecha límite', tipo: 'fecha', soloDia: true, getValue: (f) => f.fechaLimite },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: Object.keys(ESTADO_LABEL), getValues: (f) => ({ valor: f.estado, etiqueta: ESTADO_LABEL[f.estado] }) },
  ]);

  const filtradas = cf.filas.filter((f) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return f.nombre.toLowerCase().includes(q) || paraDe(f).toLowerCase().includes(q) || pidioDe(f).toLowerCase().includes(q);
  });

  const { filas: ordenadas, thProps, ordenDe } = useSortableTable(
    filtradas,
    { nombre: (f) => f.nombre, para: (f) => paraDe(f), pidio: (f) => pidioDe(f), fechaLimite: (f) => f.fechaLimite, prioridad },
    'prioridad',
  );

  const hayFiltros = !!search || cf.hayFiltros;
  const limpiarTodo = () => { setSearch(''); cf.limpiar(); };

  return (
    <>
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por documento, entidad o persona..."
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
          <div className="loading-state">Cargando tus documentos...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state">
            No tienes documentos por entregar. Cuando alguien te pida uno, aparecerá aquí con su fecha límite.
            Para pedirle uno a otra persona, pulsa <strong>«Pedir documento»</strong>.
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table" ref={tablaRef} style={{ minWidth: 860 }}>
              <thead>
                <tr>
                  <th {...thProps('nombre')} style={{ width: '23%' }}>Documento <ColumnFilter cf={cf} col="nombre" orden={ordenDe('nombre')} /></th>
                  <th {...thProps('para')} style={{ width: '13%' }}>Para <ColumnFilter cf={cf} col="para" orden={ordenDe('para')} /></th>
                  <th {...thProps('pidio')} style={{ width: '24%' }}>Lo pidió <ColumnFilter cf={cf} col="pidio" orden={ordenDe('pidio')} /></th>
                  <th {...thProps('fechaLimite')} style={{ width: '11%' }}>Fecha límite <ColumnFilter cf={cf} col="fechaLimite" orden={ordenDe('fechaLimite')} /></th>
                  <th {...thProps('prioridad')} style={{ width: '12%' }}>Estado <ColumnFilter cf={cf} col="estado" orden={ordenDe('prioridad')} /></th>
                  <th style={{ textAlign: 'right', width: '17%' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {ordenadas.length === 0 && (
                  <FilaSinResultados columnas={6} mensaje="No hay documentos que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />
                )}
                {ordenadas.map((f) => (
                  <tr key={f.id}>
                    <td>
                      <span className="truncate" title={f.nombre} style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{f.nombre}</span>{f.renovacion && <span className="doc-chip" title="Al aprobarlo pasa a ser el documento vigente">Renovación</span>}{f.tipoNombre && !f.renovacion && <span className="doc-chip" style={{ background: '#edf2f7', color: '#4a5568' }} title="Tipo de documento">{f.tipoNombre}</span>}
                      {f.descripcion && <div style={{ fontSize: '0.75rem', color: '#718096' }}>{f.descripcion}</div>}
                    </td>
                    <td><ParaCelda f={f} /></td>
                    <td><span title={pidioDe(f)}>{pidioDe(f)}</span></td>
                    <td>
                      {formatoFecha(f.fechaLimite)}
                      {f.vencida && <div style={{ color: '#c53030', fontWeight: 700, fontSize: '0.72rem' }}>Vencido</div>}
                    </td>
                    <td>
                      <span className="status-badge" style={{ background: ESTADO_COLOR[f.estado].bg, color: ESTADO_COLOR[f.estado].fg }}>
                        {ESTADO_LABEL[f.estado]}
                      </span>
                      {f.estado === 'RECHAZADO' && f.motivoRechazo && (
                        <div style={{ fontSize: '0.72rem', color: '#c53030', marginTop: 2 }}>{f.motivoRechazo}</div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'stretch' }}>
                        {(f.url || f.origen === 'NOTA') && (
                          <button className="btn-secondary" style={{ padding: '6px 10px', fontSize: '0.8rem', whiteSpace: 'nowrap', justifyContent: 'center' }} onClick={() => setViendoId(f.id)}>
                            <Search size={13} /> Ver detalle
                          </button>
                        )}
                        <button className="auth-btn" style={{ padding: '6px 10px', fontSize: '0.8rem', whiteSpace: 'nowrap', justifyContent: 'center' }} onClick={() => setEntregando(f)}>
                          <Upload size={13} /> {f.estado === 'RECHAZADO' ? 'Entregar de nuevo' : 'Entregar'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {viendoId !== null && (
        <RevisionPanel
          items={filas.filter((f) => f.url || f.origen === 'NOTA').map(aRevisable)}
          inicioId={viendoId}
          puedeRevisar={false}
          conIA={false}
          onClose={() => setViendoId(null)}
          onAprobar={async () => undefined}
          onRechazar={async () => undefined}
        />
      )}

      {entregando && (
        <EntregarModal
          entrega={entregando}
          onCancel={() => setEntregando(null)}
          onEntregada={() => { setEntregando(null); onRecargar(); }}
        />
      )}
    </>
  );
}
