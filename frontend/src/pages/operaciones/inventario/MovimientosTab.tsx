import { useEffect, useState } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { getMovimientos } from '../../../services/inventario.service';
import type { MovimientoInventario } from '../../../types/inventario';
import { TIPO_MOVIMIENTO_LABEL } from '../../../types/inventario';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import FiltroTipoEntidad from '../../../components/common/FiltroTipoEntidad';
import { useFiltroPuesto } from '../../../hooks/useTipoEntidad';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import { COLOR_MOVIMIENTO, formatoFecha, mensajeError, nombreArticulo } from './inventarioUi';

// La fecha siempre se ve (columna fija); el resto lo elige cada persona con «Columnas».
const COLUMNAS = [
  { key: 'tipo', label: 'Tipo' },
  { key: 'articulo', label: 'Artículo' },
  { key: 'cantidad', label: 'Cantidad' },
  { key: 'quien', label: 'Quién' },
  { key: 'detalle', label: 'Detalle' },
  { key: 'por', label: 'Registró' },
];
const DEFAULT_VISIBLE = COLUMNAS.map((c) => c.key);
const ANCHO: Record<string, string> = { tipo: '13.5%', articulo: '16.5%', cantidad: '13%', quien: '14%', detalle: '19%', por: '14%' };

/** Movimientos: todo lo que entró, salió o se corrigió, del más reciente al más antiguo (hasta 500). */
export default function MovimientosTab({ recarga }: { recarga: number }) {
  const columnPrefs = useColumnPreferences('op-inventario-movimientos', DEFAULT_VISIBLE);
  const columnasVisibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('op-inventario-movimientos3', ['fecha', ...columnasVisibles]);
  const [filas, setFilas] = useState<MovimientoInventario[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useEstadoRecordado('search', '');

  useEffect(() => {
    setLoading(true);
    getMovimientos()
      .then((m) => { setFilas(m); setError(''); })
      .catch((err) => setError(mensajeError(err, 'No se pudieron cargar los movimientos.')))
      .finally(() => setLoading(false));
  }, [recarga]);

  const porTipo = useFiltroPuesto();
  const delTipo = porTipo.tipo ? filas.filter((m) => porTipo.coincide(m.puestoId)) : filas;
  const cf = useColumnFilters<MovimientoInventario>(delTipo, [
    { key: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', getValue: (m) => m.fecha },
    { key: 'tipo', etiqueta: 'Movimiento', tipo: 'valores', orden: Object.keys(TIPO_MOVIMIENTO_LABEL), getValues: (m) => ({ valor: m.tipo, etiqueta: TIPO_MOVIMIENTO_LABEL[m.tipo] }) },
    { key: 'articulo', etiqueta: 'Artículo', tipo: 'texto', getValue: (m) => `${m.articulo} ${m.variante}` },
    { key: 'cantidad', etiqueta: 'Cantidad', tipo: 'numero', getValue: (m) => m.cantidad },
    { key: 'quien', etiqueta: 'A quién / de quién', tipo: 'texto', getValue: (m) => `${m.guardiaNombre ?? ''} ${m.puestoNombre ?? ''}` },
    { key: 'por', etiqueta: 'Registró', tipo: 'valores', getValues: (m) => ({ valor: m.porNombre, etiqueta: m.porNombre }) },
  ]);
  const q = search.trim().toLowerCase();
  const visibles = cf.filas.filter(
    (m) => !q || `${m.articulo} ${m.variante} ${m.guardiaNombre ?? ''} ${m.puestoNombre ?? ''} ${m.motivo ?? ''} ${m.documento ?? ''}`.toLowerCase().includes(q),
  );
  const hayFiltros = !!search || cf.hayFiltros;
  const limpiar = () => { setSearch(''); cf.limpiar(); };

  const celda = (k: string, m: MovimientoInventario) => {
    switch (k) {
      case 'tipo':
        return <span className="status-badge" style={{ background: COLOR_MOVIMIENTO[m.tipo].bg, color: COLOR_MOVIMIENTO[m.tipo].fg }}>{TIPO_MOVIMIENTO_LABEL[m.tipo]}</span>;
      case 'articulo':
        return nombreArticulo(m.articulo, m.variante);
      case 'cantidad':
        return <strong>{m.tipo === 'AJUSTE' && m.cantidad > 0 ? `+${m.cantidad}` : m.cantidad}</strong>;
      case 'quien':
        return <span style={{ fontSize: '0.85rem' }}>{m.guardiaNombre ?? m.puestoNombre ?? '—'}</span>;
      case 'detalle':
        return (
          <span style={{ fontSize: '0.82rem', color: '#4a5568' }}>
            {[m.estadoDevuelto && `Vuelve ${m.estadoDevuelto === 'DANADO' ? 'dañado' : m.estadoDevuelto === 'NUEVO' ? 'nuevo' : 'usado'}`, m.motivo, m.documento && `Doc. ${m.documento}`].filter(Boolean).join(' · ') || '—'}
          </span>
        );
      case 'por':
        return <span style={{ fontSize: '0.82rem' }}>{m.porNombre}</span>;
      default:
        return null;
    }
  };

  return (
    <>
      {error && <div className="form-error" style={{ marginBottom: 16 }}>{error}</div>}
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por artículo, guardia, puesto, motivo o documento..."
            style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem' }}
          />
          <FiltroTipoEntidad value={porTipo.tipo} onChange={porTipo.setTipo} />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Fecha"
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
        {loading ? (
          <div className="loading-state">Cargando movimientos...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state">Todavía no hay movimientos de dotación. Aparecen aquí al registrar una entrada, una entrega, una devolución, una baja o un ajuste.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table inv-tabla" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: '10%' }}>Fecha <ColumnFilter cf={cf} col="fecha" orden={cf.ordenDe('fecha')} /></th>
                  {columnasVisibles.map((k) => (
                    <th key={k} style={{ width: ANCHO[k] }} title={k === 'quien' ? 'A quién se entregó o quién devolvió' : undefined}>{COLUMNAS.find((c) => c.key === k)?.label} {k !== 'detalle' && <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibles.length === 0 && <FilaSinResultados columnas={columnasVisibles.length + 1} mensaje="Nada coincide con los filtros." onLimpiar={hayFiltros ? limpiar : undefined} />}
                {visibles.map((m) => (
                  <tr key={m.id}>
                    <td style={{ fontSize: '0.82rem', whiteSpace: 'nowrap' }}>{formatoFecha(m.fecha)}</td>
                    {columnasVisibles.map((k) => <td key={k}>{celda(k, m)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
