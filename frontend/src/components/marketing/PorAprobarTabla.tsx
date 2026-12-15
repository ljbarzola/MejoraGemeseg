import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ClearFiltersButton from '../common/ClearFiltersButton';
import ColumnPickerMenu from '../common/ColumnPickerMenu';
import ExportTableButton from '../common/ExportTableButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useSortableTable } from '../../hooks/useSortableTable';
import RowActionsMenu from '../common/RowActionsMenu';
import ErrorAviso from './ErrorAviso';
import RechazarPiezaModal from './RechazarPiezaModal';
import { etiquetaCanal, etiquetaTipo, fechaMarketing } from './marketingEtiquetas';
import { aprobarPieza, listarPorAprobar, rechazarPieza } from '../../services/marketing.service';
import type { MarketingPiezaPorAprobar } from '../../types/marketing';

// «Pieza» es la columna fija; las demás las elige cada persona con «Columnas».
const COLUMNAS = [
  { key: 'campania', label: 'Campaña' },
  { key: 'canal', label: 'Canal' },
  { key: 'tipo', label: 'Tipo' },
  { key: 'enviadoPor', label: 'Enviada por' },
  { key: 'enviadoEn', label: 'Enviada' },
];
const POR_DEFECTO = COLUMNAS.map((c) => c.key);
const EXPORTAR = [{ key: 'titulo', label: 'Pieza' }, { key: 'extracto', label: 'Texto' }, ...COLUMNAS];
const nombre = (p: MarketingPiezaPorAprobar) => p.titulo || etiquetaTipo(p.tipo);

