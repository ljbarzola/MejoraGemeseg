import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { Ban, Eye, FileDown, Receipt } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import ClearFiltersButton from '../common/ClearFiltersButton';
import ColumnPickerMenu from '../common/ColumnPickerMenu';
import ExportTableButton from '../common/ExportTableButton';
import FiltroFecha from '../common/FiltroFecha';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import RowActionsMenu, { type RowAction } from '../common/RowActionsMenu';
import RetencionEmitidaDetalleModal, {
  AnularRetencionModal, ESTADO_RETENCION_COLOR, ESTADO_RETENCION_LABEL, bajarPdfRetencion,
} from './RetencionEmitidaDetalleModal';
import { Contador, KpiFila, dinero } from '../ventas/dashboard/DashboardBits';
import { useToast } from '../../contexts/ToastContext';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { empresaCorta, useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { getRetencionesEmitidas, type EstadoRetencion, type RetencionResumen } from '../../services/contabilidad-retenciones.service';
import { rangoDeAtajo, type FiltroFechaValor } from '../../utils/rangoFechas';
import { mensajeDe, textoDia } from '../../utils/facturacion';

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const COLUMNAS: { key: string; label: string }[] = [
  { key: 'empresa', label: 'Empresa' },
  { key: 'numero', label: 'Número' },
  { key: 'proveedor', label: 'Proveedor' },
  { key: 'gasto', label: 'Comprobante' },
  { key: 'codigos', label: 'Códigos' },
  { key: 'renta', label: 'Renta' },
  { key: 'iva', label: 'IVA' },
  { key: 'total', label: 'Retenido' },
  { key: 'estado', label: 'Estado' },
  { key: 'autorizacion', label: 'Autorización' },
];
const POR_DEFECTO = ['empresa', 'numero', 'proveedor', 'gasto', 'codigos', 'renta', 'iva', 'total', 'estado'];
const ANCHO: Record<string, number> = { empresa: 100, numero: 150, proveedor: 120, gasto: 140, codigos: 120, renta: 90, iva: 90, total: 105, estado: 90, autorizacion: 200 };
const NUM = new Set(['renta', 'iva', 'total']);
const ORDEN_ESTADO: EstadoRetencion[] = ['EMITIDA', 'ANULADA'];

/**
 * Retenciones emitidas a proveedores (pestaña de Gastos): lo que la empresa retuvo al pagar. Cada fila se abre en su
 * comprobante, se baja en PDF o se anula; el valor retenido ya está descontado de lo que se le debe al proveedor.
 */
export default function RetencionesEmitidasTab({
  puedeEscribir, recarga, onCambio, onVerGasto, abrirRetencion,
}: {
  /** ?retencion=<id> (el ATS enlaza así para escribir la autorización): abre ese comprobante. */
  abrirRetencion?: number;
  puedeEscribir: boolean;
  recarga: number;
  /** Algo cambió (p. ej. se anuló una retención): la pantalla refresca sus listas. */
  onCambio: (mensaje?: string) => void;
  onVerGasto: (gastoId: number) => void;
}) {
  const { showToast } = useToast();
  // Filtro «Empresas»: viaja solo en la consulta; aquí se vuelve a cargar cuando cambia.
  const { clave: claveEmpresas, variasMarcadas } = useEmpresasContab();
  const [lista, setLista] = useState<RetencionResumen[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const [periodo, setPeriodo] = useEstadoRecordado<FiltroFechaValor>('periodo', { atajo: '90', ...rangoDeAtajo('90') });
  const [viendo, setViendo] = useState<number | null>(null);
  useEffect(() => { if (abrirRetencion) setViendo(abrirRetencion); }, [abrirRetencion]);
  const [anulando, setAnulando] = useState<RetencionResumen | null>(null);
  const [propia, setPropia] = useState(0);

  const cargar = useCallback(() => {
    setLoading(true);
    getRetencionesEmitidas({ desde: periodo.desde || undefined, hasta: periodo.hasta || undefined })
      .then((d) => { setLista(d); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudieron cargar las retenciones. Inténtalo de nuevo.')))
      .finally(() => setLoading(false));
  }, [periodo.desde, periodo.hasta, claveEmpresas]);
  useEffect(cargar, [cargar, recarga, propia]);

  const columnPrefs = useColumnPreferences('contabilidad-retenciones-emitidas', POR_DEFECTO);
  // La columna «Empresa» solo aparece cuando hay más de una empresa marcada en el filtro.
  const columnasDisponibles = useMemo(() => COLUMNAS.filter((c) => c.key !== 'empresa' || variasMarcadas), [variasMarcadas]);
  const visibles = columnPrefs.visible.filter((k) => columnasDisponibles.some((c) => c.key === k));
  const tablaRef = useResizableColumns('contabilidad-retenciones-emitidas', ['fecha', ...visibles, 'acciones']);

  const cf = useColumnFilters<RetencionResumen>(lista, [
    { key: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', soloDia: true, getValue: (r) => r.fecha },
    { key: 'empresa', etiqueta: 'Empresa', tipo: 'valores', vacio: 'Sin empresa', getValues: (r) => r.emisorNombre || null },
    { key: 'numero', etiqueta: 'Número', tipo: 'texto', getValue: (r) => r.numero },
    { key: 'proveedor', etiqueta: 'Proveedor', tipo: 'valores', getValues: (r) => r.proveedorNombre },
    { key: 'gasto', etiqueta: 'Comprobante', tipo: 'texto', getValue: (r) => r.gastoNumero },
    { key: 'codigos', etiqueta: 'Códigos', tipo: 'texto', getValue: (r) => r.codigos },
    { key: 'renta', etiqueta: 'Renta', tipo: 'numero', getValue: (r) => r.totalRenta, formato: (n) => dinero(n) },
    { key: 'iva', etiqueta: 'IVA', tipo: 'numero', getValue: (r) => r.totalIva, formato: (n) => dinero(n) },
    { key: 'total', etiqueta: 'Retenido', tipo: 'numero', getValue: (r) => r.total, formato: (n) => dinero(n) },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ORDEN_ESTADO, etiquetasConocidas: ESTADO_RETENCION_LABEL, getValues: (r) => ({ valor: r.estado, etiqueta: ESTADO_RETENCION_LABEL[r.estado] }) },
    { key: 'autorizacion', etiqueta: 'Autorización', tipo: 'texto', getValue: (r) => r.autorizacion },
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };
  const filas = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    if (!q) return cf.filas;
    return cf.filas.filter((r) => sinTildes([r.numero, r.proveedorNombre, r.proveedorIdentificacion, r.gastoNumero, r.autorizacion, r.codigos].join(' ')).includes(q));
  }, [cf.filas, busqueda]);

  const resumen = useMemo(() => {
    const vig = filas.filter((r) => r.estado === 'EMITIDA');
    return { n: vig.length, total: vig.reduce((s, r) => s + r.total, 0), renta: vig.reduce((s, r) => s + r.totalRenta, 0), iva: vig.reduce((s, r) => s + r.totalIva, 0) };
  }, [filas]);

  const valor = (r: RetencionResumen, k: string): string | number => {
    switch (k) {
      case 'fecha': return textoDia(r.fecha);
      case 'empresa': return empresaCorta(r.emisorNombre);
      case 'numero': return r.numero;
      case 'proveedor': return r.proveedorNombre;
      case 'ruc': return r.proveedorIdentificacion;
      case 'gasto': return r.gastoNumero;
      case 'codigos': return r.codigos;
      case 'renta': return r.totalRenta;
      case 'iva': return r.totalIva;
      case 'total': return r.total;
      case 'estado': return ESTADO_RETENCION_LABEL[r.estado];
      case 'autorizacion': return r.autorizacion;
      default: return '';
    }
  };

  async function pdf(r: RetencionResumen) {
    try { await bajarPdfRetencion(r.id, r.numero, false); } catch (e) { showToast(mensajeDe(e, 'No se pudo generar el PDF. Inténtalo de nuevo.'), 'error'); }
  }

  const acciones = (r: RetencionResumen): RowAction[] => [
    { label: 'Ver retención', icon: <Eye size={14} />, onClick: () => setViendo(r.id) },
    { label: 'Descargar PDF', icon: <FileDown size={14} />, onClick: () => { void pdf(r); } },
    { label: 'Ver el gasto', icon: <Receipt size={14} />, onClick: () => onVerGasto(r.gastoId) },
    ...(puedeEscribir && r.estado === 'EMITIDA' ? [{ label: 'Anular retención', icon: <Ban size={14} />, danger: true, onClick: () => setAnulando(r) }] : []),
  ];

  return (
    <>
      <ErrorBanner mensaje={error} />
      <div style={{ marginTop: 16 }}>
        <KpiFila>
          <Contador titulo="Retenido" valor={dinero(resumen.total)} color="#6b46c1" detalle={`${resumen.n} retenciones vigentes`} />
          <Contador titulo="Impuesto a la renta" valor={dinero(resumen.renta)} color="#2b6cb0" detalle="Por entregar al SRI" />
          <Contador titulo="IVA" valor={dinero(resumen.iva)} color="#b7791f" detalle="Por entregar al SRI" />
        </KpiFila>
      </div>

      <div className="filter-bar gasto-filtros" style={{ marginTop: 16 }}>
        <div className="filter-bar-fields">
          <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por número, proveedor, RUC o comprobante..." className="filtro-buscar" />
          <FiltroFecha propio label="Fecha de la retención" valor={periodo} onChange={setPeriodo} title="Fecha en que se emitió la retención" />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu columns={columnasDisponibles} visible={columnPrefs.visible} pinned={columnPrefs.pinned} maxPinned={columnPrefs.maxPinned}
            fixedLabel="Fecha" onApply={(keys, fijas) => columnPrefs.set(keys, fijas)} />
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
          <ExportTableButton titulo="Retenciones emitidas" columns={[{ key: 'fecha', label: 'Fecha' }, { key: 'ruc', label: 'RUC o cédula' }, ...columnasDisponibles]}
            defaultKeys={['fecha', ...visibles]} rows={filas} getValue={valor} />
        </div>
      </div>
      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading && lista.length === 0 ? (
          <div className="loading-state">Cargando retenciones...</div>
        ) : lista.length === 0 ? (
          <div className="empty-state"><div>No hay retenciones en estas fechas. Se emiten desde el detalle de un gasto con «Emitir retención».</div></div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table tabla-compacta" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: 105 }}>Fecha <ColumnFilter cf={cf} col="fecha" orden={cf.ordenDe('fecha')} /></th>
                  {visibles.map((k) => (
                    <th key={k} style={{ width: ANCHO[k], textAlign: NUM.has(k) ? 'right' : undefined }}>
                      {columnasDisponibles.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                    </th>
                  ))}
                  <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay retenciones que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />}
                {filas.map((r) => (
                  <tr key={r.id} style={r.estado === 'ANULADA' ? { opacity: 0.55, textDecoration: 'line-through' } : undefined}>
                    <td>{textoDia(r.fecha)}</td>
                    {visibles.map((k) => {
                      if (NUM.has(k)) {
                        const n = valor(r, k) as number;
                        return <td key={k} style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: k === 'total' ? 700 : undefined }}>{k !== 'total' && n === 0 ? '—' : dinero(n)}</td>;
                      }
                      switch (k) {
                        case 'numero': return (
                          <td key={k} style={{ whiteSpace: 'nowrap' }}>
                            <button type="button" className="gasto-inline-btn" style={{ fontSize: 13, textDecoration: 'none', color: '#2b6cb0', fontWeight: 600, fontFamily: 'monospace' }} onClick={() => setViendo(r.id)}>{r.numero}</button>
                          </td>
                        );
                        case 'proveedor': return <td key={k}><span className="truncate" title={r.proveedorNombre}>{r.proveedorNombre}</span></td>;
                        case 'gasto': return <td key={k} style={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{r.gastoNumero}</td>;
                        case 'estado': return <td key={k}><span className="gasto-pastilla" style={{ background: ESTADO_RETENCION_COLOR[r.estado] }}>{ESTADO_RETENCION_LABEL[r.estado]}</span></td>;
                        case 'autorizacion': return <td key={k} style={{ fontFamily: 'monospace', fontSize: 12 }}><span className="truncate" title={r.autorizacion}>{r.autorizacion || '—'}</span></td>;
                        default: {
                          const v = valor(r, k);
                          return <td key={k}><span className="truncate" title={String(v)}>{v === '' ? '—' : v}</span></td>;
                        }
                      }
                    })}
                    <td className="col-acciones"><RowActionsMenu actions={acciones(r)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {viendo !== null && (
        <RetencionEmitidaDetalleModal retencionId={viendo} puedeEscribir={puedeEscribir} onClose={() => setViendo(null)}
          onCambio={(msg) => { setPropia((n) => n + 1); onCambio(msg); }}
          onVerGasto={(id) => { setViendo(null); onVerGasto(id); }} />
      )}
      {anulando && (
        <AnularRetencionModal retencion={anulando} onClose={() => setAnulando(null)}
          onHecho={() => { setAnulando(null); setPropia((n) => n + 1); onCambio('Retención anulada'); }} />
      )}
    </>
  );
}
