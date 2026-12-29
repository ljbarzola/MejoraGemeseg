import '../../pages/contabilidad/contabilidad-ux.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useNavigate } from 'react-router-dom';
import { ArrowDownToLine, Ban, Download, HandCoins, Paperclip, Pencil, Receipt, Trash2, Wallet, XCircle } from 'lucide-react';
import PageHeader from '../common/PageHeader';
import PageTabs, { type PageTab } from '../common/PageTabs';
import ErrorBanner from '../common/ErrorBanner';
import ConfirmDialog from '../common/ConfirmDialog';
import FormModal from '../common/FormModal';
import ClearFiltersButton from '../common/ClearFiltersButton';
import FiltrarOrdenarMovil from '../common/FiltrarOrdenarMovil';
import ColumnPickerMenu from '../common/ColumnPickerMenu';
import ExportTableButton from '../common/ExportTableButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import RowActionsMenu, { type RowAction } from '../common/RowActionsMenu';
import CajaChicaFormModal from './CajaChicaFormModal';
import CajaChicaMovimientoModal from './CajaChicaMovimientoModal';
import CajaChicaReponerModal from './CajaChicaReponerModal';
import CajaChicaIngresoModal from './CajaChicaIngresoModal';
import { Contador, KpiFila, dinero } from '../ventas/dashboard/DashboardBits';
import { useToast } from '../../contexts/ToastContext';
import { useTablaTarjetas } from '../../hooks/useTablaTarjetas';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import {
  anularIngresoCaja, anularMovimientoCaja, cerrarCajaChica, getAdjuntoMovimiento, getCajaChica, quitarAdjuntoMovimiento, subirAdjuntoMovimiento,
  type CajaChicaDetalle as Detalle, type EstadoMovimiento, type IngresoCaja, type MovimientoCaja,
} from '../../services/contabilidad-caja-chica.service';
import { useCatalogosGastos } from '../../utils/gastos';
import { mensajeDe, textoDia, plural } from '../../utils/facturacion';
import { descargarBlob } from '../../utils/archivos';
import '../../pages/contabilidad/gastos.css';
import '../../pages/contabilidad/cajachica.css';

type Vista = 'movimientos' | 'reposiciones' | 'ingresos';
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const ESTADO_MOV_LABEL: Record<EstadoMovimiento, string> = { PENDIENTE: 'Pendiente', REPUESTO: 'Repuesto', ANULADO: 'Anulado' };
export const ESTADO_MOV_COLOR: Record<EstadoMovimiento, string> = { PENDIENTE: '#b7791f', REPUESTO: '#2f855a', ANULADO: '#718096' };
const ORDEN_ESTADO: EstadoMovimiento[] = ['PENDIENTE', 'REPUESTO', 'ANULADO'];
const MEDIO_LABEL: Record<string, string> = { TRANSFERENCIA: 'Transferencia', CHEQUE: 'Cheque', EFECTIVO: 'Efectivo' };

const COLUMNAS: { key: string; label: string }[] = [
  { key: 'descripcion', label: 'Descripción' },
  { key: 'proveedor', label: 'Proveedor' },
  { key: 'comprobante', label: 'Comprobante' },
  { key: 'categoria', label: 'Categoría' },
  { key: 'subtotal', label: 'Subtotal' },
  { key: 'iva', label: 'IVA' },
  { key: 'total', label: 'Total' },
  { key: 'estado', label: 'Estado' },
  { key: 'reposicion', label: 'Reposición' },
  { key: 'adjunto', label: 'Archivo' },
  { key: 'sustento', label: 'Sustento' },
  { key: 'autorizacion', label: 'Autorización' },
];
const POR_DEFECTO = ['descripcion', 'comprobante', 'categoria', 'total', 'estado', 'adjunto'];
const ANCHO: Record<string, number> = {
  descripcion: 210, proveedor: 180, comprobante: 175, categoria: 140, subtotal: 100, iva: 90, total: 100, estado: 100, reposicion: 100, adjunto: 110, sustento: 90, autorizacion: 170,
};
const NUM = new Set(['subtotal', 'iva', 'total']);