/** Vista del especialista: las piezas de todas las campañas que esperan su revisión. */
export default function PorAprobarTabla({ onCambio }: { onCambio: (pendientes: number) => void }) {
  const navigate = useNavigate();
  const [piezas, setPiezas] = useState<MarketingPiezaPorAprobar[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [rechazando, setRechazando] = useState<MarketingPiezaPorAprobar | null>(null);
  const [trabajando, setTrabajando] = useState<number | null>(null);

  const cargar = () =>
    listarPorAprobar()
      .then((lista) => { setPiezas(lista); onCambio(lista.length); })
      .catch((err: any) => setError(err.response?.data?.message || 'No se pudo cargar lo que está por aprobar.'))
      .finally(() => setCargando(false));
  useEffect(() => { cargar(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const tablaRef = useResizableColumns('marketing-por-aprobar');
  const prefs = useColumnPreferences('marketing-por-aprobar', POR_DEFECTO);
  const visibles = prefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const cf = useColumnFilters<MarketingPiezaPorAprobar>(piezas, [
    { key: 'titulo', etiqueta: 'Pieza', tipo: 'texto', getValue: (p) => `${nombre(p)} ${p.extracto}` },
    { key: 'campania', etiqueta: 'Campaña', tipo: 'texto', getValue: (p) => p.campania },
    { key: 'canal', etiqueta: 'Canal', tipo: 'texto', getValue: (p) => etiquetaCanal(p.canal) },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'texto', getValue: (p) => etiquetaTipo(p.tipo) },
    { key: 'enviadoPor', etiqueta: 'Enviada por', tipo: 'texto', getValue: (p) => p.enviadoPor || '—' },
    { key: 'enviadoEn', etiqueta: 'Enviada', tipo: 'fecha', getValue: (p) => p.enviadoEn || '' },
  ]);
  const { filas, thProps, ordenDe } = useSortableTable(
    cf.filas,
    {
      titulo: (p) => nombre(p),
      campania: (p) => p.campania,
      canal: (p) => etiquetaCanal(p.canal),
      tipo: (p) => etiquetaTipo(p.tipo),
      enviadoPor: (p) => p.enviadoPor || '',
      enviadoEn: (p) => (p.enviadoEn ? new Date(p.enviadoEn).getTime() : 0),
    },
    'enviadoEn',
    'asc',
  );

  const aprobar = async (p: MarketingPiezaPorAprobar) => {
    setTrabajando(p.id);
    setError('');
    try {
      await aprobarPieza(p.id);
      await cargar();
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo aprobar la pieza.');
    } finally {
      setTrabajando(null);
    }
  };

  if (cargando) return <div className="loading-state">Cargando lo que está por aprobar...</div>;
  return (
    <>
      <ErrorAviso mensaje={error} />
      {piezas.length === 0 ? (
        <div className="admin-section">
          <div className="empty-state">No hay piezas esperando aprobación. Cuando alguien envíe piezas a aprobar desde una campaña, aparecen aquí.</div>
        </div>
      ) : (
        <>
          <div className="filter-bar">
            <div className="filter-bar-fields" />
            <div className="filter-bar-actions">
              <ColumnPickerMenu
                columns={COLUMNAS}
                visible={prefs.visible}
                pinned={prefs.pinned}
                maxPinned={prefs.maxPinned}
                fixedLabel="Pieza"
                onApply={(keys, fijas) => prefs.set(keys, fijas)}
              />
              <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
              <ExportTableButton
                titulo="Piezas por aprobar"
                columns={EXPORTAR}
                defaultKeys={['titulo', ...visibles]}
                rows={filas}
                getValue={(p, key) => {
                  switch (key) {
                    case 'titulo': return nombre(p);
                    case 'extracto': return p.extracto;
                    case 'campania': return p.campania;
                    case 'canal': return etiquetaCanal(p.canal);
                    case 'tipo': return etiquetaTipo(p.tipo);
                    case 'enviadoPor': return p.enviadoPor || '';
                    default: return fechaMarketing(p.enviadoEn);
                  }
                }}
              />
            </div>
          </div>
          <ChipsFiltros cf={cf} />
          <div className="admin-section">
            <div className="tasks-table-wrapper">
              <table className="tasks-table resizable-table" ref={tablaRef} data-fijas={prefs.fijas}>
                <thead>
                  <tr>
                    <th {...thProps('titulo')}>Pieza <ColumnFilter cf={cf} col="titulo" orden={ordenDe('titulo')} /></th>
                    {visibles.map((k) => (
                      <th key={k} {...thProps(k)}>
                        {COLUMNAS.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={ordenDe(k)} />
                      </th>
                    ))}
                    <th className="col-acciones col-acciones--ancha"><span className="visually-hidden">Acciones</span></th>
                  </tr>
                </thead>
                <tbody>
                  {filas.length === 0 && (
                    <FilaSinResultados columnas={2 + visibles.length} mensaje="No hay piezas que coincidan con los filtros." onLimpiar={cf.limpiar} />
                  )}
                  {filas.map((p) => (
                    <tr key={p.id}>
                      <td title={p.extracto}>
                        <strong>{nombre(p)}</strong>
                        <div style={{ fontSize: '0.8rem', color: '#64748b', maxWidth: 420, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.extracto}</div>
                      </td>
                      {visibles.map((k) => (
                        <td key={k}>
                          {k === 'campania' ? p.campania
                            : k === 'canal' ? etiquetaCanal(p.canal)
                            : k === 'tipo' ? etiquetaTipo(p.tipo)
                            : k === 'enviadoPor' ? (p.enviadoPor || '—')
                            : fechaMarketing(p.enviadoEn) || '—'}
                        </td>
                      ))}
                      <td className="col-acciones col-acciones--ancha">
                        <div className="acciones-iconos" style={{ justifyContent: 'flex-end' }}>
                          <button className="auth-btn marketing-fila-boton" disabled={trabajando === p.id} onClick={() => aprobar(p)}>
                            {trabajando === p.id ? 'Aprobando...' : 'Aprobar'}
                          </button>
                          <RowActionsMenu
                            actions={[
                              { label: 'Rechazar', hint: 'Pide corregirla: escribes el motivo.', disabled: trabajando === p.id, onClick: () => setRechazando(p) },
                              { label: 'Ver en la campaña', hint: 'Abre la pieza completa con su vista previa.', onClick: () => navigate(`/marketing/campanias/${p.campaignId}?tab=piezas`) },
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
      {rechazando && (
        <RechazarPiezaModal
          titulo={nombre(rechazando)}
          onClose={() => setRechazando(null)}
          onRechazar={async (motivo) => {
            await rechazarPieza(rechazando.id, motivo);
            setRechazando(null);
            await cargar();
          }}
        />
      )}
    </>
  );
}
