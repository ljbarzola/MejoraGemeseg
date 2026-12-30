import './contabilidad-ux.css';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useSearchParams } from 'react-router-dom';
import { Ban, CalendarCheck, Download, Eye, FilePlus2, ListChecks, Receipt, FileText, Landmark, Truck, Send, Trash2, Wallet } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import PageTabs, { type PageTab } from '../../components/common/PageTabs';
import ErrorBanner from '../../components/common/ErrorBanner';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import FiltrarOrdenarMovil from '../../components/common/FiltrarOrdenarMovil';
import ContratosMesTab from '../../components/contabilidad/ContratosMesTab';
import OportunidadFacturarModal from '../../components/contabilidad/OportunidadFacturarModal';
import ViajesFacturarTab from '../../components/contabilidad/ViajesFacturarTab';
import PorCobrarEntidadesTab from '../../components/contabilidad/PorCobrarEntidadesTab';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import ExportTableButton from '../../components/common/ExportTableButton';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import RowActionsMenu, { type RowAction } from '../../components/common/RowActionsMenu';
import AccionesLoteFacturas from '../../components/contabilidad/AccionesLoteFacturas';
import { getSugerenciasOrdenCP } from '../../services/contabilidad.service';
import type { ItemCobro } from '../../services/contratacion-publica.service';
import FacturaFormModal from '../../components/contabilidad/FacturaFormModal';
import FacturarMesModal from '../../components/contabilidad/FacturarMesModal';
import FacturaDetalleModal from '../../components/contabilidad/FacturaDetalleModal';
import RegistrarCobroModal from '../../components/contabilidad/RegistrarCobroModal';
import FiltroEmpresas from '../../components/contabilidad/FiltroEmpresas';
import { empresaCorta, useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { dinero } from '../../components/ventas/dashboard/DashboardBits';
import { diaEcuador, rangoDeAtajo } from '../../utils/rangoFechas';
import { usePermissions } from '../../hooks/usePermissions';
import { useToast } from '../../contexts/ToastContext';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useTablaTarjetas } from '../../hooks/useTablaTarjetas';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { filtroDeFecha, filtroDeValores } from '../../utils/columnFilters';
import {
  crearFacturaDesdeOportunidad, eliminarFactura, getFacturaPdf, getFacturas, getPorFacturar,
  type Factura, type PorFacturar,
} from '../../services/contabilidad.service';
import { descargarBlob, nombreSeguro } from '../../utils/archivos';
import {
  COBRO_COLOR, COBRO_LABEL, ESTADO_FACTURA_COLOR, ESTADO_FACTURA_LABEL, TIPO_ID_LABEL,
  mensajeDe, textoDia,
  plural,
} from '../../utils/facturacion';

type Pestana = 'facturas' | 'por-facturar' | 'contratos' | 'viajes' | 'entidades';
const PESTANAS: PageTab<Pestana>[] = [
  { key: 'facturas', label: 'Facturas', icon: Receipt },
  { key: 'por-facturar', label: 'Por facturar', icon: ListChecks, title: 'Oportunidades ganadas que todavía no tienen factura emitida' },
  { key: 'contratos', label: 'Contratos', icon: FileText, title: 'Facturas mensuales de los contratos de servicio' },
  // 2026-12-15: el ÚNICO lugar donde se cobran las custodias (antes «Viajes» + «Hoja de cobro»).
  { key: 'viajes', label: 'Viajes por cobrar', icon: Truck, title: 'Viajes de custodia que llegaron: sus novedades para cobrar, el precio y la factura' },
  // 2026-12-17: lo que falta cobrar a las entidades públicas mes a mes (factura → CUR → pago).
  { key: 'entidades', label: 'Por cobrar a entidades públicas', icon: Landmark, title: 'Meses de las órdenes públicas que esperan factura, CUR o pago' },
];

/** Emisión con la que abre la lista: los últimos 90 días (se cambia en la cabecera de la columna «Emisión»). */
const periodoInicial = () => filtroDeFecha({ atajo: '90', ...rangoDeAtajo('90') });

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const badge = (texto: string, color: string) => (
  <span className="status-badge" style={{ background: `${color}1f`, color }}>{texto}</span>
);
const ORIGEN_LABEL: Record<string, string> = { OPORTUNIDAD: 'Oportunidad', MANUAL: 'Manual', CONTRATO: 'Contrato', VIAJES: 'Viajes' };
const CORREO_LABEL: Record<string, string> = { ENVIADO: 'Enviado', ERROR: 'Falló' };