/** Una caja chica abierta: sus gastos menores (tabla estándar), el botón de reponer y el historial de reposiciones. */
export default function CajaChicaDetalle({
  cajaId, puedeEscribir, onVolver, onCambio,
}: { cajaId: number; puedeEscribir: boolean; onVolver: () => void; onCambio: () => void }) {
  const cat = useCatalogosGastos();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [caja, setCaja] = useState<Detalle | null>(null);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const [vista, setVista] = useEstadoRecordado<Vista>('vista', 'movimientos');
  const [nuevo, setNuevo] = useState(false);
  const [editando, setEditando] = useState(false);
  const [reponiendo, setReponiendo] = useState(false);
  const [ingresando, setIngresando] = useState(false);
  const [anulandoIng, setAnulandoIng] = useState<IngresoCaja | null>(null);
  const [motivoIng, setMotivoIng] = useState('');
  const [errorIng, setErrorIng] = useState('');
  const [cerrando, setCerrando] = useState(false);
  const [anulando, setAnulando] = useState<MovimientoCaja | null>(null);
  const [motivo, setMotivo] = useState('');
  const [errorAnular, setErrorAnular] = useState('');
  const [quitando, setQuitando] = useState<MovimientoCaja | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const archivoRef = useRef<HTMLInputElement>(null);
  const adjuntandoA = useRef<MovimientoCaja | null>(null);

  const cargar = () => getCajaChica(cajaId).then((d) => { setCaja(d); setError(''); }).catch((e) => setError(mensajeDe(e, 'No se pudo abrir la caja chica. Inténtalo de nuevo.')));
  useEffect(() => { cargar(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [cajaId]);
  const refrescar = (msg?: string) => { if (msg) showToast(msg, 'success'); void cargar(); onCambio(); };

  const movimientos = caja?.movimientos ?? [];
  const etiquetaCat = (k: string) => cat?.categorias[k] ?? k;
  const etiquetaTipo = (k: string | null) => (k ? cat?.tiposComprobante[k] ?? k : '');
  const columnPrefs = useColumnPreferences('contabilidad-caja-chica', POR_DEFECTO);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('contabilidad-caja-chica', ['fecha', ...visibles, 'acciones']);
  const refTarjetasMov = useTablaTarjetas();
  const refTarjetasIng = useTablaTarjetas();
  const refTarjetasRep = useTablaTarjetas();

  const cf = useColumnFilters<MovimientoCaja>(movimientos, [
    { key: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', soloDia: true, getValue: (m) => m.fecha },
    { key: 'descripcion', etiqueta: 'Descripción', tipo: 'texto', getValue: (m) => m.descripcion },
    { key: 'proveedor', etiqueta: 'Proveedor', tipo: 'valores', vacio: 'Sin comprobante', getValues: (m) => m.proveedorNombre || null },
    { key: 'comprobante', etiqueta: 'Comprobante', tipo: 'texto', getValue: (m) => (m.conComprobante ? `${etiquetaTipo(m.tipoComprobante)} ${m.numero ?? ''}` : 'Sin comprobante') },
    { key: 'categoria', etiqueta: 'Categoría', tipo: 'valores', getValues: (m) => ({ valor: m.categoria, etiqueta: etiquetaCat(m.categoria) }) },
    { key: 'subtotal', etiqueta: 'Subtotal', tipo: 'numero', getValue: (m) => m.subtotal15 + m.subtotal0, formato: (n) => dinero(n) },
    { key: 'iva', etiqueta: 'IVA', tipo: 'numero', getValue: (m) => m.iva, formato: (n) => dinero(n) },
    { key: 'total', etiqueta: 'Total', tipo: 'numero', getValue: (m) => m.total, formato: (n) => dinero(n) },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ORDEN_ESTADO, etiquetasConocidas: ESTADO_MOV_LABEL, getValues: (m) => ({ valor: m.estado, etiqueta: ESTADO_MOV_LABEL[m.estado] }) },
    { key: 'reposicion', etiqueta: 'Reposición', tipo: 'valores', vacio: 'Sin reponer', getValues: (m) => (m.reposicionNumero ? { valor: String(m.reposicionNumero), etiqueta: `N.º ${m.reposicionNumero}` } : null) },
    { key: 'adjunto', etiqueta: 'Archivo', tipo: 'valores', getValues: (m) => ({ valor: m.adjuntoNombre ? 'S' : 'N', etiqueta: m.adjuntoNombre ? 'Con archivo' : 'Sin archivo' }) },
    { key: 'sustento', etiqueta: 'Sustento', tipo: 'valores', vacio: '—', getValues: (m) => m.sustento || null },
    { key: 'autorizacion', etiqueta: 'Autorización', tipo: 'texto', getValue: (m) => m.autorizacion },
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };
  const filas = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    if (!q) return cf.filas;
    return cf.filas.filter((m) => sinTildes([m.descripcion, m.proveedorNombre, m.proveedorIdentificacion, m.numero, m.autorizacion].join(' ')).includes(q));
  }, [cf.filas, busqueda]);

  const pendientes = movimientos.filter((m) => m.estado === 'PENDIENTE');
  const totalPend = pendientes.reduce((s, m) => s + m.total, 0);
  const abierta = caja?.estado === 'ABIERTA';

  const valor = (m: MovimientoCaja, k: string): string | number => {
    switch (k) {
      case 'fecha': return textoDia(m.fecha);
      case 'descripcion': return m.descripcion;
      case 'proveedor': return m.proveedorNombre ?? '';
      case 'comprobante': return m.conComprobante ? `${etiquetaTipo(m.tipoComprobante)} ${m.numero ?? ''}`.trim() : 'Sin comprobante';
      case 'categoria': return etiquetaCat(m.categoria);
      case 'subtotal': return m.subtotal15 + m.subtotal0;
      case 'iva': return m.iva;
      case 'total': return m.total;
      case 'estado': return ESTADO_MOV_LABEL[m.estado];
      case 'reposicion': return m.reposicionNumero ? `N.º ${m.reposicionNumero}` : '';
      case 'adjunto': return m.adjuntoNombre ?? '';
      case 'sustento': return m.sustento ?? '';
      case 'autorizacion': return m.autorizacion ?? '';
      default: return '';
    }
  };

  async function bajar(m: MovimientoCaja) {
    setOcupado(true);
    try { descargarBlob(await getAdjuntoMovimiento(m.id), m.adjuntoNombre ?? 'comprobante'); } catch (e) { setError(mensajeDe(e, 'No se pudo descargar el archivo.')); } finally { setOcupado(false); }
  }
  async function subir(m: MovimientoCaja, f: File) {
    setOcupado(true);
    try { await subirAdjuntoMovimiento(m.id, f); refrescar('Archivo adjuntado'); } catch (e) { setError(mensajeDe(e, 'No se pudo adjuntar el archivo. Inténtalo de nuevo.')); } finally { setOcupado(false); }
  }
  async function quitar(m: MovimientoCaja) {
    setOcupado(true);
    try { await quitarAdjuntoMovimiento(m.id); refrescar('Archivo quitado'); } catch (e) { setError(mensajeDe(e, 'No se pudo quitar el archivo. Inténtalo de nuevo.')); } finally { setOcupado(false); }
  }
  async function cerrar() {
    if (!caja) return;
    setOcupado(true);
    try { await cerrarCajaChica(caja.id); refrescar('Caja cerrada'); } catch (e) { setError(mensajeDe(e, 'No se pudo cerrar la caja. Inténtalo de nuevo.')); } finally { setOcupado(false); }
  }

  const acciones = (m: MovimientoCaja): RowAction[] => [
    ...(m.adjuntoNombre ? [{ label: 'Ver comprobante adjunto', icon: <Download size={14} />, onClick: () => void bajar(m) }] : []),
    ...(puedeEscribir && m.estado !== 'ANULADO' ? [{ label: m.adjuntoNombre ? 'Reemplazar archivo' : 'Adjuntar foto o PDF', icon: <Paperclip size={14} />, onClick: () => { adjuntandoA.current = m; archivoRef.current?.click(); } }] : []),
    ...(puedeEscribir && m.adjuntoNombre && m.estado !== 'ANULADO' ? [{ label: 'Quitar archivo', icon: <Trash2 size={14} />, danger: true, onClick: () => setQuitando(m) }] : []),
    ...(m.gastoId ? [{ label: 'Ver en Gastos', icon: <Receipt size={14} />, onClick: () => navigate(`/contabilidad/gastos?gasto=${m.gastoId}`) }] : []),
    ...(puedeEscribir && m.estado === 'PENDIENTE' ? [{ label: 'Anular gasto menor', icon: <Ban size={14} />, danger: true, onClick: () => { setMotivo(''); setErrorAnular(''); setAnulando(m); } }] : []),
  ];

  const masCaja: RowAction[] = puedeEscribir && caja && abierta ? [
    { label: 'Editar caja', icon: <Pencil size={14} />, onClick: () => setEditando(true) },
    { label: 'Cerrar caja', icon: <XCircle size={14} />, danger: true, disabled: pendientes.length > 0, hint: pendientes.length > 0 ? 'Primero repón los gastos pendientes o anúlalos' : undefined, onClick: () => setCerrando(true) },
  ] : [];

  const pestanas: PageTab<Vista>[] = [
    { key: 'movimientos', label: `Gastos menores (${movimientos.length})`, icon: HandCoins, title: 'Lo que se ha pagado con el efectivo de esta caja' },
    { key: 'reposiciones', label: `Reposiciones (${caja?.reposicionesLista.length ?? 0})`, icon: Wallet, title: 'Cada vez que se devolvió el efectivo gastado a la caja' },
    { key: 'ingresos', label: `Ingresos (${caja?.ingresosLista?.filter((i) => i.estado === 'ACTIVO').length ?? 0})`, icon: ArrowDownToLine, title: 'Dinero que entró a la caja fuera de la reposición: devoluciones, aportes, reintegros' },
  ];

  return (
    <div className="page-container contab-pagina">
      <PageHeader
        eyebrow="Contabilidad · Caja chica"
        onVolver={onVolver}
        title={caja?.nombre ?? 'Caja chica'}
        description={caja ? `${caja.emisorNombre ? `Empresa: ${caja.emisorNombre} · ` : ''}Responsable: ${caja.responsableNombre}${caja.responsableCedula ? ` (C.I. ${caja.responsableCedula})` : ''}${abierta ? '' : ' · Caja cerrada'}` : undefined}
        actions={(
          <>
            {puedeEscribir && caja && (<>
            {masCaja.length > 0 && <RowActionsMenu actions={masCaja} boton={{ texto: 'Más acciones', className: 'btn-secondary' }} />}
            {abierta && (
              <button type="button" className="btn-secondary" onClick={() => setIngresando(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <ArrowDownToLine size={16} /> Registrar ingreso
              </button>
            )}
            {abierta && (
              <button type="button" className="btn-secondary" onClick={() => setReponiendo(true)} disabled={pendientes.length === 0}
                title={pendientes.length === 0 ? 'No hay gastos menores pendientes de reponer' : undefined} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Wallet size={16} /> Reponer fondo ({pendientes.length} {pendientes.length === 1 ? 'gasto' : 'gastos'} · {dinero(totalPend)})
              </button>
            )}
            {abierta && (
              <button type="button" className="auth-btn" onClick={() => setNuevo(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <HandCoins size={16} /> Registrar gasto menor
              </button>
            )}
            </>)}
          </>
        )}
      />
      <ErrorBanner mensaje={error} />
      {!caja && !error && <div className="loading-state">Cargando caja chica...</div>}

      {caja && (
        <>
          <div style={{ marginTop: 16 }}>
            <KpiFila>
              <Contador titulo="Fondo" valor={dinero(caja.montoFondo)} color="#2b6cb0" detalle={`Abierta el ${textoDia(caja.fechaApertura)}`} />
              {caja.ingresos > 0 && <Contador titulo="Ingresos" valor={dinero(caja.ingresos)} color="#0e7490" detalle="Entraron fuera de la reposición" />}
              <Contador titulo="Gastado sin reponer" valor={dinero(caja.gastado)} color="#b7791f" detalle={`${caja.pendientes} ${plural(caja.pendientes, 'gasto')} pendientes`} />
              <Contador titulo="Saldo en caja" valor={dinero(caja.saldo)} color={caja.saldo <= caja.montoFondo * 0.2 ? '#c53030' : '#2f855a'} detalle={caja.ingresos > 0 ? 'Fondo + ingresos − gastado' : 'Efectivo que queda'} />
              <Contador titulo="Reposiciones" valor={caja.reposiciones} color="#6b46c1" detalle={caja.ultimaReposicion ? `Última el ${textoDia(caja.ultimaReposicion)}` : 'Aún ninguna'} />
            </KpiFila>
          </div>

          <div style={{ marginTop: 16 }}><PageTabs tabs={pestanas} value={vista} onChange={setVista} label="Vistas de la caja chica" /></div>

          {vista === 'movimientos' && (
            <>
              <div className="filter-bar" style={{ marginTop: 16 }}>
                <div className="filter-bar-fields">
                  <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por descripción, proveedor o número..." aria-label="Buscar gastos menores"
                    style={{ flex: '1 1 200px', minWidth: 160, padding: '8px 12px', borderRadius: 4, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }} />
                </div>
                <div className="filter-bar-actions">
                  <ColumnPickerMenu columns={COLUMNAS} visible={columnPrefs.visible} pinned={columnPrefs.pinned} maxPinned={columnPrefs.maxPinned}
                    fixedLabel="Fecha" onApply={(keys, fijas) => columnPrefs.set(keys, fijas)} />
                  <FiltrarOrdenarMovil cf={cf} resultados={filas.length} />
                  <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
                  <ExportTableButton titulo={`Caja chica ${caja.nombre}`} columns={[{ key: 'fecha', label: 'Fecha' }, ...COLUMNAS]}
                    defaultKeys={['fecha', ...visibles]} rows={filas} getValue={valor} />
                </div>
              </div>
              <ChipsFiltros cf={cf} />

              <div className="admin-section">
                {movimientos.length === 0 ? (
                  <div className="empty-state"><div>{abierta ? 'Aún no hay gastos menores. Registra el primero con «Registrar gasto menor».' : 'Esta caja no tuvo gastos menores.'}</div></div>
                ) : (
                  <div className="tasks-table-wrapper tabla-tarjetas" ref={refTarjetasMov}>
                    <table className="tasks-table resizable-table tabla-compacta" ref={tablaRef} data-fijas={columnPrefs.fijas}>
                      <thead>
                        <tr>
                          <th style={{ width: 105 }}>Fecha <ColumnFilter cf={cf} col="fecha" orden={cf.ordenDe('fecha')} /></th>
                          {visibles.map((k) => (
                            <th key={k} style={{ width: ANCHO[k], textAlign: NUM.has(k) ? 'right' : undefined }}>
                              {COLUMNAS.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                            </th>
                          ))}
                          <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                        </tr>
                      </thead>
                      <tbody>
                        {filas.length === 0 && <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay gastos menores que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />}
                        {filas.map((m) => (
                          <tr key={m.id} style={m.estado === 'ANULADO' ? { opacity: 0.55, textDecoration: 'line-through' } : undefined} title={m.anuladoMotivo ? `Anulado: ${m.anuladoMotivo}` : undefined}>
                            <td>{textoDia(m.fecha)}</td>
                            {visibles.map((k) => {
                              if (NUM.has(k)) {
                                const n = valor(m, k) as number;
                                return <td key={k} style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: k === 'total' ? 700 : undefined }}>{dinero(n)}</td>;
                              }
                              if (k === 'estado') return <td key={k}><span className="gasto-pastilla" style={{ background: ESTADO_MOV_COLOR[m.estado] }}>{ESTADO_MOV_LABEL[m.estado]}</span></td>;
                              if (k === 'comprobante') return <td key={k} style={{ fontFamily: m.conComprobante ? 'monospace' : undefined, whiteSpace: 'nowrap', color: m.conComprobante ? undefined : '#718096' }}>{valor(m, k)}</td>;
                              if (k === 'adjunto') {
                                return (
                                  <td key={k}>
                                    {m.adjuntoNombre ? (
                                      <button type="button" className="btn-secondary icon-btn" title={`Descargar ${m.adjuntoNombre}`} aria-label={`Descargar ${m.adjuntoNombre}`} onClick={() => void bajar(m)} disabled={ocupado}><Download size={14} /></button>
                                    ) : '—'}
                                  </td>
                                );
                              }
                              const v = valor(m, k);
                              return <td key={k}><span className="truncate" title={String(v)}>{v === '' ? '—' : v}</span></td>;
                            })}
                            <td className="col-acciones">{acciones(m).length > 0 && <RowActionsMenu actions={acciones(m)} />}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}

          {vista === 'ingresos' && (
            <div className="admin-section" style={{ marginTop: 16 }}>
              {(caja.ingresosLista ?? []).length === 0 ? (
                <div className="empty-state"><div>{abierta ? 'Aún no hay ingresos. Usa «Registrar ingreso» cuando entre dinero a la caja fuera de la reposición.' : 'Esta caja no tuvo ingresos.'}</div></div>
              ) : (
                <div className="tasks-table-wrapper tabla-tarjetas" data-tablas-vivas="off" ref={refTarjetasIng}>
                  <table className="tasks-table">
                    <thead>
                      <tr>
                        <th style={{ width: 105 }}>Fecha</th><th>De dónde viene</th><th style={{ width: 110 }}>Estado</th><th style={{ textAlign: 'right', width: 120 }}>Monto</th>
                        <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {caja.ingresosLista.map((i) => (
                        <tr key={i.id} style={i.estado === 'ANULADO' ? { opacity: 0.55, textDecoration: 'line-through' } : undefined} title={i.anuladoMotivo ? `Anulado: ${i.anuladoMotivo}` : undefined}>
                          <td>{textoDia(i.fecha)}</td>
                          <td><span className="truncate" title={i.concepto}>{i.concepto}</span></td>
                          <td><span className="gasto-pastilla" style={{ background: i.estado === 'ACTIVO' ? '#2f855a' : '#718096' }}>{i.estado === 'ACTIVO' ? 'Registrado' : 'Anulado'}</span></td>
                          <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700 }}>{dinero(i.monto)}</td>
                          <td className="col-acciones">
                            {puedeEscribir && abierta && i.estado === 'ACTIVO' && (
                              <RowActionsMenu actions={[{ label: 'Anular ingreso', icon: <Ban size={14} />, danger: true, onClick: () => { setMotivoIng(''); setErrorIng(''); setAnulandoIng(i); } }]} />
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {vista === 'reposiciones' && (
            <div className="admin-section" style={{ marginTop: 16 }}>
              {caja.reposicionesLista.length === 0 ? (
                <div className="empty-state"><div>Todavía no se ha repuesto el fondo. Cuando juntes gastos menores, usa «Reponer fondo».</div></div>
              ) : (
                <div className="tasks-table-wrapper tabla-tarjetas" data-tablas-vivas="off" ref={refTarjetasRep}>
                  <table className="tasks-table">
                    <thead>
                      <tr>
                        <th style={{ width: 70 }}>N.º</th><th style={{ width: 105 }}>Fecha</th><th>Cómo</th><th>Referencia</th>
                        <th style={{ textAlign: 'right' }}>Gastos menores</th><th style={{ textAlign: 'right' }}>Gastos creados</th>
                        <th style={{ textAlign: 'right' }}>Con comprobante</th><th style={{ textAlign: 'right' }}>Sin comprobante</th><th style={{ textAlign: 'right' }}>Total</th>
                        <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {caja.reposicionesLista.map((r) => (
                        <tr key={r.id}>
                          <td>{r.numero}</td><td>{textoDia(r.fecha)}</td><td>{MEDIO_LABEL[r.medio] ?? r.medio}</td>
                          <td><span className="truncate" title={r.referencia}>{r.referencia || '—'}</span></td>
                          <td style={{ textAlign: 'right' }}>{r.movimientos}</td><td style={{ textAlign: 'right' }}>{r.gastosCreados}</td>
                          <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{dinero(r.totalConComprobante)}</td>
                          <td style={{ textAlign: 'right', fontFamily: 'monospace' }}>{dinero(r.totalSinComprobante)}</td>
                          <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700 }}>{dinero(r.total)}</td>
                          <td className="col-acciones">
                            <RowActionsMenu actions={[
                              { label: 'Ver gastos creados', icon: <Receipt size={14} />, onClick: () => navigate('/contabilidad/gastos') },
                            ]} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <input ref={archivoRef} type="file" hidden accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        const m = adjuntandoA.current;
        if (!f || !m) return;
        if (f.size > 5 * 1024 * 1024) { setError('El archivo pesa más de 5 MB.'); return; }
        void subir(m, f);
      }} />

      {nuevo && caja && (
        <CajaChicaMovimientoModal caja={caja} onClose={() => setNuevo(false)} onGuardado={(_m, aviso) => { setNuevo(false); if (aviso) setError(aviso); refrescar(aviso ? undefined : 'Gasto menor registrado'); }} />
      )}
      {editando && caja && <CajaChicaFormModal caja={caja} onClose={() => setEditando(false)} onGuardado={() => { setEditando(false); refrescar('Caja actualizada'); }} />}
      {reponiendo && caja && (
        <CajaChicaReponerModal caja={caja} onClose={() => setReponiendo(false)}
          onHecho={(r) => { setReponiendo(false); refrescar(`Fondo repuesto: ${r.gastosCreados} ${r.gastosCreados === 1 ? 'gasto creado' : 'gastos creados'} en Gastos`); }} />
      )}
      {ingresando && caja && (
        <CajaChicaIngresoModal caja={caja} onClose={() => setIngresando(false)} onHecho={() => { setIngresando(false); setVista('ingresos'); refrescar('Ingreso registrado'); }} />
      )}
      {anulandoIng && (
        <FormModal avisarAlDescartar
          title="Anular ingreso"
          descripcion={`«${anulandoIng.concepto}» (${dinero(anulandoIng.monto)}) dejará de sumar al saldo de la caja. El registro se conserva.`}
          onClose={() => setAnulandoIng(null)}
          onSubmit={() => {
            setErrorIng('');
            anularIngresoCaja(anulandoIng.id, motivoIng.trim()).then(() => { setAnulandoIng(null); refrescar('Ingreso anulado'); })
              .catch((e) => setErrorIng(mensajeDe(e, 'No se pudo anular el ingreso. Inténtalo de nuevo.')));
          }}
          submitLabel="Anular ingreso" error={errorIng} tamano="sm"
          faltan={motivoIng.trim().length < 3 ? [{ id: 'cc-anular-ing-motivo', etiqueta: 'Motivo' }] : []}
        >
          <div className="form-group">
            <label htmlFor="cc-anular-ing-motivo">Motivo *</label>
            <textarea id="cc-anular-ing-motivo" className="form-textarea" rows={3} value={motivoIng} onChange={(e) => setMotivoIng(e.target.value)} maxLength={300} placeholder="Ej: Se registró dos veces" />
          </div>
        </FormModal>
      )}
      {anulando && (
        <FormModal avisarAlDescartar
          title="Anular gasto menor"
          descripcion={`«${anulando.descripcion || anulando.proveedorNombre}» (${dinero(anulando.total)}) dejará de descontar de la caja. El registro se conserva.`}
          onClose={() => setAnulando(null)}
          onSubmit={() => {
            setErrorAnular('');
            anularMovimientoCaja(anulando.id, motivo.trim()).then(() => { setAnulando(null); refrescar('Gasto menor anulado'); })
              .catch((e) => setErrorAnular(mensajeDe(e, 'No se pudo anular el gasto menor. Inténtalo de nuevo.')));
          }}
          submitLabel="Anular gasto menor" error={errorAnular} tamano="sm"
          faltan={motivo.trim().length < 3 ? [{ id: 'cc-anular-motivo', etiqueta: 'Motivo' }] : []}
        >
          <div className="form-group">
            <label htmlFor="cc-anular-motivo">Motivo *</label>
            <textarea id="cc-anular-motivo" className="form-textarea" rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} placeholder="Ej: Registrado dos veces por error" />
          </div>
        </FormModal>
      )}
      {quitando && (
        <ConfirmDialog title="Quitar archivo" message={`Se borrará el archivo «${quitando.adjuntoNombre}» de este gasto menor.`} confirmLabel="Quitar archivo" danger
          onConfirm={() => { const m = quitando; setQuitando(null); void quitar(m); }} onCancel={() => setQuitando(null)} />
      )}
      {cerrando && caja && (
        <ConfirmDialog title="Cerrar caja chica" message={`«${caja.nombre}» dejará de aceptar gastos menores. Sus datos y reposiciones se conservan.`} confirmLabel="Cerrar caja" danger
          onConfirm={() => { setCerrando(false); void cerrar(); }} onCancel={() => setCerrando(false)} />
      )}
    </div>
  );
}
