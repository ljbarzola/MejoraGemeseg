import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCheck, RefreshCw, Undo2 } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import ClearFiltersButton from '../common/ClearFiltersButton';
import FiltrarOrdenarMovil from '../common/FiltrarOrdenarMovil';
import ColumnPickerMenu from '../common/ColumnPickerMenu';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import RowActionsMenu, { type RowAction } from '../common/RowActionsMenu';
import { Contador, KpiFila, dinero } from '../ventas/dashboard/DashboardBits';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useTablaTarjetas } from '../../hooks/useTablaTarjetas';
import { useToast } from '../../contexts/ToastContext';
import {
  getComprobantesRecibidos, marcarComprobanteRevisado, reabrirComprobanteRecibido, reintentarComprobanteRecibido, type ComprobanteRecibido,
} from '../../services/contabilidad-gastos.service';
import { mensajeDe, textoDia } from '../../utils/facturacion';
import '../../pages/contabilidad/gastos.css';

const TIPO: Record<string, string> = { '01': 'Factura', '04': 'Nota de crédito', '07': 'Retención' };
const ESTADO: Record<string, string> = { PENDIENTE: 'Por revisar', ASOCIADA: 'Asociada', REVISADA: 'Revisada' };
const COLOR: Record<string, string> = { PENDIENTE: '#b7791f', ASOCIADA: '#2f855a', REVISADA: '#718096' };
const COLUMNAS = [
  { key: 'tipo', label: 'Comprobante' },
  { key: 'numero', label: 'Número' },
  { key: 'tercero', label: 'Proveedor o cliente' },
  { key: 'relacionado', label: 'De la factura' },
  { key: 'total', label: 'Valor' },
  { key: 'estado', label: 'Estado' },
  { key: 'motivo', label: 'Qué falta' },
];
const POR_DEFECTO = ['tipo', 'numero', 'tercero', 'total', 'estado', 'motivo'];

/**
 * «Por revisar» (2026-12-22): lo que llegó en la carga desde el SRI y no es una factura de compra. Las retenciones que no encontraron su factura
 * esperan aquí (se pueden reintentar cuando la factura exista) y las notas de crédito de proveedores quedan registradas para revisarlas:
 * no cambian ningún gasto por sí solas.
 */
