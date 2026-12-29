import './contabilidad-ux.css';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { filtroDeValores } from '../../utils/columnFilters';
import { useSearchParams } from 'react-router-dom';
import { BarChart3, Ban, Pencil, DownloadCloud, Eye, FileCheck2, FileCode2, Hourglass, Inbox, ReceiptText, Wallet, X } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import PageTabs, { type PageTab } from '../../components/common/PageTabs';
import ErrorBanner from '../../components/common/ErrorBanner';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import FiltrarOrdenarMovil from '../../components/common/FiltrarOrdenarMovil';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import ExportTableButton from '../../components/common/ExportTableButton';
import FiltroFecha from '../../components/common/FiltroFecha';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import RowActionsMenu, { type RowAction } from '../../components/common/RowActionsMenu';
import GastoFormModal from '../../components/contabilidad/GastoFormModal';
import GastoDetalleModal from '../../components/contabilidad/GastoDetalleModal';
import ImportarXmlModal from '../../components/contabilidad/ImportarXmlModal';
import CargaLoteModal from '../../components/contabilidad/CargaLoteModal';
import ComprobantesRecibidosTab from '../../components/contabilidad/ComprobantesRecibidosTab';
import ProveedorFormModal from '../../components/contabilidad/ProveedorFormModal';
import RegistrarPagoGastoModal from '../../components/contabilidad/RegistrarPagoGastoModal';
import CuentasPorPagarTab from '../../components/contabilidad/CuentasPorPagarTab';
import ReporteGastosTab from '../../components/contabilidad/ReporteGastosTab';
import RetencionesEmitidasTab from '../../components/contabilidad/RetencionesEmitidasTab';
import FiltroEmpresas from '../../components/contabilidad/FiltroEmpresas';
import { empresaCorta, useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { Contador, KpiFila, dinero } from '../../components/ventas/dashboard/DashboardBits';
import { usePermissions } from '../../hooks/usePermissions';
import { useToast } from '../../contexts/ToastContext';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useTablaTarjetas } from '../../hooks/useTablaTarjetas';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { getGastos, getProveedores, type EstadoPagoGasto, type Gasto, type Proveedor, type VistaPreviaXml } from '../../services/contabilidad-gastos.service';
import { rangoDeAtajo, type FiltroFechaValor } from '../../utils/rangoFechas';
import { ESTADO_PAGO_COLOR, ESTADO_PAGO_LABEL, FORMA_PAGO_LABEL, situacionVencimiento, useCatalogosGastos } from '../../utils/gastos';
import { mensajeDe, textoDia } from '../../utils/facturacion';
import './gastos.css';

type Pestana = 'gastos' | 'por-pagar' | 'por-revisar' | 'retenciones' | 'reporte';
const PESTANAS: PageTab<Pestana>[] = [
  { key: 'gastos', label: 'Gastos', icon: ReceiptText, title: 'Facturas y comprobantes de lo que la empresa compra o paga' },
  { key: 'por-pagar', label: 'Por pagar', icon: Hourglass, title: 'Lo que se debe a cada proveedor: vencido y por vencer' },
  { key: 'por-revisar', label: 'Por revisar', icon: Inbox, title: 'Retenciones de clientes y notas de crédito de proveedores que llegaron al cargar comprobantes del SRI' },
  { key: 'retenciones', label: 'Retenciones', icon: FileCheck2, title: 'Retenciones que la empresa emite a sus proveedores al pagarles' },
  { key: 'reporte', label: 'Reporte', icon: BarChart3, title: 'Gastos por mes, categoría y proveedor, y el resultado de gestión del mes' },
];

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const COLUMNAS: { key: string; label: string }[] = [
  { key: 'empresa', label: 'Empresa' },
  { key: 'proveedor', label: 'Proveedor' },
  { key: 'numero', label: 'Número' },
  { key: 'tipo', label: 'Comprobante' },
  { key: 'categoria', label: 'Categoría' },
  { key: 'cuenta', label: 'Cuenta contable' },
  { key: 'centro', label: 'Centro de costo' },
  { key: 'subtotal', label: 'Subtotal' },
  { key: 'iva', label: 'IVA' },
  { key: 'total', label: 'Total' },
  { key: 'forma', label: 'Forma de pago' },
  { key: 'vence', label: 'Vence' },
  { key: 'saldo', label: 'Saldo' },
  { key: 'estado', label: 'Estado' },
  { key: 'sustento', label: 'Sustento' },
  { key: 'autorizacion', label: 'Autorización' },
  { key: 'descripcion', label: 'Descripción' },
  { key: 'origen', label: 'Registrado' },
  { key: 'adjunto', label: 'Archivo' },
];
const POR_DEFECTO = ['empresa', 'proveedor', 'numero', 'categoria', 'total', 'vence', 'saldo', 'estado'];
const ANCHO: Record<string, number> = {
  empresa: 100, proveedor: 170, numero: 172, tipo: 130, categoria: 150, cuenta: 220, centro: 120, subtotal: 100, iva: 90, total: 100, forma: 100, vence: 100, saldo: 100,
  estado: 100, sustento: 90, autorizacion: 170, descripcion: 200, origen: 100, adjunto: 90,
};
const NUM = new Set(['subtotal', 'iva', 'total', 'saldo']);
const ORDEN_ESTADO: EstadoPagoGasto[] = ['VENCIDO', 'PENDIENTE', 'PARCIAL', 'PAGADO', 'ANULADO'];

