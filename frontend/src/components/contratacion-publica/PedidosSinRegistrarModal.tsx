import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { getSolicitudesSinRegistrar, type CPSolicitudSinRegistrarResumen } from '../../services/contratacion-publica.service';
import ClearFiltersButton from '../common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import ErrorBanner from '../common/ErrorBanner';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useSortableTable } from '../../hooks/useSortableTable';
import { mensajeError, tituloMes } from '../../utils/entregasCp';

/**
 * Los pedidos a nombre de entidades sin registrar, para que el personal de Contratación Pública los encuentre y los abra
 * (no tienen ficha de entidad). Se abre desde «Por entregar» solo si hay alguno.
 */
export default function PedidosSinRegistrarModal({
  onClose,
  onAbrir,
}: {
  onClose: () => void;
  onAbrir: (solicitudId: number) => void;
}) {
  const [filas, setFilas] = useState<CPSolicitudSinRegistrarResumen[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getSolicitudesSinRegistrar().then(setFilas).catch((err) => { setFilas([]); setError(mensajeError(err, 'No se pudieron cargar los pedidos.')); });
  }, []);

  const cf = useColumnFilters<CPSolicitudSinRegistrarResumen>(filas ?? [], [
    { key: 'entidad', etiqueta: 'Entidad', tipo: 'texto', getValue: (s) => s.entidadNombre },
    { key: 'mes', etiqueta: 'Mes', tipo: 'fecha', soloDia: true, getValue: (s) => `${s.anio}-${String(s.mes).padStart(2, '0')}-01` },
    { key: 'motivo', etiqueta: 'Motivo', tipo: 'texto', getValue: (s) => s.motivo ?? '' },
  ]);
  const { filas: ordenadas, thProps, ordenDe } = useSortableTable(
    cf.filas,
    { entidad: (s) => s.entidadNombre, mes: (s) => s.anio * 100 + s.mes, motivo: (s) => s.motivo ?? '' },
    'mes',
    'desc',
  );

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-lg" style={{ width: "min(1040px, 94vw)", maxWidth: "94vw" }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Pedidos de entidades sin registrar</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <div className="modal-body">
          <ErrorBanner mensaje={error} />
          <p style={{ margin: '0 0 10px', fontSize: '0.85rem', color: '#718096' }}>
            Documentos pedidos a nombre de una entidad que no está en Entidades (por ejemplo una subasta). No suman a tus procesos proyectados.
          </p>
          {filas === null ? (
            <div className="loading-state">Cargando...</div>
          ) : filas.length === 0 ? (
            <div className="empty-state">No hay pedidos de entidades sin registrar.</div>
          ) : (
            <>
              <div className="filter-bar" style={{ marginBottom: 8 }}>
                <div className="filter-bar-fields" />
                <div className="filter-bar-actions"><ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} /></div>
              </div>
              <ChipsFiltros cf={cf} />
              <div className="tasks-table-wrapper">
                <table className="tasks-table">
                  <thead>
                    <tr>
                      <th {...thProps('entidad')}>Entidad <ColumnFilter cf={cf} col="entidad" orden={ordenDe('entidad')} /></th>
                      <th {...thProps('mes')}>Mes <ColumnFilter cf={cf} col="mes" orden={ordenDe('mes')} /></th>
                      <th {...thProps('motivo')}>Motivo <ColumnFilter cf={cf} col="motivo" orden={ordenDe('motivo')} /></th>
                      <th>Documentos</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ordenadas.length === 0 && (
                      <FilaSinResultados columnas={4} mensaje="No hay pedidos que coincidan con los filtros." onLimpiar={cf.limpiar} />
                    )}
                    {ordenadas.map((s) => (
                      <tr key={s.id} onClick={() => onAbrir(s.id)} style={{ cursor: 'pointer' }}>
                        <td style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}><span className="truncate" title={s.entidadNombre}>{s.entidadNombre}</span></td>
                        <td><span className="truncate">{tituloMes(s.anio, s.mes, s.periodoCiclo)}</span></td>
                        <td><span className="truncate" title={s.motivo ?? undefined}>{s.motivo ?? '—'}</span></td>
                        <td>
                          {s.total === 0 ? '—' : `${s.aprobadas} de ${s.total} aprobados`}
                          {s.vencidas > 0 && <div style={{ color: '#c53030', fontWeight: 700, fontSize: '0.72rem' }}>{s.vencidas} vencido(s)</div>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>
        </div>
      </div>
    </div>
  );
}