const COLUMNAS: { key: string; label: string }[] = [
  { key: 'cliente', label: 'Cliente' },
  { key: 'empresa', label: 'Empresa' },
  { key: 'identificacion', label: 'Identificación' },
  { key: 'emision', label: 'Emisión' },
  { key: 'vence', label: 'Vence' },
  { key: 'atraso', label: 'Días de atraso' },
  { key: 'subtotal', label: 'Subtotal' },
  { key: 'iva', label: 'IVA' },
  { key: 'total', label: 'Total' },
  { key: 'cobrado', label: 'Cobrado' },
  { key: 'saldo', label: 'Saldo' },
  { key: 'estado', label: 'Estado' },
  { key: 'cobro', label: 'Cobro' },
  { key: 'origen', label: 'Origen' },
  { key: 'correo', label: 'Correo' },
];
const COLUMNAS_POR_DEFECTO = ['cliente', 'emision', 'total', 'saldo', 'estado', 'cobro'];
const ANCHO: Record<string, number> = { atraso: 125, empresa: 120, cliente: 180, identificacion: 125, emision: 120, vence: 120, subtotal: 105, iva: 90, total: 105, cobrado: 105, saldo: 105, estado: 100, cobro: 110, origen: 105, correo: 100 };
// Con la columna «Empresa» (varias empresas marcadas) las demás se estrechan para que la tabla siga cabiendo a 1530 px sin scroll.
const ANCHO_CON_EMPRESA: Record<string, number> = { ...ANCHO, atraso: 110, empresa: 105, cliente: 140, identificacion: 115, emision: 105, vence: 105, subtotal: 95, iva: 80, total: 95, cobrado: 95, saldo: 95, estado: 95, cobro: 100, origen: 95, correo: 90 };
const NUMERICAS = ['atraso', 'subtotal', 'iva', 'total', 'cobrado', 'saldo'];
const COLUMNAS_EXPORTAR = [{ key: 'numero', label: 'Número' }, ...COLUMNAS];

const numeroTexto = (f: Factura) => f.numero ?? 'Borrador';
const haceDias = (dia: string) => {
  const d = Math.round((Date.parse(diaEcuador()) - Date.parse(dia.slice(0, 10))) / 86400000);
  return d > 0 ? `hace ${d} ${d === 1 ? 'día' : 'días'}` : '';
};

function valorExportar(f: Factura, key: string): string | number {
  switch (key) {
    case 'numero': return numeroTexto(f);
    case 'cliente': return f.clienteNombre;
    case 'empresa': return f.emisorNombre ?? '';
    case 'identificacion': return f.clienteIdentificacion;
    case 'emision': return textoDia(f.fechaEmision);
    case 'vence': return textoDia(f.fechaVencimiento);
    case 'atraso': return f.diasVencida ?? '';
    case 'subtotal': return f.subtotalBruto;
    case 'iva': return f.iva;
    case 'total': return f.total;
    case 'cobrado': return f.cobrado;
    case 'saldo': return f.saldo;
    case 'estado': return ESTADO_FACTURA_LABEL[f.estado];
    case 'cobro': return f.estadoCobro ? COBRO_LABEL[f.estadoCobro] : '';
    case 'origen': return ORIGEN_LABEL[f.origen] ?? f.origen;
    case 'correo': return f.ultimoEnvio ? CORREO_LABEL[f.ultimoEnvio] : 'Sin enviar';
    default: return '';
  }
}

/**
 * Facturas (Contabilidad, Fase 1): facturas INTERNAS, sin validez tributaria (el SRI sigue en Isyplus). Dos pestañas (el resumen con cifras vive en el Dashboard):
 * Facturas (las del periodo elegido, con su cobro) y Por facturar (oportunidades ganadas sin factura).
 */