export default function ComprobantesRecibidosTab({ puedeEscribir, recarga, onCambio }: { puedeEscribir: boolean; recarga: number; onCambio: (msg?: string) => void }) {
  const { showToast } = useToast();
  const [filas, setFilas] = useState<ComprobanteRecibido[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState<number | null>(null);
  const columnPrefs = useColumnPreferences('contabilidad-comprobantes-recibidos', POR_DEFECTO);
  const refTarjetas = useTablaTarjetas();

  const cargar = useCallback(() => {
    setLoading(true);
    getComprobantesRecibidos()
      .then((d) => { setFilas(d); setError(''); })
      .catch((e) => { console.error(e); setError(mensajeDe(e, 'No se pudo cargar la lista. Inténtalo de nuevo.')); })
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => { cargar(); }, [cargar, recarga]);

  const cf = useColumnFilters<ComprobanteRecibido>(filas, [
    { key: 'tipo', etiqueta: 'Comprobante', tipo: 'valores', getValues: (c) => ({ valor: c.tipo, etiqueta: TIPO[c.tipo] ?? c.tipo }) },
    { key: 'numero', etiqueta: 'Número', tipo: 'texto', getValue: (c) => c.numero },
    { key: 'tercero', etiqueta: 'Proveedor o cliente', tipo: 'valores', getValues: (c) => c.contraparteNombre || null },
    { key: 'relacionado', etiqueta: 'De la factura', tipo: 'texto', getValue: (c) => c.documentoRelacionado },
    { key: 'total', etiqueta: 'Valor', tipo: 'numero', getValue: (c) => c.total, formato: (n) => dinero(n) },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['PENDIENTE', 'ASOCIADA', 'REVISADA'], etiquetasConocidas: ESTADO, getValues: (c) => ({ valor: c.estado, etiqueta: ESTADO[c.estado] ?? c.estado }) },
  ]);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const pendientes = useMemo(() => filas.filter((c) => c.estado === 'PENDIENTE'), [filas]);

  async function reintentar(c: ComprobanteRecibido) {
    setOcupado(c.id);
    try {
      const r = await reintentarComprobanteRecibido(c.id);
      // Que todavía no aparezca su factura no es un error: se avisa con un mensaje informativo.
      showToast(r.ok ? r.mensaje : `Todavía no se encontró su factura. ${r.mensaje}`, r.ok ? 'success' : 'info');
      if (r.ok) onCambio(); else cargar();
    } catch (e) { console.error(e); showToast(mensajeDe(e, 'No se pudo volver a intentar.'), 'error'); } finally { setOcupado(null); }
  }
  async function revisada(c: ComprobanteRecibido) {
    setOcupado(c.id);
    try { await marcarComprobanteRevisado(c.id); showToast('Marcada como revisada', 'success'); cargar(); } catch (e) { console.error(e); showToast(mensajeDe(e, 'No se pudo marcar como revisada.'), 'error'); } finally { setOcupado(null); }
  }
  async function reabrir(c: ComprobanteRecibido) {
    setOcupado(c.id);
    try { await reabrirComprobanteRecibido(c.id); showToast('Volvió a «Por revisar»', 'success'); cargar(); } catch (e) { console.error(e); showToast(mensajeDe(e, 'No se pudo deshacer. Inténtalo de nuevo.'), 'error'); } finally { setOcupado(null); }
  }
  const acciones = (c: ComprobanteRecibido): RowAction[] => !puedeEscribir ? [] : c.estado === 'REVISADA' ? [
    { label: 'Volver a «Por revisar»', icon: <Undo2 size={14} />, onClick: () => void reabrir(c), disabled: ocupado === c.id, hint: 'Deshace «Marcar como revisada»' },
  ] : c.estado !== 'PENDIENTE' ? [] : [
    ...(c.tipo === '07' ? [{ label: 'Volver a buscar su factura', icon: <RefreshCw size={14} />, onClick: () => void reintentar(c), disabled: ocupado === c.id }] : []),
    { label: 'Marcar como revisada', icon: <CheckCheck size={14} />, onClick: () => void revisada(c), disabled: ocupado === c.id },
  ];

  return (
    <>
      <div style={{ marginTop: 16 }}>
        <KpiFila>
          <Contador titulo="Por revisar" valor={String(pendientes.length)} color="#b7791f" detalle="Retenciones sin factura, notas de crédito y facturas a otro RUC" />
          <Contador titulo="Retenciones asociadas" valor={String(filas.filter((c) => c.tipo === '07' && c.estado === 'ASOCIADA').length)} color="#2f855a" detalle="Ya descontadas de su factura" />
          <Contador titulo="Notas de crédito" valor={dinero(filas.filter((c) => c.tipo === '04').reduce((s, c) => s + c.total, 0))} color="#6b46c1" detalle="De proveedores, a revisar" />
        </KpiFila>
      </div>
      <p className="gasto-ayuda" style={{ marginTop: 12 }}>
        Aquí llega lo que se carga desde el SRI y no se registra como gasto. Una <strong>retención</strong> se descuenta sola de su factura cuando la encuentra; si no, espera aquí.
        Una <strong>nota de crédito</strong> de proveedor queda guardada para que la revises: por ahora no cambia el gasto de la factura que corrige.
        Una <strong>factura emitida a otro RUC</strong> no es de esta empresa, por eso no se registra: revísala y márcala como revisada.
      </p>
      <ErrorBanner mensaje={error} />
      <div className="filter-bar" style={{ marginTop: 8 }}>
        <div className="filter-bar-actions" style={{ marginLeft: 'auto' }}>
          <ColumnPickerMenu columns={COLUMNAS} visible={columnPrefs.visible} pinned={columnPrefs.pinned} maxPinned={columnPrefs.maxPinned}
            fixedLabel="Fecha" onApply={(keys, fijas) => columnPrefs.set(keys, fijas)} />
          <FiltrarOrdenarMovil cf={cf} />
          <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
        </div>
      </div>
      <ChipsFiltros cf={cf} />
      <div className="admin-section">
        {loading && filas.length === 0 ? (
          <div className="loading-state">Cargando...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state"><div>Todavía no hay retenciones ni notas de crédito cargadas. Se cargan con «Cargar del SRI».</div></div>
        ) : (
          <div className="tasks-table-wrapper tabla-tarjetas" ref={refTarjetas}>
            <table className="tasks-table tabla-compacta" data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: 105 }}>Fecha</th>
                  {visibles.map((k) => (
                    <th key={k} style={{ textAlign: k === 'total' ? 'right' : undefined, minWidth: k === 'motivo' ? 190 : k === 'tercero' ? 150 : undefined, width: k === 'estado' ? 110 : k === 'numero' ? 140 : k === 'tipo' ? 120 : undefined }}>
                      {COLUMNAS.find((c) => c.key === k)!.label} {k !== 'motivo' && <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />}
                    </th>
                  ))}
                  <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {cf.filas.length === 0 && <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay comprobantes que coincidan con los filtros." onLimpiar={cf.hayFiltros ? cf.limpiar : undefined} />}
                {cf.filas.map((c) => (
                  <tr key={c.id}>
                    <td>{c.fechaEmision ? textoDia(c.fechaEmision) : '—'}</td>
                    {visibles.map((k) => {
                      switch (k) {
                        case 'tipo': return <td key={k}>{TIPO[c.tipo] ?? c.tipo}</td>;
                        case 'numero': return <td key={k} style={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{c.numero}</td>;
                        case 'tercero': return <td key={k}><div className="truncate" title={c.contraparteNombre}>{c.contraparteNombre || '—'}</div><div className="lote-sub" style={{ fontFamily: 'monospace', fontSize: 12, color: '#718096' }}>{c.contraparteIdentificacion}</div></td>;
                        case 'relacionado': return <td key={k} style={{ fontFamily: 'monospace' }}>{c.documentoRelacionado || '—'}</td>;
                        case 'total': return <td key={k} style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700 }}>{dinero(c.total)}</td>;
                        case 'estado': return <td key={k}><span className="gasto-pastilla" style={{ background: COLOR[c.estado] }}>{ESTADO[c.estado] ?? c.estado}</span></td>;
                        default: return <td key={k} style={{ whiteSpace: 'normal' }}>{c.estado === 'PENDIENTE' ? c.motivo || '—' : c.facturaNumero ? `Factura ${c.facturaNumero}` : '—'}</td>;
                      }
                    })}
                    <td className="col-acciones"><RowActionsMenu actions={acciones(c)} /></td>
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