/**
 * Gastos (Contabilidad, Lote 1 del reemplazo de Isyplus): registrar facturas y comprobantes de compras (a mano o desde el
 * XML del SRI), lo que se debe a proveedores con sus pagos y el reporte por mes, categoría y proveedor.
 */
export default function GastosPage() {
  const { canWrite } = usePermissions();
  const puedeEscribir = canWrite('CONTABILIDAD');
  const { showToast } = useToast();
  const cat = useCatalogosGastos();
  // Filtro «Empresas» (arriba a la derecha): viaja solo en la consulta; aquí solo se vuelve a cargar cuando cambia.
  const { clave: claveEmpresas, variasMarcadas } = useEmpresasContab();
  const [params, setParams] = useSearchParams();
  const p = params.get('pestana');
  const pestana: Pestana = p === 'por-pagar' || p === 'reporte' || p === 'retenciones' || p === 'por-revisar' ? p : 'gastos';
  const gastoParam = Number(params.get('gasto')) || undefined;
  const proveedorFiltro = Number(params.get('proveedor')) || undefined;
  const irA = useCallback((t: Pestana) => setParams(t === 'gastos' ? {} : { pestana: t }, { replace: true }), [setParams]);

  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const [periodo, setPeriodo] = useEstadoRecordado<FiltroFechaValor>('periodo', { atajo: '90', ...rangoDeAtajo('90') });
  const [nuevo, setNuevo] = useState(false);
  const [importando, setImportando] = useState(false);
  const [lote, setLote] = useState<{ origen: 'sri' | 'xml'; archivos?: File[] } | null>(null);
  const [xml, setXml] = useState<{ vista: VistaPreviaXml; archivo: File; proveedorId?: number } | null>(null);
  const [creandoProvXml, setCreandoProvXml] = useState<{ vista: VistaPreviaXml; archivo: File } | null>(null);
  const [viendo, setViendo] = useState<number | null>(null);
  const [abrirAnular, setAbrirAnular] = useState<'anular' | 'editar' | false>(false);
  const [pagando, setPagando] = useState<Gasto | null>(null);
  const [recarga, setRecarga] = useState(0);

  // El ATS (y otros enlaces) llegan con ?gasto=<id>: se abre ese gasto y se quita el dato de la dirección para que cerrarlo no lo reabra.
  useEffect(() => {
    if (!gastoParam) return;
    setViendo(gastoParam);
    setParams((prev) => { const n = new URLSearchParams(prev); n.delete('gasto'); return n; }, { replace: true });
  }, [gastoParam, setParams]);

  const cargar = useCallback(() => {
    setLoading(true);
    getGastos({ desde: proveedorFiltro ? undefined : periodo.desde || undefined, hasta: proveedorFiltro ? undefined : periodo.hasta || undefined, proveedorId: proveedorFiltro })
      .then((d) => { setGastos(d); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudieron cargar los gastos. Inténtalo de nuevo.')))
      .finally(() => setLoading(false));
  }, [periodo.desde, periodo.hasta, proveedorFiltro, claveEmpresas]);
  useEffect(() => { if (pestana === 'gastos') cargar(); }, [cargar, pestana, recarga]);
  useEffect(() => { if (proveedorFiltro) getProveedores().then(setProveedores).catch(() => undefined); }, [proveedorFiltro]);
  const refrescar = (msg?: string) => { if (msg) showToast(msg, msg.includes('no se pudo') ? 'error' : 'success'); setRecarga((n) => n + 1); };

  const etiquetaCat = (k: string) => cat?.categorias[k] ?? k;
  const etiquetaTipo = (k: string) => cat?.tiposComprobante[k] ?? k;
  const columnPrefs = useColumnPreferences('contabilidad-gastos', POR_DEFECTO);
  // La columna «Empresa» solo aparece cuando hay más de una empresa marcada en el filtro.
  const columnasDisponibles = useMemo(() => COLUMNAS.filter((c) => c.key !== 'empresa' || variasMarcadas), [variasMarcadas]);
  const visibles = columnPrefs.visible.filter((k) => columnasDisponibles.some((c) => c.key === k));
  const refTarjetas = useTablaTarjetas();
  const tablaRef = useResizableColumns('contabilidad-gastos', ['fecha', ...visibles, 'acciones']);

  const cf = useColumnFilters<Gasto>(gastos, [
    { key: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', soloDia: true, getValue: (g) => g.fechaEmision },
    { key: 'empresa', etiqueta: 'Empresa', tipo: 'valores', getValues: (g) => g.emisorNombre || null, vacio: 'Sin empresa' },
    { key: 'proveedor', etiqueta: 'Proveedor', tipo: 'valores', getValues: (g) => g.proveedorNombre },
    { key: 'numero', etiqueta: 'Número', tipo: 'texto', getValue: (g) => g.numero },
    { key: 'tipo', etiqueta: 'Comprobante', tipo: 'valores', getValues: (g) => ({ valor: g.tipoComprobante, etiqueta: etiquetaTipo(g.tipoComprobante) }) },
    { key: 'categoria', etiqueta: 'Categoría', tipo: 'valores', getValues: (g) => ({ valor: g.categoria, etiqueta: etiquetaCat(g.categoria) }) },
    { key: 'cuenta', etiqueta: 'Cuenta contable', tipo: 'valores', vacio: 'Sin cuenta asignada', getValues: (g) => (g.cuentaCodigo ? `${g.cuentaCodigo} ${g.cuentaNombre ?? ''}`.trim() : null) },
    { key: 'centro', etiqueta: 'Centro de costo', tipo: 'valores', vacio: 'Sin centro', getValues: (g) => g.centroCosto || null },
    { key: 'subtotal', etiqueta: 'Subtotal', tipo: 'numero', getValue: (g) => g.subtotal, formato: (n) => dinero(n) },
    { key: 'iva', etiqueta: 'IVA', tipo: 'numero', getValue: (g) => g.iva, formato: (n) => dinero(n) },
    { key: 'total', etiqueta: 'Total', tipo: 'numero', getValue: (g) => g.total, formato: (n) => dinero(n) },
    { key: 'forma', etiqueta: 'Forma de pago', tipo: 'valores', getValues: (g) => ({ valor: g.formaPago, etiqueta: FORMA_PAGO_LABEL[g.formaPago] }) },
    { key: 'vence', etiqueta: 'Vence', tipo: 'fecha', soloDia: true, getValue: (g) => g.fechaVencimiento },
    { key: 'saldo', etiqueta: 'Saldo', tipo: 'numero', getValue: (g) => g.saldo, formato: (n) => dinero(n) },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ORDEN_ESTADO, etiquetasConocidas: ESTADO_PAGO_LABEL, getValues: (g) => ({ valor: g.estadoPago, etiqueta: ESTADO_PAGO_LABEL[g.estadoPago] }) },
    { key: 'sustento', etiqueta: 'Sustento', tipo: 'valores', getValues: (g) => g.sustento },
    { key: 'autorizacion', etiqueta: 'Autorización', tipo: 'texto', getValue: (g) => g.autorizacion },
    { key: 'descripcion', etiqueta: 'Descripción', tipo: 'texto', getValue: (g) => g.descripcion },
    { key: 'origen', etiqueta: 'Registrado', tipo: 'valores', getValues: (g) => ({ valor: g.origen, etiqueta: g.origen === 'XML' ? 'Desde XML' : 'A mano' }) },
    { key: 'adjunto', etiqueta: 'Archivo', tipo: 'valores', getValues: (g) => ({ valor: g.adjuntoNombre ? 'S' : 'N', etiqueta: g.adjuntoNombre ? 'Con archivo' : 'Sin archivo' }) },
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };
  // Desde la cifra «Gastos» del Dashboard o desde un rubro del reporte: ?desde=&hasta=&categoria= (una vez).
  const { fijarVarios, limpiar } = cf;
  useEffect(() => {
    const d = params.get('desde');
    const h = params.get('hasta');
    if (!d || !h) return;
    const categoria = params.get('categoria');
    setPeriodo({ atajo: 'personalizado', desde: d, hasta: h });
    limpiar();
    if (categoria) fijarVarios({ categoria: filtroDeValores([categoria]) });
    setBusqueda('');
    setParams({}, { replace: true });
  }, [params, setParams, fijarVarios, limpiar, setPeriodo, setBusqueda]);
  const filas = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    if (!q) return cf.filas;
    return cf.filas.filter((g) => sinTildes([g.proveedorNombre, g.proveedorIdentificacion, g.numero, g.descripcion, g.autorizacion].join(' ')).includes(q));
  }, [cf.filas, busqueda]);

  const resumen = useMemo(() => {
    const vig = filas.filter((g) => g.estado !== 'ANULADO');
    return {
      n: vig.length,
      total: vig.reduce((s, g) => s + g.total, 0),
      subtotal: vig.reduce((s, g) => s + g.subtotal, 0),
      iva: vig.reduce((s, g) => s + g.iva, 0),
      saldo: vig.reduce((s, g) => s + g.saldo, 0),
      vencido: vig.filter((g) => g.estadoPago === 'VENCIDO').reduce((s, g) => s + g.saldo, 0),
    };
  }, [filas]);

  const valor = (g: Gasto, k: string): string | number => {
    switch (k) {
      case 'fecha': return textoDia(g.fechaEmision);
      case 'empresa': return empresaCorta(g.emisorNombre);
      case 'proveedor': return g.proveedorNombre;
      case 'ruc': return g.proveedorIdentificacion;
      case 'numero': return g.numero;
      case 'tipo': return etiquetaTipo(g.tipoComprobante);
      case 'categoria': return etiquetaCat(g.categoria);
      case 'cuenta': return g.cuentaCodigo ? `${g.cuentaCodigo} ${g.cuentaNombre ?? ''}`.trim() : '';
      case 'centro': return g.centroCosto;
      case 'subtotal': return g.subtotal;
      case 'iva': return g.iva;
      case 'total': return g.total;
      case 'forma': return FORMA_PAGO_LABEL[g.formaPago];
      case 'vence': return textoDia(g.fechaVencimiento);
      case 'saldo': return g.saldo;
      case 'estado': return ESTADO_PAGO_LABEL[g.estadoPago];
      case 'sustento': return g.sustento;
      case 'autorizacion': return g.autorizacion;
      case 'descripcion': return g.descripcion;
      case 'origen': return g.origen === 'XML' ? 'Desde XML' : 'A mano';
      case 'adjunto': return g.adjuntoNombre ?? '';
      default: return '';
    }
  };

  const acciones = (g: Gasto): RowAction[] => [
    { label: 'Ver detalle', icon: <Eye size={14} />, onClick: () => { setAbrirAnular(false); setViendo(g.id); } },
    ...(puedeEscribir && g.estado === 'REGISTRADO' ? [{ label: 'Editar', icon: <Pencil size={14} />, onClick: () => { setAbrirAnular('editar'); setViendo(g.id); } }] : []),
    ...(puedeEscribir && g.estado !== 'ANULADO' && g.saldo > 0 ? [{ label: 'Registrar pago', icon: <Wallet size={14} />, onClick: () => setPagando(g) }] : []),
    ...(puedeEscribir && g.estado === 'REGISTRADO' ? [{ label: 'Anular', icon: <Ban size={14} />, danger: true, onClick: () => { setAbrirAnular('anular'); setViendo(g.id); } }] : []),
  ];

  const nombreProveedorFiltro = proveedores.find((x) => x.id === proveedorFiltro)?.razonSocial;

  return (
    <div className="page-container contab-pagina">
      <PageHeader
        eyebrow="Contabilidad"
        title="Gastos"
        description="Las facturas de lo que compras y pagas, lo que debes a cada proveedor y en qué se va el dinero."
        actions={(
          <>
            <FiltroEmpresas />
            {puedeEscribir && (<>
            <button className="btn-secondary" onClick={() => setLote({ origen: 'sri' })} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              title="Trae de una vez las facturas de tus proveedores y las retenciones de tus clientes desde el archivo del SRI">
              <DownloadCloud size={16} /> Cargar del SRI
            </button>
            <button className="btn-secondary" onClick={() => setImportando(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <FileCode2 size={16} /> Importar XML
            </button>
            <button className="auth-btn" onClick={() => setNuevo(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <ReceiptText size={16} /> Registrar gasto
            </button>
            </>)}
          </>
        )}
      />

      <PageTabs tabs={PESTANAS} value={pestana} onChange={irA} label="Secciones de Gastos" />
      <ErrorBanner mensaje={error} />

      {pestana === 'gastos' && (
        <>
          <div style={{ marginTop: 16 }}>
            <KpiFila>
              <Contador titulo="Gastado" valor={dinero(resumen.total)} color="#6b46c1" detalle={`${resumen.n} comprobantes, con IVA · sin descontar notas de crédito de proveedores`} />
              <Contador titulo="Subtotal (sin IVA)" valor={dinero(resumen.subtotal)} color="#2b6cb0" detalle={`IVA pagado ${dinero(resumen.iva)}`} />
              <Contador titulo="Por pagar" valor={dinero(resumen.saldo)} color="#b7791f" detalle="Saldo de lo que se ve" />
              <Contador titulo="Vencido" valor={dinero(resumen.vencido)} color="#c53030" detalle="Ya pasó la fecha de pago" />
            </KpiFila>
          </div>

          <div className="filter-bar gasto-filtros" style={{ marginTop: 16 }}>
            <div className="filter-bar-fields">
              <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por proveedor, RUC, número o descripción..." className="filtro-buscar" />
              {proveedorFiltro ? (
                <button type="button" className="btn-secondary" onClick={() => setParams({}, { replace: true })} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                  title="Volver a ver los gastos de todos los proveedores">
                  Solo {nombreProveedorFiltro ?? 'un proveedor'} (todas las fechas) <X size={14} />
                </button>
              ) : (
                <FiltroFecha propio label="Fecha de emisión" valor={periodo} onChange={setPeriodo} title="Fecha que trae el comprobante" />
              )}
            </div>
            <div className="filter-bar-actions">
              <ColumnPickerMenu columns={columnasDisponibles} visible={columnPrefs.visible} pinned={columnPrefs.pinned} maxPinned={columnPrefs.maxPinned}
                fixedLabel="Fecha" onApply={(keys, fijas) => columnPrefs.set(keys, fijas)} />
              <FiltrarOrdenarMovil cf={cf} resultados={filas.length} />
              <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
              <ExportTableButton titulo="Gastos" columns={[{ key: 'fecha', label: 'Fecha' }, { key: 'ruc', label: 'RUC o cédula' }, ...columnasDisponibles]}
                defaultKeys={['fecha', ...visibles]} rows={filas} getValue={valor} />
            </div>
          </div>
          <ChipsFiltros cf={cf} />

          <div className="admin-section">
            {loading && gastos.length === 0 ? (
              <div className="loading-state">Cargando gastos...</div>
            ) : gastos.length === 0 ? (
              <div className="empty-state"><div>No hay gastos en estas fechas. Regístralos con «Registrar gasto» o «Importar XML».</div></div>
            ) : (
              <div className="tasks-table-wrapper tabla-tarjetas" ref={refTarjetas}>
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
                    {filas.length === 0 && <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay gastos que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />}
                    {filas.map((g) => (
                      <tr key={g.id} onClick={() => setViendo(g.id)} style={{ cursor: 'pointer', ...(g.estado === 'ANULADO' ? { opacity: 0.55, textDecoration: 'line-through' } : {}) }}>
                        <td>{textoDia(g.fechaEmision)}</td>
                        {visibles.map((k) => {
                          if (NUM.has(k)) {
                            const n = valor(g, k) as number;
                            const color = k === 'saldo' && n > 0 ? (g.estadoPago === 'VENCIDO' ? '#c53030' : '#b7791f') : undefined;
                            return <td key={k} style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: k === 'total' || (k === 'saldo' && n > 0) ? 700 : undefined, color }}>{k === 'saldo' && n === 0 ? '—' : dinero(n)}</td>;
                          }
                          switch (k) {
                            case 'proveedor': return (
                              <td key={k}>
                                <button type="button" className="gasto-inline-btn" style={{ fontSize: 13, textDecoration: 'none', color: '#2b6cb0', fontWeight: 600, textAlign: 'left', display: 'block', maxWidth: '100%' }} onClick={() => setViendo(g.id)}>
                                  <span className="truncate" title={g.proveedorNombre}>{g.proveedorNombre}</span>
                                </button>
                              </td>
                            );
                            case 'numero': return <td key={k} style={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{g.numero}</td>;
                            case 'estado': return <td key={k}><span className="gasto-pastilla" style={{ background: ESTADO_PAGO_COLOR[g.estadoPago] }}>{ESTADO_PAGO_LABEL[g.estadoPago]}</span></td>;
                            case 'vence': return (
                              <td key={k} title={situacionVencimiento(g.diasParaVencer)} style={g.estadoPago === 'VENCIDO' ? { color: '#c53030', fontWeight: 600 } : undefined}>
                                {g.fechaVencimiento ? textoDia(g.fechaVencimiento) : '—'}
                              </td>
                            );
                            case 'autorizacion': return <td key={k} style={{ fontFamily: 'monospace', fontSize: 12 }}><span className="truncate" title={g.autorizacion}>{g.autorizacion || '—'}</span></td>;
                            default: {
                              const v = valor(g, k);
                              return <td key={k}><span className="truncate" title={String(v)}>{v === '' ? '—' : v}</span></td>;
                            }
                          }
                        })}
                        <td className="col-acciones" onClick={(e) => e.stopPropagation()}><RowActionsMenu actions={acciones(g)} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {pestana === 'por-pagar' && <CuentasPorPagarTab puedeEscribir={puedeEscribir} recarga={recarga} onVer={setViendo} onPagar={setPagando} />}
      {pestana === 'por-revisar' && <ComprobantesRecibidosTab puedeEscribir={puedeEscribir} recarga={recarga} onCambio={(msg) => refrescar(msg)} />}
      {pestana === 'retenciones' && <RetencionesEmitidasTab puedeEscribir={puedeEscribir} recarga={recarga} onCambio={(msg) => refrescar(msg)} onVerGasto={setViendo} abrirRetencion={Number(params.get('retencion')) || undefined} />}
      {pestana === 'reporte' && <ReporteGastosTab recarga={recarga} />}

      {nuevo && (
        <GastoFormModal proveedorIdInicial={proveedorFiltro} onClose={() => setNuevo(false)}
          onGuardado={(_g, _n, aviso) => { setNuevo(false); refrescar(aviso ?? 'Gasto registrado'); }} />
      )}
      {lote && (
        <CargaLoteModal inicial={lote.origen} archivosIniciales={lote.archivos} onClose={() => setLote(null)}
          onTerminado={(msg) => { setLote(null); refrescar(msg); }} />
      )}
      {importando && (
        <ImportarXmlModal onVarios={() => { setImportando(false); setLote({ origen: 'xml' }); }} onClose={() => setImportando(false)} onListo={(vista, archivo) => {
          setImportando(false);
          if (vista.proveedorExistente) setXml({ vista, archivo });
          else setCreandoProvXml({ vista, archivo });
        }} />
      )}
      {creandoProvXml && (
        <ProveedorFormModal
          inicial={{
            tipoIdentificacion: 'RUC', identificacion: creandoProvXml.vista.proveedor.identificacion, razonSocial: creandoProvXml.vista.proveedor.razonSocial,
            nombreComercial: creandoProvXml.vista.proveedor.nombreComercial, direccion: creandoProvXml.vista.proveedor.direccion,
          }}
          onClose={() => setCreandoProvXml(null)}
          onGuardado={(prov) => {
            const { vista, archivo } = creandoProvXml;
            setCreandoProvXml(null);
            showToast('Proveedor creado', 'success');
            setXml({ vista: { ...vista, proveedorExistente: { id: prov.id, razonSocial: prov.razonSocial } }, archivo });
          }}
        />
      )}
      {xml && (
        <GastoFormModal xml={xml.vista} archivoXml={xml.archivo} onClose={() => setXml(null)}
          onGuardado={(_g, _n, aviso) => { setXml(null); refrescar(aviso ?? 'Gasto importado del XML'); }} />
      )}
      {viendo !== null && (
        <GastoDetalleModal gastoId={viendo} puedeEscribir={puedeEscribir} abrir={abrirAnular || undefined} onClose={() => { setViendo(null); setAbrirAnular(false); }} onCambio={(msg) => refrescar(msg)} />
      )}
      {pagando && (
        <RegistrarPagoGastoModal gasto={pagando} onClose={() => setPagando(null)} onHecho={() => { setPagando(null); refrescar('Pago registrado'); }} />
      )}
    </div>
  );
}