export default function FacturasPage() {
  const [params, setParams] = useSearchParams();
  const pestanaUrl = params.get('pestana');
  // «hoja-cobro» (un enlace viejo de la primera versión) abre «Viajes por cobrar».
  const pestanaPedida: Pestana = pestanaUrl === 'hoja-cobro' ? 'viajes' : pestanaUrl === 'por-facturar' || pestanaUrl === 'contratos' || pestanaUrl === 'viajes' || pestanaUrl === 'entidades' ? pestanaUrl : 'facturas';
  const irA = useCallback((p: Pestana) => setParams(p === 'facturas' ? {} : { pestana: p }, { replace: true }), [setParams]);

  const { canWrite, tieneModulo } = usePermissions();
  const puedeEscribir = canWrite('CONTABILIDAD');
  // Contabilidad también la usa una empresa que no es de seguridad (p. ej. una acopiadora, 2026-12-18): lo que sale de Ventas,
  // de los contratos o de las custodias solo aparece si la empresa tiene ese módulo. Para Gemeseg (que tiene todos) no cambia nada.
  const conVentas = tieneModulo('VENTAS');
  const conContratos = conVentas || tieneModulo('OPERACIONES') || tieneModulo('CONTRATACION_PUBLICA');
  const conCustodias = tieneModulo('CUSTODIAS');
  const pestanasVisibles = PESTANAS.filter((p) => (p.key === 'por-facturar' ? conVentas : p.key === 'contratos' ? conContratos : p.key === 'viajes' ? conCustodias : true));
  const pestana: Pestana = pestanasVisibles.some((p) => p.key === pestanaPedida) ? pestanaPedida : 'facturas';
  const { showToast } = useToast();

  const [facturas, setFacturas] = useState<Factura[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  // Sube cada vez que algo cambia: las pestañas que cargan sus propios datos se recargan.
  const [version, setVersion] = useState(0);

  const [nueva, setNueva] = useState(false);
  const [facturandoMes, setFacturandoMes] = useState(false);
  // «Facturar este mes» desde una entidad pública: «Nueva factura» con la orden y el mes ya puestos.
  const [mesOrden, setMesOrden] = useState<ItemCobro | null>(null);
  const [detalleId, setDetalleId] = useState<number | null>(null);
  const [cobrando, setCobrando] = useState<Factura | null>(null);
  const [eliminando, setEliminando] = useState<Factura | null>(null);
  const [abrirPaso, setAbrirPaso] = useState<'emitir' | 'anular' | null>(null);
  // Facturas marcadas con las casillas para emitirlas o enviarlas de una vez (2026-12-22).
  const [seleccion, setSeleccion] = useState<Set<number>>(new Set());

  // Filtro «Empresas» (arriba a la derecha): viaja solo en la consulta; aquí se vuelve a cargar cuando cambia.
  const { clave: claveEmpresas, variasMarcadas } = useEmpresasContab();

  const cargar = useCallback(() => {
    setLoading(true);
    getFacturas()
      .then((d) => { setFacturas(d); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudieron cargar las facturas. Inténtalo de nuevo.')))
      .finally(() => setLoading(false));
  }, [claveEmpresas]);
  useEffect(cargar, [cargar]);

  const cambio = useCallback(() => { cargar(); setVersion((v) => v + 1); }, [cargar]);

  // Un borrador no cambia el estado del mes: antes de abrir otra factura se avisa, para no hacerla dos veces.
  const facturarMesOrden = useCallback((i: ItemCobro) => {
    getSugerenciasOrdenCP({ salesClientId: null, identificacion: '', nombre: i.entidad, facturaId: null })
      .then((r) => {
        const previa = r.ordenes.find((o) => o.contratoId === i.contratoId)?.meses.find((m) => m.mes === i.mes)?.facturaNumero;
        if (previa) showToast(previa === 'borrador' ? `Ya hay un borrador de ${i.etiquetaMes} para esta orden. Ábrelo en la pestaña Facturas.` : `${i.etiquetaMes} ya tiene la factura ${previa}.`, 'error');
        else setMesOrden(i);
      })
      .catch(() => setMesOrden(i));
  }, [showToast]);

  const columnPrefs = useColumnPreferences('contabilidad-facturas', COLUMNAS_POR_DEFECTO);
  const [mirandoDeuda, setMirandoDeuda] = useState(false);
  const [mirandoAtraso, setMirandoAtraso] = useState(false);
  // Con más de una empresa marcada cada factura dice de cuál es: la columna «Empresa» sale sola (con una sola se pide en «Columnas»).
  const visibles = useMemo(() => {
    const lista = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
    if (variasMarcadas && !lista.includes('empresa')) lista.splice(Math.max(0, lista.indexOf('cliente') + 1), 0, 'empresa');
    // Mirando lo que se debe o venció, la fecha de vencimiento tiene que verse en la lista (no solo al abrir la factura).
    if (mirandoDeuda && !lista.includes('vence')) lista.splice(lista.includes('emision') ? lista.indexOf('emision') + 1 : lista.length, 0, 'vence');
    // Filtrando por días de atraso (tramos de «Antigüedad de la cartera») la columna se ve sola.
    if (mirandoAtraso && !lista.includes('atraso')) lista.splice(lista.includes('vence') ? lista.indexOf('vence') + 1 : lista.length, 0, 'atraso');
    return lista;
  }, [columnPrefs.visible, variasMarcadas, mirandoDeuda, mirandoAtraso]);
  const refTarjetas = useTablaTarjetas();
  const tablaRef = useResizableColumns('contabilidad-facturas', ['numero', ...visibles, 'acciones']);

  const cf = useColumnFilters<Factura>(facturas, [
    { key: 'numero', etiqueta: 'Número', tipo: 'texto', getValue: numeroTexto },
    { key: 'cliente', etiqueta: 'Cliente', tipo: 'valores', getValues: (f) => f.clienteNombre },
    { key: 'empresa', etiqueta: 'Empresa', tipo: 'valores', getValues: (f) => f.emisorNombre ?? 'Sin empresa' },
    { key: 'identificacion', etiqueta: 'Identificación', tipo: 'texto', getValue: (f) => f.clienteIdentificacion },
    { key: 'emision', etiqueta: 'Emisión', tipo: 'fecha', soloDia: true, getValue: (f) => f.fechaEmision.slice(0, 10) },
    { key: 'vence', etiqueta: 'Vence', tipo: 'fecha', soloDia: true, getValue: (f) => f.fechaVencimiento?.slice(0, 10) },
    // Solo tiene dato la factura vencida y con saldo (lo calcula el servidor); las demás quedan vacías.
    { key: 'atraso', etiqueta: 'Días de atraso', tipo: 'numero', getValue: (f) => f.diasVencida, formato: (n) => `${n} ${plural(n, 'día')}` },
    { key: 'subtotal', etiqueta: 'Subtotal', tipo: 'numero', getValue: (f) => f.subtotalBruto, formato: (n) => dinero(n) },
    { key: 'iva', etiqueta: 'IVA', tipo: 'numero', getValue: (f) => f.iva, formato: (n) => dinero(n) },
    { key: 'total', etiqueta: 'Total', tipo: 'numero', getValue: (f) => f.total, formato: (n) => dinero(n) },
    { key: 'cobrado', etiqueta: 'Cobrado', tipo: 'numero', getValue: (f) => f.cobrado, formato: (n) => dinero(n) },
    { key: 'saldo', etiqueta: 'Saldo', tipo: 'numero', getValue: (f) => f.saldo, formato: (n) => dinero(n) },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['BORRADOR', 'EMITIDA', 'ANULADA'], etiquetasConocidas: ESTADO_FACTURA_LABEL, getValues: (f) => ({ valor: f.estado, etiqueta: ESTADO_FACTURA_LABEL[f.estado] }) },
    {
      key: 'cobro', etiqueta: 'Cobro', tipo: 'valores', vacio: 'Sin cobro', orden: ['PENDIENTE', 'PARCIAL', 'VENCIDA', 'COBRADA'], etiquetasConocidas: COBRO_LABEL,
      getValues: (f) => (f.estadoCobro ? { valor: f.estadoCobro, etiqueta: COBRO_LABEL[f.estadoCobro] } : null),
    },
    { key: 'correo', etiqueta: 'Correo', tipo: 'valores', vacio: 'Sin enviar', etiquetasConocidas: CORREO_LABEL, getValues: (f) => (f.ultimoEnvio ? { valor: f.ultimoEnvio, etiqueta: CORREO_LABEL[f.ultimoEnvio] } : null) },
    { key: 'origen', etiqueta: 'Origen', tipo: 'valores', getValues: (f) => ({ valor: f.origen, etiqueta: ORIGEN_LABEL[f.origen] ?? f.origen }) },
  ], { inicial: { emision: periodoInicial() } });
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };
  const filtroCobro = cf.filtro('cobro');
  const soloDeuda = filtroCobro?.tipo === 'valores' && filtroCobro.incluir.some((v) => v !== 'COBRADA');
  useEffect(() => { setMirandoDeuda(!!soloDeuda); }, [soloDeuda]);
  const hayFiltroAtraso = !!cf.filtro('atraso');
  useEffect(() => { setMirandoAtraso(hayFiltroAtraso); }, [hayFiltroAtraso]);

  const filas = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    if (!q) return cf.filas;
    return cf.filas.filter((f) => sinTildes([f.numero, f.clienteNombre, f.clienteIdentificacion].filter(Boolean).join(' ')).includes(q));
  }, [cf.filas, busqueda]);
  // Cuánto suma lo que se ve (p. ej. «cuánto nos debe este cliente»). Sin borradores ni anuladas.
  const sumas = useMemo(() => {
    const emitidas = filas.filter((f) => f.estado === 'EMITIDA');
    return { total: emitidas.reduce((s, f) => s + f.total, 0), saldo: emitidas.reduce((s, f) => s + f.saldo, 0) };
  }, [filas]);

  // Los KPI del Dashboard abren esta lista ya filtrada: ?cobro=PENDIENTE,VENCIDA&estado=BORRADOR&todas=1 (todas = sin límite de fechas,
  // porque lo que se debe o está en borrador es de hoy, no del periodo). Se aplican una vez y se quitan de la URL.
  // También ?cliente= (barras «Clientes que más deben»), ?origen= y ?desde=&hasta= (cifra «Facturado» de un periodo).
  useEffect(() => {
    const cobro = params.get('cobro');
    const estado = params.get('estado');
    if (!cobro && !estado) return;
    cf.limpiar();
    if (cobro) cf.fijar('cobro', filtroDeValores(cobro.split(',')));
    if (estado) cf.fijar('estado', filtroDeValores(estado.split(',')));
    const cliente = params.get('cliente');
    if (cliente) cf.fijar('cliente', filtroDeValores([cliente]));
    // ?atraso=31-60 (o «91-») viene de las barras de «Antigüedad de la cartera».
    const atraso = params.get('atraso');
    if (atraso) {
      const [min = '', max = ''] = atraso.split('-');
      cf.fijar('atraso', { tipo: 'numero', min, max });
    }
    const origen = params.get('origen');
    if (origen) cf.fijar('origen', filtroDeValores([origen]));
    const desde = params.get('desde');
    const hasta = params.get('hasta');
    if (desde && hasta) cf.fijar('emision', filtroDeFecha({ atajo: 'personalizado', desde, hasta }));
    // Sin «todas» se conserva el periodo con el que abre la lista (últimos 90 días de emisión).
    else if (params.get('todas') !== '1') cf.fijar('emision', periodoInicial());
    setBusqueda('');
    setParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  async function confirmarEliminar() {
    if (!eliminando) return;
    const f = eliminando;
    setEliminando(null);
    try {
      await eliminarFactura(f.id);
      showToast('Borrador eliminado', 'success');
      cambio();
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo eliminar el borrador. Inténtalo de nuevo.'));
    }
  }

  async function descargar(f: Factura) {
    try {
      descargarBlob(await getFacturaPdf(f.id), `factura_${nombreSeguro(f.numero ?? `borrador_${f.id}`)}.pdf`);
    } catch {
      setError('No se pudo descargar el PDF de la factura. Inténtalo de nuevo.');
    }
  }

  const accionPrincipal = (f: Factura) => {
    if (!puedeEscribir) return null;
    if (f.estado === 'BORRADOR') {
      return (
        <button type="button" className="btn-secondary" style={{ padding: '3px 10px', fontSize: 12, display: 'inline-flex', gap: 4, alignItems: 'center' }} onClick={() => { setAbrirPaso('emitir'); setDetalleId(f.id); }} title="Emitir esta factura">
          <Send size={13} /> Emitir
        </button>
      );
    }
    if (f.estado === 'EMITIDA' && f.saldo > 0) {
      return (
        <button type="button" className="btn-secondary" style={{ padding: '3px 10px', fontSize: 12, display: 'inline-flex', gap: 4, alignItems: 'center' }} onClick={() => setCobrando(f)}>
          <Wallet size={13} /> Cobrar
        </button>
      );
    }
    return null;
  };

  const accionesDe = (f: Factura): RowAction[] => {
    const a: RowAction[] = [{ label: 'Ver', icon: <Eye size={14} />, onClick: () => setDetalleId(f.id) }];
    if (puedeEscribir && f.estado === 'EMITIDA' && f.saldo > 0) a.push({ label: 'Registrar cobro', icon: <Wallet size={14} />, onClick: () => setCobrando(f) });
    a.push({ label: 'Descargar PDF', icon: <Download size={14} />, onClick: () => descargar(f) });
    if (puedeEscribir && f.estado === 'EMITIDA') {
      const conCobros = f.cobrado > 0;
      a.push({
        label: 'Anular factura', icon: <Ban size={14} />, danger: true, disabled: conCobros,
        hint: conCobros ? 'Tiene cobros: primero deshazlos' : 'Pide el motivo; no se puede anular si tiene notas de crédito',
        onClick: () => { setAbrirPaso('anular'); setDetalleId(f.id); },
      });
    }
    if (puedeEscribir && f.estado === 'BORRADOR') a.push({ label: 'Eliminar borrador', icon: <Trash2 size={14} />, danger: true, onClick: () => setEliminando(f) });
    return a;
  };

  return (
    <div className="page-container contab-pagina">
      <PageHeader
        eyebrow="Contabilidad"
        title="Facturas"
        description="Lo que facturas a tus clientes y cuánto te han pagado."
        actions={
          <>
            <FiltroEmpresas />
            {puedeEscribir && conContratos && (
              <button className="btn-secondary" onClick={() => setFacturandoMes(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} title="Propone una factura por cliente con sus contratos mensuales">
                <CalendarCheck size={16} /> Facturar el mes
              </button>
            )}
            {puedeEscribir && (
              <button className="auth-btn" onClick={() => setNueva(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <FilePlus2 size={16} /> Nueva factura
              </button>
            )}
          </>
        }
      />

      <PageTabs tabs={pestanasVisibles} value={pestana} onChange={irA} label="Secciones de Facturas" />

      <ErrorBanner mensaje={error} />

      {pestana === 'facturas' && (
        <>
          <div className="filter-bar" style={{ marginTop: 16 }}>
            <div className="filter-bar-fields">
              <input
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar por número, cliente o identificación..."
                style={{ flex: '1 1 200px', minWidth: 160, padding: '8px 12px', borderRadius: 4, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }}
              />
            </div>
            <div className="filter-bar-actions">
              <ColumnPickerMenu
                columns={COLUMNAS}
                visible={columnPrefs.visible}
                pinned={columnPrefs.pinned}
                maxPinned={columnPrefs.maxPinned}
                fixedLabel="Número"
                onApply={(keys, fijas) => columnPrefs.set(keys, fijas)}
              />
              <FiltrarOrdenarMovil cf={cf} resultados={filas.length} />
              <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
              <ExportTableButton
                titulo="Facturas"
                columns={COLUMNAS_EXPORTAR}
                defaultKeys={['numero', ...visibles]}
                rows={filas}
                getValue={valorExportar}
              />
            </div>
          </div>

          <ChipsFiltros cf={cf} />
          {hayFiltros && filas.length > 0 && (
            <p style={{ margin: '0 0 10px', fontSize: 13, color: '#4a5568' }}>
              De las emitidas que ves: facturado <strong>{dinero(sumas.total)}</strong> · por cobrar <strong>{dinero(sumas.saldo)}</strong>
            </p>
          )}

          {puedeEscribir && <AccionesLoteFacturas visibles={filas} seleccion={seleccion} onSeleccion={setSeleccion} onCambio={cambio} />}

          <div className="admin-section">
            {loading && facturas.length === 0 ? (
              <div className="loading-state">Cargando facturas...</div>
            ) : facturas.length === 0 ? (
              <div className="empty-state"><div>{conVentas ? 'Todavía no hay facturas. Crea una con «Nueva factura» o desde «Por facturar».' : 'Todavía no hay facturas. Crea una con «Nueva factura».'}</div></div>
            ) : (
              <div className="tasks-table-wrapper tabla-tarjetas" ref={refTarjetas}>
                <table className="tasks-table resizable-table tabla-compacta" ref={tablaRef} data-fijas={columnPrefs.fijas}>
                  <thead>
                    <tr>
                      <th style={{ width: variasMarcadas ? 180 : 188 }}>
                        <span className="lote-celda">
                        {puedeEscribir && (
                          <input type="checkbox" className="lote-check" aria-label="Marcar o desmarcar todas las facturas que se ven"
                            checked={filas.length > 0 && filas.every((x) => seleccion.has(x.id))}
                            onChange={(e) => setSeleccion(e.target.checked ? new Set(filas.map((x) => x.id)) : new Set())} />
                        )}
                        Número <ColumnFilter cf={cf} col="numero" orden={cf.ordenDe('numero')} />
                        </span></th>
                      {visibles.map((k) => (
                        <th key={k} style={{ width: (variasMarcadas ? ANCHO_CON_EMPRESA : ANCHO)[k], textAlign: NUMERICAS.includes(k) ? 'right' : undefined }}>
                          {COLUMNAS.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                        </th>
                      ))}
                      <th className="col-acciones col-acciones--ancha"><span className="visually-hidden">Acciones</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filas.length === 0 && (
                      <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay facturas que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />
                    )}
                    {filas.map((f) => (
                      <tr key={f.id}>
                        <td>
                          <span className="lote-celda">
                          {puedeEscribir && f.estado !== 'ANULADA' && (
                            <input type="checkbox" className="lote-check" aria-label={`Marcar ${numeroTexto(f)}`} checked={seleccion.has(f.id)}
                              onChange={(e) => setSeleccion((prev) => { const n = new Set(prev); if (e.target.checked) n.add(f.id); else n.delete(f.id); return n; })} />
                          )}
                          <a href="#" className="enlace-tabla" style={{ fontFamily: f.numero ? 'monospace' : undefined, fontStyle: f.numero ? undefined : 'italic', whiteSpace: 'nowrap' }}
                            onClick={(e) => { e.preventDefault(); setDetalleId(f.id); }}>
                            {numeroTexto(f)}
                          </a>
                          </span>
                        </td>
                        {visibles.map((k) => {
                          switch (k) {
                            case 'cliente': return <td key={k}><span className="truncate" title={f.clienteNombre}>{f.clienteNombre}</span></td>;
                            case 'empresa': return <td key={k}><span className="truncate" title={f.emisorNombre ?? ''}>{empresaCorta(f.emisorNombre) || '—'}</span></td>;
                            case 'identificacion': return <td key={k} style={{ fontFamily: 'monospace' }} title={TIPO_ID_LABEL[f.clienteTipoId]}>{f.clienteIdentificacion || '—'}</td>;
                            case 'emision': return <td key={k}>{textoDia(f.fechaEmision)}</td>;
                            case 'vence': return (
                              <td key={k}>
                                {f.fechaVencimiento ? textoDia(f.fechaVencimiento) : '—'}
                                {f.estadoCobro === 'VENCIDA' && f.fechaVencimiento && <div style={{ fontSize: 11, color: '#c53030' }}>{haceDias(f.fechaVencimiento)}</div>}
                              </td>
                            );
                            case 'atraso': return <td key={k} style={{ textAlign: 'right', fontFamily: 'monospace', color: f.diasVencida ? '#c53030' : '#a0aec0' }}>{f.diasVencida ?? '—'}</td>;
                            case 'subtotal': return <td key={k} style={{ textAlign: 'right', fontFamily: 'monospace' }}>{dinero(f.subtotalBruto)}</td>;
                            case 'iva': return <td key={k} style={{ textAlign: 'right', fontFamily: 'monospace' }}>{dinero(f.iva)}</td>;
                            case 'total': return <td key={k} style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700 }}>{dinero(f.total)}</td>;
                            case 'cobrado': return <td key={k} style={{ textAlign: 'right', fontFamily: 'monospace', color: f.cobrado > 0 ? '#2f855a' : '#a0aec0' }}>{f.estado === 'EMITIDA' ? dinero(f.cobrado) : '—'}</td>;
                            case 'saldo': return <td key={k} style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: f.estadoCobro === 'VENCIDA' ? '#c53030' : undefined }}>{f.estado === 'EMITIDA' ? dinero(f.saldo) : '—'}</td>;
                            case 'estado': return <td key={k}>{badge(ESTADO_FACTURA_LABEL[f.estado], ESTADO_FACTURA_COLOR[f.estado])}</td>;
                            case 'cobro':
                              return (
                                <td key={k}>
                                  {f.estado === 'EMITIDA' && f.estadoCobro
                                    ? <span title={f.estadoCobro === 'VENCIDA' && f.diasVencida != null ? `Vencida hace ${f.diasVencida} ${plural(f.diasVencida, 'día')}` : undefined}>{badge(COBRO_LABEL[f.estadoCobro], COBRO_COLOR[f.estadoCobro])}</span>
                                    : '—'}
                                </td>
                              );
                            case 'origen': return <td key={k}>{ORIGEN_LABEL[f.origen] ?? f.origen}</td>;
                            case 'correo': return <td key={k}>{f.ultimoEnvio ? badge(CORREO_LABEL[f.ultimoEnvio], f.ultimoEnvio === 'ENVIADO' ? '#2f855a' : '#c53030') : '—'}</td>;
                            default: return <td key={k} />;
                          }
                        })}
                        <td className="col-acciones col-acciones--ancha">
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            {accionPrincipal(f)}
                            <RowActionsMenu actions={accionesDe(f)} />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {pestana === 'por-facturar' && (
        <PorFacturarTabla version={version} puedeEscribir={puedeEscribir} onAbrir={(id) => setDetalleId(id)} onCambio={cambio} />
      )}

      {pestana === 'contratos' && (
        <ContratosMesTab puedeEscribir={puedeEscribir} version={version} onAbrir={(id) => setDetalleId(id)} onCambio={cambio} />
      )}
      {pestana === 'entidades' && <PorCobrarEntidadesTab version={version} puedeEscribir={puedeEscribir} onFacturar={facturarMesOrden} />}
      {pestana === 'viajes' && (
        <ViajesFacturarTab puedeEscribir={puedeEscribir} version={version} onAbrir={(id) => setDetalleId(id)} onCambio={cambio} />
      )}

      {facturandoMes && <FacturarMesModal onClose={() => setFacturandoMes(false)} onCreado={() => { cambio(); irA('facturas'); }} />}
      {nueva && <FacturaFormModal onClose={() => setNueva(false)} onGuardado={(d) => { setNueva(false); cambio(); setDetalleId(d.id); irA('facturas'); }} />}
      {mesOrden && <FacturaFormModal desdeOrden={mesOrden} onClose={() => setMesOrden(null)} onGuardado={(d) => { setMesOrden(null); cambio(); setDetalleId(d.id); irA('facturas'); }} />}
      {detalleId !== null && (
        <FacturaDetalleModal facturaId={detalleId} puedeEscribir={puedeEscribir} abrir={abrirPaso ?? undefined} onClose={() => { setDetalleId(null); setAbrirPaso(null); }} onCambio={cambio} />
      )}
      {cobrando && (
        <RegistrarCobroModal factura={cobrando} onClose={() => setCobrando(null)} onHecho={() => { setCobrando(null); showToast('Cobro registrado', 'success'); cambio(); }} />
      )}
      {eliminando && (
        <ConfirmDialog
          title="Eliminar borrador"
          message={`Se eliminará el borrador de ${eliminando.clienteNombre} por ${dinero(eliminando.total)}. No se puede deshacer.`}
          confirmLabel="Eliminar borrador"
          danger
          onConfirm={confirmarEliminar}
          onCancel={() => setEliminando(null)}
        />
      )}
    </div>
  );
}

const COLUMNAS_PF: { key: string; label: string }[] = [
  { key: 'cliente', label: 'Cliente' },
  { key: 'empresa', label: 'Empresa propuesta' },
  { key: 'monto', label: 'Monto' },
  { key: 'ganada', label: 'Ganada el' },
  { key: 'cotizacion', label: 'Cotización' },
];
const ANCHO_PF: Record<string, number> = { empresa: 130, cliente: 200, monto: 110, ganada: 115, cotizacion: 150 };
const COLUMNAS_PF_EXPORTAR = [{ key: 'oportunidad', label: 'Oportunidad' }, ...COLUMNAS_PF];

/** Pestaña Por facturar: oportunidades ganadas sin factura emitida. Se crea el borrador desde su cotización aceptada. */
function PorFacturarTabla({
  version, puedeEscribir, onAbrir, onCambio,
}: {
  version: number;
  puedeEscribir: boolean;
  onAbrir: (facturaId: number) => void;
  onCambio: () => void;
}) {
  const { showToast } = useToast();
  const [filasBase, setFilasBase] = useState<PorFacturar[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda2', '');
  const [creando, setCreando] = useState<number | null>(null);
  const [aMano, setAMano] = useState<PorFacturar | null>(null);
  const [detalleOp, setDetalleOp] = useState<PorFacturar | null>(null);
  const { clave: claveEmpresas } = useEmpresasContab();

  const cargar = useCallback(() => {
    setLoading(true);
    getPorFacturar()
      .then((d) => { setFilasBase(d); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudieron cargar las oportunidades por facturar. Inténtalo de nuevo.')))
      .finally(() => setLoading(false));
  }, [claveEmpresas]);
  useEffect(() => { cargar(); }, [cargar, version]);

  const columnPrefs = useColumnPreferences('contabilidad-por-facturar', COLUMNAS_PF.map((c) => c.key));
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS_PF.some((c) => c.key === k));
  const tablaRef = useResizableColumns('contabilidad-por-facturar', ['oportunidad', ...visibles, 'acciones']);

  const cf = useColumnFilters<PorFacturar>(filasBase, [
    { key: 'oportunidad', etiqueta: 'Oportunidad', tipo: 'texto', getValue: (p) => p.nombre },
    { key: 'cliente', etiqueta: 'Cliente', tipo: 'valores', getValues: (p) => p.clienteNombre },
    { key: 'empresa', etiqueta: 'Empresa propuesta', tipo: 'valores', getValues: (p) => p.emisorSugeridoNombre ?? 'Por elegir' },
    { key: 'monto', etiqueta: 'Monto', tipo: 'numero', getValue: (p) => p.monto, formato: (n) => dinero(n) },
    { key: 'ganada', etiqueta: 'Ganada el', tipo: 'fecha', soloDia: true, getValue: (p) => p.ganadaEn.slice(0, 10) },
    { key: 'cotizacion', etiqueta: 'Cotización', tipo: 'valores', getValues: (p) => (p.tieneCotizacion ? 'Sí' : 'No') },
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };
  const filas = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    if (!q) return cf.filas;
    return cf.filas.filter((p) => sinTildes(`${p.nombre} ${p.clienteNombre}`).includes(q));
  }, [cf.filas, busqueda]);

  async function crearBorrador(p: PorFacturar) {
    setCreando(p.opportunityId);
    try {
      const d = await crearFacturaDesdeOportunidad(p.opportunityId, p.emisorSugeridoId);
      showToast('Borrador creado desde la cotización', 'success');
      onCambio();
      onAbrir(d.id);
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo crear el borrador. Inténtalo de nuevo.'));
    } finally {
      setCreando(null);
    }
  }

  const valorExportar = (p: PorFacturar, key: string): string | number => {
    switch (key) {
      case 'oportunidad': return p.nombre;
      case 'cliente': return p.clienteNombre;
      case 'empresa': return p.emisorSugeridoNombre ?? 'Por elegir';
      case 'monto': return p.monto;
      case 'ganada': return textoDia(p.ganadaEn);
      case 'cotizacion': return p.tieneCotizacion ? 'Sí' : 'No';
      default: return '';
    }
  };

  return (
    <>
      <ErrorBanner mensaje={error} />
      <div className="filter-bar" style={{ marginTop: 16 }}>
        <div className="filter-bar-fields">
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por oportunidad o cliente..."
            style={{ flex: '1 1 200px', minWidth: 160, padding: '8px 12px', borderRadius: 4, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }}
          />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS_PF}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Oportunidad"
            onApply={(keys, fijas) => columnPrefs.set(keys, fijas)}
          />
          <FiltrarOrdenarMovil cf={cf} resultados={filas.length} />
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
          <ExportTableButton titulo="Por facturar" columns={COLUMNAS_PF_EXPORTAR} defaultKeys={['oportunidad', ...visibles]} rows={filas} getValue={valorExportar} />
        </div>
      </div>

      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading && filasBase.length === 0 ? (
          <div className="loading-state">Cargando...</div>
        ) : filasBase.length === 0 ? (
          <div className="empty-state"><div>No hay oportunidades ganadas pendientes de facturar.</div></div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table tabla-compacta" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: 215 }}>Oportunidad <ColumnFilter cf={cf} col="oportunidad" orden={cf.ordenDe('oportunidad')} /></th>
                  {visibles.map((k) => (
                    <th key={k} style={{ width: ANCHO_PF[k], textAlign: k === 'monto' ? 'right' : undefined }}>
                      {COLUMNAS_PF.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                    </th>
                  ))}
                  {puedeEscribir && <th className="col-acciones col-acciones--ancha"><span className="visually-hidden">Acciones</span></th>}
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay oportunidades que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />
                )}
                {filas.map((p) => (
                  <tr key={p.opportunityId}>
                    <td>
                      <a href="#" className="enlace-tabla" title="Ver el detalle y los datos del cliente" onClick={(e) => { e.preventDefault(); setDetalleOp(p); }}>
                        <span className="truncate" style={{ fontWeight: 600 }}>{p.nombre}</span>
                      </a>
                    </td>
                    {visibles.map((k) => {
                      switch (k) {
                        case 'cliente': return <td key={k}><span className="truncate">{p.clienteNombre}</span></td>;
                        case 'empresa': return <td key={k}>{p.emisorSugeridoNombre ?? <span style={{ color: '#a0aec0' }} title="Se elige al crear la factura">Por elegir</span>}</td>;
                        case 'monto': return <td key={k} style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700 }}>{dinero(p.monto)}</td>;
                        case 'ganada': return <td key={k}>{textoDia(p.ganadaEn)}</td>;
                        case 'cotizacion':
                          return <td key={k}>{p.tieneCotizacion ? badge('Aceptada', '#2f855a') : badge('Sin cotización', '#b7791f')}</td>;
                        default: return <td key={k} />;
                      }
                    })}
                    {puedeEscribir && (
                      <td className="col-acciones col-acciones--ancha">
                        {p.facturaBorradorId ? (
                          <button type="button" className="btn-secondary" style={{ padding: '3px 10px', fontSize: 12 }} onClick={() => onAbrir(p.facturaBorradorId!)} title="Con borrador iniciado: todavía no se ha emitido">Con borrador iniciado · Ver borrador</button>
                        ) : (
                          <button
                            type="button" className="btn-secondary" style={{ padding: '3px 10px', fontSize: 12 }}
                            disabled={creando === p.opportunityId}
                            title={p.tieneCotizacion ? 'Crea un borrador con las líneas de la cotización aceptada' : 'No tiene cotización aceptada: se abre el formulario con el cliente para que escribas las líneas'}
                            onClick={() => (p.tieneCotizacion ? crearBorrador(p) : setAMano(p))}
                          >
                            {creando === p.opportunityId ? 'Creando…' : 'Facturar'}
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {detalleOp && (
        <OportunidadFacturarModal
          oportunidad={detalleOp}
          puedeEscribir={puedeEscribir}
          onClose={() => setDetalleOp(null)}
          onCambio={cargar}
          onCrear={(p) => (p.tieneCotizacion ? crearBorrador(p) : setAMano(p))}
          onVerBorrador={onAbrir}
        />
      )}
      {aMano && (
        <FacturaFormModal
          desdeOportunidad={aMano}
          onClose={() => setAMano(null)}
          onGuardado={(d) => { setAMano(null); showToast('Borrador creado', 'success'); onCambio(); onAbrir(d.id); }}
        />
      )}
    </>
  );
}
